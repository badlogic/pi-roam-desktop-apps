// Removing an app, and what is left of one the person dragged to the Trash (docs/design.md, "Removing"). The files go by
// uninstall.sh, which build.sh puts into this program; here is what a shell can't do: tell the Pi in the app's own
// browser data, and know whether a bundle is still somewhere on this Mac.

import AppKit
import WebKit

// MARK: - Telling the Pi

/// Opens the Pi's page that ends this app's sign-in, unseen, and says whether the Pi did it.
@MainActor
final class Farewell: NSObject, WKNavigationDelegate {
	private let web: WKWebView
	private let origin: Origin
	private var watch: NSKeyValueObservation?
	/// Why the Pi was not told, never with an address; nil once it was.
	private var done: ((String?) -> Void)?

	/// Asks the Pi of `app`; `done` is called once, after `seconds` at most.
	init(_ app: AppFile, seconds: TimeInterval = 5, done: @escaping (String?) -> Void) {
		let configuration = WKWebViewConfiguration()
		configuration.websiteDataStore = .default()
		web = WKWebView(frame: NSRect(x: 0, y: 0, width: 400, height: 300), configuration: configuration)
		origin = app.origin
		self.done = done
		super.init()
		web.navigationDelegate = self
		// The page says how it went in its fragment.
		watch = web.observe(\.url) { [weak self] _, _ in
			MainActor.assumeIsolated {
				switch self?.web.url?.fragment() {
				case "done": self?.end(nil)
				case "failed": self?.end("the Pi did not take it")
				default: break
				}
			}
		}
		Timer.scheduledTimer(withTimeInterval: seconds, repeats: false) { [weak self] _ in
			MainActor.assumeIsolated { self?.end("no answer in \(Int(seconds)) seconds") }
		}
		web.load(URLRequest(url: URL(string: app.origin.text + "/_pi-roam/sign-in/desktop-app/removed")!, timeoutInterval: seconds))
	}

	private func end(_ why: String?) {
		watch = nil
		web.navigationDelegate = nil
		web.stopLoading()
		done?(why)
		done = nil
	}

	func webView(
		_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
		decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void
	) {
		let own = action.request.url.flatMap(Origin.init) == origin
		decisionHandler(own ? .allow : .cancel)
		if !own, action.targetFrame?.isMainFrame != false { end("the Pi sent it to another site") }
	}

	func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error) {
		end(error.localizedDescription)
	}
	func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) { end(error.localizedDescription) }
	func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { end("its page ended") }
}

// MARK: - Where a bundle is

/// Where an app's bundle was when it was installed or last started: the disk, the bundle's number on it (kept when it is
/// renamed or moved on that disk, into the Trash too), and its path. A file of three lines in the app's data, which
/// uninstall.sh reads too.
struct Place {
	let disk: String
	let number: UInt64
	let path: String

	init?(of bundle: URL) {
		var info = stat()
		guard stat(bundle.path, &info) == 0, let disk = Self.disk(of: bundle) else { return nil }
		(self.disk, number, path) = (disk, UInt64(info.st_ino), bundle.path)
	}

	init?(in file: URL) {
		guard let text = try? String(contentsOf: file, encoding: .utf8) else { return nil }
		// The path is last, as it may be anything.
		let lines = text.split(separator: "\n", maxSplits: 2, omittingEmptySubsequences: false).map(String.init)
		guard lines.count == 3, !lines[0].isEmpty, let number = UInt64(lines[1]), lines[2].hasPrefix("/") else { return nil }
		(disk, self.number, path) = (lines[0], number, lines[2])
	}

