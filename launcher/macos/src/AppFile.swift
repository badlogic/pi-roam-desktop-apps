// The rules of the contract (docs/design.md, "app.json" and "Mac"), in one place: the app reads its own files through
// them, and install.sh asks the same binary (`pi-app --check <folder>`) before it installs anything.

import CryptoKit
import Foundation

/// A rule broken, said in words a person can read. Never holds an address: a start address is a secret.
struct Refused: Error {
	let reason: String
	init(_ reason: String) { self.reason = reason }
}

/// Where a page is from, as `location.origin` says it.
struct Origin: Equatable {
	let text: String

	init?(scheme: String?, host: String?, port: Int?) {
		guard let scheme = scheme?.lowercased(), var host = host?.lowercased(), !host.isEmpty else { return nil }
		// WebKit gives an IPv6 host without its brackets, a URL with them.
		if host.hasPrefix("["), host.hasSuffix("]") { host = String(host.dropFirst().dropLast()) }
		if host.contains(":") { host = "[\(host)]" }
		let usual = scheme == "https" ? 443 : scheme == "http" ? 80 : nil
		// WebKit gives 0 for the scheme's own port.
		let port = port == 0 || port == usual ? nil : port
		text = "\(scheme)://\(host)" + (port.map { ":\($0)" } ?? "")
	}

	init?(_ url: URL) { self.init(scheme: url.scheme, host: url.host, port: url.port) }
}

/// What an app is: its app.json.
struct AppFile {
	let id: String
	let name: String
	let url: URL
	let origin: Origin

	static let bundlePrefix = "io.github.badlogic.pi-apps."
	var bundleID: String { Self.bundlePrefix + id }

	/// Reads an app.json. A `start` in it is refused: the start address has a file of its own outside the bundle.
	init(_ data: Data) throws {
		guard let object = try? JSONSerialization.jsonObject(with: data), let file = object as? [String: Any] else {
			throw Refused("app.json is not a JSON object.")
		}
		// `true` and 1 are one number to Foundation, two things in JSON.
		guard let v = file["v"] as? NSNumber, CFGetTypeID(v) != CFBooleanGetTypeID(), v.doubleValue == 1 else {
			throw Refused("app.json is of a version this launcher does not know.")
		}
		guard let id = file["id"] as? String, (10...32).contains(id.utf8.count),
			id.utf8.allSatisfy({ (97...122).contains($0) || (48...57).contains($0) })
		else { throw Refused("The app's id is not 10 to 32 characters of a-z and 0-9.") }
		guard let name = file["name"] as? String else { throw Refused("The app has no name.") }
		// Characters are Unicode code points: what every part of the plugin counts the same.
		guard (1...80).contains(name.unicodeScalars.count) else {
			throw Refused("The app's name is not 1 to 80 characters long.")
		}
		guard name.unicodeScalars.allSatisfy({ $0.properties.generalCategory != .control }) else {
			throw Refused("The app's name has a control character.")
		}
		// Embeddings, overrides and isolates: they would show the name, and the title bar around it, in another order.
		guard name.unicodeScalars.allSatisfy({ !(0x202A...0x202E).contains($0.value) && !(0x2066...0x2069).contains($0.value) })
		else { throw Refused("The app's name turns the direction of its text.") }
		guard name.unicodeScalars.first?.properties.isWhitespace == false,
			name.unicodeScalars.last?.properties.isWhitespace == false
		else { throw Refused("The app's name begins or ends with a space.") }
		guard file["start"] == nil else { throw Refused("app.json has a start address, which belongs in its own file.") }
		guard let text = file["url"] as? String else { throw Refused("The app has no address.") }
		self.id = id
		self.name = name
		(url, origin) = try Self.address(text, what: "The app's address")
	}

