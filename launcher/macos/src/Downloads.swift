// Downloads: each asks where it goes with the system's Save panel, in the folder this app used last.
//
// WebKit writes only into a file that does not exist yet, so each comes into a folder of its own that the system gives
// for replacing the chosen file (on the same disk), and is moved over it once it is whole: a save that fails or is cut
// off leaves the file of before, and no half one.

import AppKit
import WebKit

@MainActor
final class Downloads: NSObject, WKDownloadDelegate {
	private struct Saving {
		let download: WKDownload
		/// The folder it comes into, once the person chose where it goes; gone when it ended.
		var folder: URL?
		var target: URL?
		/// How large it is, if the Pi said.
		var size: Int64 = -1
		/// Whether the person said yes to replacing the file there.
		var replaces = false
	}

	/// Shows a panel on the app's window; the answer comes once.
	var begin: (NSSavePanel, @escaping (NSApplication.ModalResponse) -> Void) -> Void = { $1(.cancel) }
	/// Told a file's name and why it did not come.
	var failed: (String, String) -> Void = { _, _ in }
	private var running: [ObjectIdentifier: Saving] = [:]

	/// Whether one is being written: one that still asks loses nothing.
	var isRunning: Bool { running.values.contains { $0.folder != nil } }

	func take(_ download: WKDownload) {
		running[ObjectIdentifier(download)] = Saving(download: download)
		download.delegate = self
	}

	/// The app ends.
	func stop() {
		for saving in running.values {
			saving.download.cancel(nil)
			if let folder = saving.folder { try? FileManager.default.removeItem(at: folder) }
		}
		running = [:]
	}

	/// The folder the app's panels open in: where the person last opened or saved a file, at first Downloads.
	static var folder: URL {
		get {
			let last = UserDefaults.standard.string(forKey: "folder").map { URL(filePath: $0, directoryHint: .isDirectory) }
			var isFolder: ObjCBool = false
			if let last, FileManager.default.fileExists(atPath: last.path, isDirectory: &isFolder), isFolder.boolValue {
				return last
			}
			return .downloadsDirectory
		}
		set { UserDefaults.standard.set(newValue.path, forKey: "folder") }
	}

	func download(
		_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename name: String,
		completionHandler: @escaping @MainActor (URL?) -> Void
	) {
		let key = ObjectIdentifier(download)
		if let status = (response as? HTTPURLResponse)?.statusCode, status >= 400 {
			// Else the error's page would be saved under the file's name.
			running[key] = nil
			failed(name, "The Pi answered \(status).")
			return completionHandler(nil)
		}
		let panel = NSSavePanel()
		panel.nameFieldStringValue = name.replacingOccurrences(of: "/", with: "-")
		panel.directoryURL = Self.folder
		panel.canCreateDirectories = true
		panel.isExtensionHidden = false
		begin(panel) { [weak self] answer in
			guard let self, self.running[key] != nil, answer == .OK, let chosen = panel.url else {
				self?.running[key] = nil
				return completionHandler(nil)
			}
			Self.folder = chosen.deletingLastPathComponent()
			// A link's own file is meant, not the link.
			let target = chosen.resolvingSymlinksInPath()
			do {
				let folder = try Self.folder(for: target)
				self.running[key]?.folder = folder
				self.running[key]?.target = target
				self.running[key]?.size = response.expectedContentLength
				self.running[key]?.replaces = FileManager.default.fileExists(atPath: target.path)
				completionHandler(folder.appending(path: "download"))
			} catch {
				self.running[key] = nil
				self.failed(target.lastPathComponent, error.localizedDescription)
				completionHandler(nil)
			}
		}
	}

	/// A new folder on the disk of `target`. A disk where the system has no place for one (some network disks) gets a
	/// hidden one beside the file.
	private static func folder(for target: URL) throws -> URL {
		let files = FileManager.default
		if let folder = try? files.url(
			for: .itemReplacementDirectory, in: .userDomainMask, appropriateFor: target, create: true)
		{
			return folder
		}
		let folder = target.deletingLastPathComponent().appending(path: ".pi-app-\(UUID().uuidString)")
		try files.createDirectory(at: folder, withIntermediateDirectories: false)
		return folder
	}

	func downloadDidFinish(_ download: WKDownload) {
		guard let saving = running.removeValue(forKey: ObjectIdentifier(download)), let folder = saving.folder,
			let target = saving.target
		else { return }
		defer { try? FileManager.default.removeItem(at: folder) }
		let file = folder.appending(path: "download")
		do {
			if saving.replaces, FileManager.default.fileExists(atPath: target.path) {
				_ = try FileManager.default.replaceItemAt(target, withItemAt: file)
			} else {
				// Fails when a file came there meanwhile, which nobody said may go.
				try FileManager.default.moveItem(at: file, to: target)
			}
		} catch { return failed(target.lastPathComponent, error.localizedDescription) }
		// The Downloads stack in the Dock bounces, if it went there.
		DistributedNotificationCenter.default().post(
			name: Notification.Name("com.apple.DownloadFileFinished"), object: target.path)
	}

	/// WebKit calls a full disk "cancelled", which nobody understands.
	private static func reason(_ error: any Error, _ saving: Saving) -> String {
		guard (error as NSError).code == NSURLErrorCancelled else { return error.localizedDescription }
		let room = saving.folder.flatMap { try? $0.resourceValues(forKeys: [.volumeAvailableCapacityKey]).volumeAvailableCapacity }
		// What came of it is gone from the disk by now, so all of it has to have room.
		if saving.size < 0 { return "It was cut off, or the disk is full." }
		return room.map { Int64($0) < saving.size } == true ? "There is not enough room on the disk." : "It was cut off."
	}

	func download(_ download: WKDownload, didFailWithError error: any Error, resumeData: Data?) {
		// Cancelled in the panel: no longer among those running.
		guard let saving = running.removeValue(forKey: ObjectIdentifier(download)) else { return }
		failed(saving.target?.lastPathComponent ?? "The file", Self.reason(error, saving))
		if let folder = saving.folder { try? FileManager.default.removeItem(at: folder) }
	}
}