	func write(to file: URL) {
		try? FileManager.default.createDirectory(
			at: file.deletingLastPathComponent(), withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
		try? Data("\(disk)\n\(number)\n\(path)".utf8).write(to: file, options: .atomic)
	}

	static func disk(of url: URL) -> String? {
		(try? url.resourceValues(forKeys: [.volumeUUIDStringKey]))?.volumeUUIDString
	}

	/// Whether something with that number is on the disk mounted at `root`. macOS finds a file by its number under
	/// `/.vol`, also in the Trash, whose list no app may read.
	func isThere(on root: URL) -> Bool {
		var info = stat()
		guard stat(root.path, &info) == 0 else { return true }
		return lstat("/.vol/\(info.st_dev)/\(number)", &info) == 0 || errno != ENOENT
	}
}

// MARK: - The sweep

enum Sweep {
	/// Clears what is left of apps whose bundle is gone from this Mac, `own` never. Any doubt keeps an app's data: losing
	/// it signs the person out.
	static func run(own: String) {
		let root = AppData(id: own).folder.deletingLastPathComponent()
		// If macOS does not find this very program by its number, its not finding another means nothing.
		guard let me = Place(of: Bundle.main.bundleURL) else { return }
		let disks = mounted()
		guard let myDisk = disks[me.disk], me.isThere(on: myDisk) else { return }

		let installed = installedIDs()
		let names = (try? FileManager.default.contentsOfDirectory(atPath: root.path)) ?? []
		for id in names where id != own && isID(id) && !installed.contains(id) {
			let data = AppData(id: id)
			func note(_ what: String) { fputs("What is left of \(id): \(what)\n", stderr) }
			// Without a note of where it was there is nothing to be sure of.
			guard let place = Place(in: data.placeFile) else { note("kept, where it was is not known"); continue }
			guard let disk = disks[place.disk] else { note("kept, its disk is not here"); continue }
			if place.isThere(on: disk) || owner(place.path) == AppFile.bundlePrefix + id { note("kept, it is still there"); continue }
			if isKnownElsewhere(AppFile.bundlePrefix + id) { note("kept, there is another copy"); continue }
			note(uninstall([id, "--left"]) ? "cleared, unless it runs" : "could not be cleared")
		}
		fputs("The sweep is done.\n", stderr)
	}

	private static func isID(_ name: String) -> Bool {
		(10...32).contains(name.utf8.count) && name.utf8.allSatisfy { (97...122).contains($0) || (48...57).contains($0) }
	}

	private static func owner(_ bundle: String) -> String? {
		NSDictionary(contentsOfFile: bundle + "/Contents/Info.plist")?["CFBundleIdentifier"] as? String
	}

	private static func installedIDs() -> Set<String> {
		let apps = URL.homeDirectory.appending(path: "Applications/Pi Apps")
		let names = (try? FileManager.default.contentsOfDirectory(atPath: apps.path)) ?? []
		return Set(
			names.compactMap { owner(apps.appending(path: $0).path) }.filter { $0.hasPrefix(AppFile.bundlePrefix) }
				.map { String($0.dropFirst(AppFile.bundlePrefix.count)) })
	}

	/// The disks here now, by their UUID.
	private static func mounted() -> [String: URL] {
		let roots = FileManager.default.mountedVolumeURLs(includingResourceValuesForKeys: [.volumeUUIDStringKey]) ?? []
		var disks: [String: URL] = [:]
		for root in roots + [URL.homeDirectory] { if let disk = Place.disk(of: root) { disks[disk] = root } }
		return disks
	}

	/// Whether macOS or Spotlight knows a bundle of this id: a copy on another disk has another number.
	private static func isKnownElsewhere(_ bundle: String) -> Bool {
		let known = NSWorkspace.shared.urlsForApplications(withBundleIdentifier: bundle)
		if known.contains(where: { owner($0.path) == bundle }) { return true }
		let found = output("/usr/bin/mdfind", ["kMDItemCFBundleIdentifier == '\(bundle)'"])
		return found?.split(separator: "\n").contains { owner(String($0)) == bundle } ?? false
	}

	/// Runs the uninstall.sh this program carries.
	private static func uninstall(_ arguments: [String]) -> Bool {
		output("/bin/sh", ["-s", "--"] + arguments, input: uninstallScript) != nil
	}

	/// What a program wrote, if it ended well.
	private static func output(_ path: String, _ arguments: [String], input: String = "") -> String? {
		let process = Process()
		let (inlet, outlet) = (Pipe(), Pipe())
		// A program that ends before it read everything must not end this one.
		signal(SIGPIPE, SIG_IGN)
		process.executableURL = URL(filePath: path)
		process.arguments = arguments
		(process.standardInput, process.standardOutput, process.standardError) = (inlet, outlet, FileHandle.nullDevice)
		guard (try? process.run()) != nil else { return nil }
		DispatchQueue.global().async {
			try? inlet.fileHandleForWriting.write(contentsOf: Data(input.utf8))
			try? inlet.fileHandleForWriting.close()
		}
		let text = String(decoding: outlet.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
		process.waitUntilExit()
		return process.terminationStatus == 0 ? text : nil
	}
}
