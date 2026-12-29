// The page's dialogs, file pickers and its asking for the microphone and the camera, each a sheet on the window.
//
// As in Pi's own Mac app (roam-mac's PageDialogs.swift): a dialog of a frame from another site says whose it is, and one
// whose page went is answered with cancel. WebKit ends the app if a dialog is never answered or answered twice, so every
// one goes through `begin`.

import AppKit
import WebKit

@MainActor
final class Dialogs {
	var app: AppFile?
	weak var view: NSView?
	private var open: [NSWindow] = []

	/// A dialog of the page. A frame from another site is named, so that its words are not taken for the Pi's.
	func alert(_ message: String, from frame: WKFrameInfo, cancel: Bool) -> NSAlert {
		// A long text would make the sheet taller than the screen, its buttons out of reach.
		let message = message.count > 2000 ? message.prefix(2000) + "…" : message
		let alert = NSAlert()
		let from = frame.securityOrigin
		let origin = Origin(scheme: from.protocol, host: from.host, port: from.port)
		if frame.isMainFrame || origin == app?.origin {
			alert.messageText = message
		} else {
			alert.messageText = origin.map { "An embedded page at \($0.text) says:" } ?? "An embedded page says:"
			alert.informativeText = message
		}
		alert.addButton(withTitle: "OK")
		if cancel { alert.addButton(withTitle: "Cancel") }
		return alert
	}

	func show(_ alert: NSAlert, _ answer: @escaping (Bool) -> Void) {
		begin(alert.window, { alert.beginSheetModal(for: $0, completionHandler: $1) }) { answer($0 == .alertFirstButtonReturn) }
	}

	/// Shows `sheet` through `show`; `answer` gets its answer once, cancel without a window.
	func begin(
		_ sheet: NSWindow, _ show: (NSWindow, @escaping (NSApplication.ModalResponse) -> Void) -> Void,
		_ answer: @escaping (NSApplication.ModalResponse) -> Void
	) {
		guard let window = view?.window else { return answer(.cancel) }
		// A page that asks without end must not keep the app from quitting.
		sheet.preventsApplicationTerminationWhenModal = false
		open.append(sheet)
		show(window) { [weak self] response in
			self?.open.removeAll { $0 === sheet }
			answer(response)
		}
	}

	/// Answers what is open with cancel, the newest first: the page that asked is gone.
	func cancel() {
		let sheets = open
		open = []
		for sheet in sheets.reversed() { view?.window?.endSheet(sheet, returnCode: .cancel) }
	}
}

extension Page: WKUIDelegate {
	func webView(
		_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo,
		completionHandler: @escaping @MainActor () -> Void
	) {
		dialogs.show(dialogs.alert(message, from: frame, cancel: false)) { _ in completionHandler() }
	}

	func webView(
		_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo,
		completionHandler: @escaping @MainActor (Bool) -> Void
	) {
		dialogs.show(dialogs.alert(message, from: frame, cancel: true)) { completionHandler($0) }
	}

	func webView(
		_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?,
		initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor (String?) -> Void
	) {
		let alert = dialogs.alert(prompt, from: frame, cancel: true)
		let field = NSTextField(string: defaultText ?? "")
		field.frame = NSRect(x: 0, y: 0, width: 260, height: 22)
		alert.accessoryView = field
		alert.window.initialFirstResponder = field
		dialogs.show(alert) { completionHandler($0 ? field.stringValue : nil) }
	}

	func webView(
		_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo,
		completionHandler: @escaping @MainActor ([URL]?) -> Void
	) {
		let panel = NSOpenPanel()
		// An input that takes folders takes only those, as in browsers.
		panel.canChooseFiles = !parameters.allowsDirectories
		panel.canChooseDirectories = parameters.allowsDirectories
		panel.allowsMultipleSelection = parameters.allowsMultipleSelection
		panel.directoryURL = Downloads.folder
		dialogs.begin(panel, { panel.beginSheetModal(for: $0, completionHandler: $1) }) {
			guard $0 == .OK else { return completionHandler(nil) }
			if let first = panel.urls.first { Downloads.folder = first.deletingLastPathComponent() }
			completionHandler(panel.urls)
		}
	}

	/// Granted to the app's own pages: macOS itself asks the person, once for the app, by the app's name. A frame from
	/// another site gets nothing, as that question would not name it.
	func webView(
		_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
		initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
		decisionHandler: @escaping @MainActor (WKPermissionDecision) -> Void
	) {
		let asks = [origin, frame.securityOrigin].map { Origin(scheme: $0.protocol, host: $0.host, port: $0.port) }
		decisionHandler(asks.allSatisfy { $0 == app.origin } ? .grant : .deny)
	}

	/// `window.open`, which WebKit lets a script do on a click only.
	func webView(
		_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction,
		windowFeatures: WKWindowFeatures
	) -> WKWebView? {
		if let url = action.request.url { outside(url, started: true) }
		return nil
	}
}