	/// The start address in `data`, which has to be on the app's origin.
	func start(_ data: Data) throws -> URL {
		let text = String(decoding: data, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
		let (start, from) = try Self.address(text, what: "The start address")
		guard from == origin else { throw Refused("The start address is on another origin than the app's.") }
		return start
	}

	/// Whether `other` is the app's own address up to its query: where a start address has to lead.
	func isReached(_ other: URL?) -> Bool {
		guard let other, Origin(other) == origin else { return false }
		let path = { (url: URL) in url.path(percentEncoded: true).isEmpty ? "/" : url.path(percentEncoded: true) }
		return path(other) == path(url)
	}

	private static func address(_ text: String, what: String) throws -> (URL, Origin) {
		guard text.utf8.count <= 8192, let url = URL(string: text, encodingInvalidCharacters: false),
			let origin = Origin(url), url.port.map({ (1...65535).contains($0) }) ?? true
		else { throw Refused("\(what) is not a web address.") }
		guard url.user == nil, url.password == nil else { throw Refused("\(what) names a user.") }
		switch url.scheme?.lowercased() {
		case "https": break
		case "http" where ["localhost", "127.0.0.1", "[::1]"].contains(host(of: origin)): break
		default: throw Refused("\(what) is neither https nor on this computer.")
		}
		return (url, origin)
	}

	private static func host(of origin: Origin) -> String {
		let host = origin.text.components(separatedBy: "://")[1]
		return host.hasPrefix("[") ? host.components(separatedBy: "]")[0] + "]" : host.components(separatedBy: ":")[0]
	}

	/// The name of the app's bundle, without `.app` and a number: what a file can't be called becomes `-`.
	///
	/// A slash is a colon to the Finder and the other way round, so both go. A name with a leading dot would be hidden.
	/// A file's name holds 255 bytes: 200 leave room for ` (2)`.
	var fileName: String {
		var name = self.name.replacingOccurrences(of: "/", with: "-").replacingOccurrences(of: ":", with: "-")
			.trimmingCharacters(in: .whitespaces)
		if name.hasPrefix(".") { name = "-" + name.dropFirst() }
		while name.utf8.count > 200 { name.removeLast() }
		name = name.trimmingCharacters(in: .whitespaces)
		return name.isEmpty ? "App" : name
	}

	/// Checks a folder install.sh was given, and says the app's id and its bundle's name, a line each.
	static func check(_ folder: URL) throws -> String {
		let read = { (name: String) throws -> Data in
			guard let data = try? Data(contentsOf: folder.appending(path: name)) else { throw Refused("There is no \(name).") }
			return data
		}
		let app = try AppFile(read("app.json"))
		guard let info = try? PropertyListSerialization.propertyList(from: read("Info.plist"), format: nil) as? [String: Any]
		else { throw Refused("Info.plist can't be read.") }
		guard info["CFBundleIdentifier"] as? String == app.bundleID, info["CFBundleExecutable"] as? String == "pi-app",
			info["CFBundleName"] as? String == app.name
		else { throw Refused("Info.plist is of another app.") }
		// An icns file: its magic, then its own length.
		let icon = try [UInt8](read("app.icns"))
		guard icon.count > 8, icon.starts(with: Array("icns".utf8)),
			icon[4..<8].reduce(0, { $0 << 8 | Int($1) }) == icon.count
		else { throw Refused("app.icns is not an icon.") }
		if FileManager.default.fileExists(atPath: folder.appending(path: "start").path) { _ = try app.start(read("start")) }
		return "\(app.id)\n\(app.fileName)\n"
	}
}

/// The app's own folder in Application Support: the start address until it worked, then its SHA-256, where the bundle is,
/// and the lock of the running app.
struct AppData {
	let folder: URL

	init(id: String) {
		folder = URL.applicationSupportDirectory.appending(path: "Pi Apps").appending(path: id)
	}

	/// The start address: read trimmed, as every reader does.
	private var startFile: URL { folder.appending(path: "start") }
	private var usedFile: URL { folder.appending(path: "used") }
	/// Where the app's bundle is (Removing.swift).
	var placeFile: URL { folder.appending(path: "place") }

	/// The start address to open, if there is one that did not work yet. The one that worked last goes: a download
	/// opened a second time brings it again.
	func start(of app: AppFile) throws -> URL? {
		guard FileManager.default.fileExists(atPath: startFile.path) else { return nil }
		guard let bytes = try? Data(contentsOf: startFile) else { throw Refused("The start address can't be read.") }
		let start = try app.start(bytes)
		if let used = try? String(contentsOf: usedFile, encoding: .utf8), used == Self.hash(start) {
			remove()
			return nil
		}
		return start
	}

	/// The start address worked: it is a secret and good once only, so only its hash stays.
	func used(_ start: URL) {
		try? Data(Self.hash(start).utf8).write(to: usedFile)
		remove()
	}

	private func remove() {
		guard unlink(startFile.path) != 0 else { return }
		// A folder that can't be changed: at least the address goes.
		let file = open(startFile.path, O_WRONLY | O_TRUNC)
		if file >= 0 { close(file) }
		NSLog("The start address could not be removed.")
	}

	/// As install.sh writes it (`shasum -a 256`), with no line end.
	private static func hash(_ start: URL) -> String {
		SHA256.hash(data: Data(start.absoluteString.utf8)).map { String(format: "%02x", $0) }.joined()
	}

	/// Takes the app's lock for as long as this process lives; false if another process has it.
	///
	/// uninstall.sh and install.sh find the running app by it (`lsof`), so it is never closed.
	func lock() -> Bool {
		try? FileManager.default.createDirectory(
			at: folder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
		let file = open(folder.appending(path: "lock").path, O_RDWR | O_CREAT | O_CLOEXEC, 0o600)
		// A folder that can't be written to is no reason not to open: the app then runs without the lock.
		guard file >= 0 else { return true }
		return flock(file, LOCK_EX | LOCK_NB) == 0 || errno != EWOULDBLOCK
	}
}
