// The page: a web view that stays on the app's origin, with a notice of the launcher's own over it while there is no
// page to show. A page asks for everything a browser would do through its two delegates: dialogs are in Dialogs.swift,
// downloads in Downloads.swift.

import AppKit
import WebKit

@MainActor
final class Page: NSObject, WKNavigationDelegate {
	let app: AppFile
	let view = NSView()
	let web: WKWebView
	private let notice = Notice()
	let dialogs = Dialogs()
	let downloads = Downloads()

	/// The start address, opened in place of the app's until it led there, and who is told then.
	private var start: URL?
	private let used: (URL) -> Void
	/// Whether the last load the launcher began has a document: until then `web.url` is only where it wants to go.
	private var committed = false
	/// What Try again opens.
	private var again: URL?
	private var timer: Timer?
	private var closing = false
	/// When the person last clicked or pressed a key in the app, until a link of the page used it.
	private var gesture: TimeInterval?

	private static let retryAfter: TimeInterval = 5
	/// As long as browsers let a click count for a script it started.
	private static let gestureLasts: TimeInterval = 5

	init(app: AppFile, start: URL?, used: @escaping (URL) -> Void) {
		self.app = app
		self.start = start
		self.used = used
		let configuration = WKWebViewConfiguration()
		// Kept under the app's own bundle id, so each app has its own.
		configuration.websiteDataStore = .default()
		// A script opens a window only on a click, as in browsers.
		configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
		configuration.preferences.isElementFullscreenEnabled = true
		web = WKWebView(frame: .zero, configuration: configuration)
		super.init()

		for part in [web, notice] {
			part.frame = view.bounds
			part.autoresizingMask = [.width, .height]
			view.addSubview(part)
		}
		notice.isHidden = true
		notice.again = { [weak self] in self?.tryAgain() }
		web.navigationDelegate = self
		web.uiDelegate = self
		web.allowsMagnification = true
		let zoom = UserDefaults.standard.double(forKey: "zoom")
		if zoom > 0 { web.pageZoom = min(max(zoom, 0.3), 5) }
		dialogs.app = app
		dialogs.view = view
		downloads.begin = { [weak self] panel, answer in
			guard let self else { return answer(.cancel) }
			self.dialogs.begin(panel, { panel.beginSheetModal(for: $0, completionHandler: $1) }, answer)
		}
		downloads.failed = { [weak self] name, why in
			let alert = NSAlert()
			alert.messageText = "“\(name)” could not be saved"
			alert.informativeText = why
			self?.dialogs.show(alert) { _ in }
		}
		NSEvent.addLocalMonitorForEvents(matching: [.leftMouseDown, .leftMouseUp, .otherMouseUp, .keyDown]) {
			[weak self] event in
			self?.gesture = event.timestamp
			return event
		}
	}

	// MARK: - Loading

	func open() {
		closing = false
		load(start ?? app.url)
	}

	/// The app quits or goes: an empty page takes the place of this one, which is told so (`pagehide`) and stops.
	func close() {
		closing = true
		timer?.invalidate()
		dialogs.cancel()
		downloads.stop()
		web.loadHTMLString("", baseURL: nil)
	}

	private func load(_ url: URL) {
		timer?.invalidate()
		committed = false
		web.load(URLRequest(url: url))
	}

	private func startWorked() {
		if let start { used(start) }
		start = nil
	}

