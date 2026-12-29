// Downloads: straight into the person's Downloads folder, a second file of a name numbered as the Finder does.

import AppKit
import WebKit

@MainActor
final class Downloads: NSObject, WKDownloadDelegate {
	/// Told a file's name and why it did not come.
	var failed: (String, String) -> Void = { _, _ in }
	/// The downloads that run, and the file of each once WebKit asked for it.
	private var running: [ObjectIdentifier: (download: WKDownload, file: URL?)] = [:]

	var isRunning: Bool { !running.isEmpty }

	func take(_ download: WKDownload) {
		running[ObjectIdentifier(download)] = (download, nil)
		download.delegate = self
	}

	/// The app ends: half a file would look like a whole one.
	func stop() {
		for (download, file) in running.values {
			download.cancel(nil)
			if let file { try? FileManager.default.removeItem(at: file) }
		}
		running = [:]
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
		let folder = URL.downloadsDirectory
		try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
		let taken = Set(running.values.compactMap { $0.file?.lastPathComponent.lowercased() })
		let file = Self.free(name, in: folder) {
			taken.contains($0.lowercased()) || FileManager.default.fileExists(atPath: folder.appending(path: $0).path)
		}
		running[key]?.file = file
		completionHandler(file)
	}

	/// `name`, or `name 2`, `name 3`, before its extension.
	static func free(_ name: String, in folder: URL, taken: (String) -> Bool) -> URL {
		let safe = name.replacingOccurrences(of: "/", with: "-")
		let ext = (safe as NSString).pathExtension
		let base = ext.isEmpty ? safe : (safe as NSString).deletingPathExtension
		var file = safe
		var number = 2
		while taken(file) {
			file = "\(base) \(number)" + (ext.isEmpty ? "" : ".\(ext)")
			number += 1
		}
		return folder.appending(path: file, directoryHint: .notDirectory)
	}

	func downloadDidFinish(_ download: WKDownload) {
		guard let file = running.removeValue(forKey: ObjectIdentifier(download))?.file else { return }
		// The Downloads stack in the Dock bounces.
		DistributedNotificationCenter.default().post(
			name: Notification.Name("com.apple.DownloadFileFinished"), object: file.path)
	}

	func download(_ download: WKDownload, didFailWithError error: any Error, resumeData: Data?) {
		guard let (_, file) = running.removeValue(forKey: ObjectIdentifier(download)) else { return }
		if let file { try? FileManager.default.removeItem(at: file) }
		failed(file?.lastPathComponent ?? "The file", error.localizedDescription)
	}
}