	func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
		committed = true
		again = nil
		timer?.invalidate()
		dialogs.cancel()
		if !notice.isHidden {
			notice.isHidden = true
			web.isHidden = false
			view.window?.makeFirstResponder(web)
		}
		// Read here and not later: Pi's page replaces its address within moments.
		if app.isReached(web.url) { startWorked() }
	}

	func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error) {
		failed(error)
	}

	func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) { failed(error) }

	private func failed(_ error: any Error) {
		if closing { return }
		let error = error as NSError
		// Not failures: a load another one replaced, and one the launcher itself refused or made a download.
		if error.domain == NSURLErrorDomain, error.code == NSURLErrorCancelled { return }
		if error.domain == "WebKitErrorDomain" { return }
		unreachable(error.userInfo[NSURLErrorFailingURLErrorKey] as? URL, error.localizedDescription)
	}

	private func unreachable(_ url: URL?, _ why: String) {
		let own = url.flatMap { Origin($0) == app.origin ? $0 : nil }
		say("\(app.name) can't be reached", why + "\nIt tries again by itself every few seconds.", again: own)
		timer = Timer.scheduledTimer(withTimeInterval: Self.retryAfter, repeats: false) { [weak self] _ in
			MainActor.assumeIsolated { self?.tryAgain() }
		}
	}

	func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
		if closing { return }
		say("The page stopped", "Its process ended. What was not saved in it is lost.", again: web.url)
	}

	/// Puts the notice in the page's place. Never with an address: it could be the start address.
	private func say(_ what: String, _ why: String, again url: URL?) {
		timer?.invalidate()
		dialogs.cancel()
		again = url
		notice.say(what, why)
		if notice.isHidden {
			notice.isHidden = false
			web.isHidden = true
			view.window?.makeFirstResponder(notice.button)
		}
	}

	private func tryAgain() {
		notice.tries()
		load(start ?? again ?? app.url)
	}

	// MARK: - Where it may go

	func webView(
		_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
		decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void
	) {
		decisionHandler(policy(action))
	}

	private func policy(_ action: WKNavigationAction) -> WKNavigationActionPolicy {
		guard let url = action.request.url else { return .cancel }
		if closing { return .allow }
		let origin = Origin(url)
		// A link with `download`. One to another site is a link like any other: browsers open it too.
		if action.shouldPerformDownload, origin == app.origin || ["blob", "data"].contains(url.scheme ?? "") {
			return .download
		}
		guard let target = action.targetFrame else {
			// A new window: the app has one, so the browser gets it, the Pi's own pages too.
			outside(url)
			return .cancel
		}
		// A frame inside the page is the page's business.
		if !target.isMainFrame || origin == app.origin { return .allow }
		if !outside(url), !committed {
			// The Pi answered the first page with a redirect: without a word the window would stay empty.
			say("\(app.name) has moved", "The Pi sent it to another site: \(url.host ?? "unknown").", again: nil)
		}
		return .cancel
	}

	/// Opens a link in the browser or the mail program, if the person started it: a page's script alone opens nothing.
	@discardableResult
	func outside(_ url: URL, started: Bool = false) -> Bool {
		guard ["http", "https", "mailto"].contains(url.scheme?.lowercased() ?? "") else { return false }
		guard started || gesture.map({ ProcessInfo.processInfo.systemUptime - $0 < Self.gestureLasts }) == true
		else { return false }
		// One click opens one link.
		gesture = nil
		NSWorkspace.shared.open(url)
		return true
	}

	func webView(
		_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
		decisionHandler: @escaping @MainActor (WKNavigationResponsePolicy) -> Void
	) {
		let http = response.response as? HTTPURLResponse
		if response.isForMainFrame, let status = http?.statusCode, [502, 503, 504].contains(status) {
			// A proxy answers in place of a Pi that is down. If the start address led here, it is used.
			if let start, app.isReached(http?.url), !app.isReached(start) { startWorked() }
			unreachable(http?.url, "The server in front of the Pi gets no answer from it (\(status)).")
			return decisionHandler(.cancel)
		}
		let disposition = http?.value(forHTTPHeaderField: "Content-Disposition")?.lowercased() ?? ""
		let isFile = disposition.split(separator: ";").first?.trimmingCharacters(in: .whitespaces) == "attachment"
		decisionHandler(isFile || !response.canShowMIMEType ? .download : .allow)
	}

	// MARK: - Downloads

	var isDownloading: Bool { downloads.isRunning }

	func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
		downloads.take(download)
	}

	func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
		downloads.take(download)
	}

	/// Download Image and Download Linked File in the page's context menu. WebKit has no public call for them, and drops
	/// them when nobody answers this one.
	@objc(_webView:contextMenuDidCreateDownload:)
	func contextMenu(_ webView: WKWebView, didCreate download: WKDownload) { downloads.take(download) }

	// MARK: - The View menu

	@objc func reloadPage(_ sender: Any?) {
		if !notice.isHidden || web.url == nil { tryAgain() } else { web.reload() }
	}

	@objc func actualSize(_ sender: Any?) { zoom(1) }
	@objc func zoomIn(_ sender: Any?) { zoom(web.pageZoom * 1.1) }
	@objc func zoomOut(_ sender: Any?) { zoom(web.pageZoom / 1.1) }

	private func zoom(_ factor: Double) {
		let factor = abs(factor - 1) < 0.01 ? 1 : min(max(factor, 0.3), 5)
		web.pageZoom = factor
		UserDefaults.standard.set(factor, forKey: "zoom")
	}
}

/// What the window says when there is no page: a line, why, and Try again.
@MainActor
final class Notice: NSView {
	var again: () -> Void = {}
	private let what = NSTextField(wrappingLabelWithString: "")
	private let why = NSTextField(wrappingLabelWithString: "")
	let button = NSButton(title: "Try again", target: nil, action: nil)

	init() {
		super.init(frame: .zero)
		what.font = .systemFont(ofSize: 20, weight: .semibold)
		why.textColor = .secondaryLabelColor
		for text in [what, why] {
			text.alignment = .center
			text.isSelectable = false
		}
		button.target = self
		button.action = #selector(press)
		button.keyEquivalent = "\r"
		let stack = NSStackView(views: [what, why, button])
		stack.orientation = .vertical
		stack.spacing = 12
		stack.translatesAutoresizingMaskIntoConstraints = false
		addSubview(stack)
		NSLayoutConstraint.activate([
			stack.centerXAnchor.constraint(equalTo: centerXAnchor),
			stack.centerYAnchor.constraint(equalTo: centerYAnchor),
			stack.widthAnchor.constraint(lessThanOrEqualTo: widthAnchor, constant: -40),
			stack.widthAnchor.constraint(lessThanOrEqualToConstant: 460),
		])
	}

	required init?(coder: NSCoder) { nil }

	@objc private func press() { again() }

	func say(_ what: String, _ why: String) {
		self.what.stringValue = what
		self.why.stringValue = why
		button.isEnabled = true
	}

	func tries() { button.isEnabled = false }
}
