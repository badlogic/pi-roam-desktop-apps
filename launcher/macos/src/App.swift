// The app: its files read, its one window, its menu bar, one process for it.

import AppKit
import WebKit

@MainActor
final class App: NSObject, NSApplicationDelegate, NSWindowDelegate {
	private var app: AppFile?
	private var page: Page?
	private var window: NSWindow?
	private var signals: [DispatchSourceSignal] = []

	func applicationDidFinishLaunching(_ notification: Notification) {
		do {
			guard let file = Bundle.main.url(forResource: "app", withExtension: "json"), let data = try? Data(contentsOf: file)
			else { throw Refused("This program opens one page of a Pi as an app. A Pi installs it; it does nothing by itself.") }
			try open(AppFile(data))
		} catch {
			let alert = NSAlert()
			alert.messageText = "This app can't be opened"
			alert.informativeText = (error as? Refused)?.reason ?? ""
			NSApp.activate()
			alert.runModal()
			exit(1)
		}
	}

	private func open(_ app: AppFile) throws {
		let data = AppData(id: app.id)
		let another = Notification.Name(app.bundleID + ".show")
		guard data.lock() else {
			// `open` brings the running app forward by itself; this is for a second process started past it.
			let others = NSRunningApplication.runningApplications(withBundleIdentifier: app.bundleID)
			others.filter { $0 != .current }.forEach { NSApp.yieldActivation(to: $0) }
			DistributedNotificationCenter.default().postNotificationName(another, object: nil, deliverImmediately: true)
			exit(0)
		}
		let start = try data.start(of: app)
		DistributedNotificationCenter.default().addObserver(forName: another, object: nil, queue: .main) { [weak self] _ in
			MainActor.assumeIsolated { self?.show() }
		}
		// install.sh and uninstall.sh end the app with a signal: it goes the way Quit goes, without asking.
		for number in [SIGTERM, SIGINT, SIGHUP] {
			signal(number, SIG_IGN)
			let source = DispatchSource.makeSignalSource(signal: number, queue: .main)
			source.setEventHandler { [weak self] in MainActor.assumeIsolated { self?.end() } }
			source.resume()
			signals.append(source)
		}

		let page = Page(app: app, start: start) { data.used($0) }
		self.page = page
		self.app = app
		window = makeWindow(app, page)
		NSApp.mainMenu = makeMenu(app.name)
		show()
		page.load()
	}

	private func makeWindow(_ app: AppFile, _ page: Page) -> NSWindow {
		let window = NSWindow(
			contentRect: NSRect(x: 0, y: 0, width: 1100, height: 760),
			styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
		window.title = app.name
		window.contentView = page.view
		window.contentMinSize = NSSize(width: 320, height: 240)
		window.isReleasedWhenClosed = false
		window.tabbingMode = .disallowed
		window.isRestorable = false
		window.collectionBehavior.insert(.fullScreenPrimary)
		window.delegate = self
		window.center()
		// AppKit writes the frame to the app's own defaults as it changes.
		window.setFrameUsingName("window")
		window.setFrame(Self.onScreen(window.frame, NSScreen.screens.map(\.visibleFrame)), display: false)
		window.setFrameAutosaveName("window")
		window.initialFirstResponder = page.web
		return window
	}

	/// `frame`, moved to the first screen and made to fit it when its title bar can't be reached on any.
	static func onScreen(_ frame: NSRect, _ screens: [NSRect]) -> NSRect {
		let title = NSRect(x: frame.minX, y: frame.maxY - 28, width: frame.width, height: 28)
		if screens.contains(where: { $0.intersection(title).width >= 100 && $0.intersection(title).height >= 20 }) {
			return frame
		}
		guard let main = screens.first else { return frame }
		let size = NSSize(width: min(frame.width, main.width), height: min(frame.height, main.height))
		return NSRect(
			x: main.midX - size.width / 2, y: main.midY - size.height / 2, width: size.width, height: size.height)
	}

	private func show() {
		NSApp.activate()
		if window?.isMiniaturized == true { window?.deminiaturize(nil) }
		window?.makeKeyAndOrderFront(nil)
	}

	func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
		show()
		return false
	}

	func applicationSupportsSecureRestorableState(_ app: NSApplication) -> Bool { true }
	func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

	// MARK: - Quitting

	/// Ends the app without a question: none may keep an uninstall waiting.
	private func end() { leave { exit(0) } }

	/// Closes the page as a browser closes a tab, then calls `done`.
	///
	/// WebKit's own processes write what a page saved (localStorage) up to half a second later, and end with the app: one
	/// that quit at once would lose it.
	private func leave(_ done: @escaping @MainActor () -> Void) {
		window?.orderOut(nil)
		page?.close()
		UserDefaults.standard.synchronize()
		DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { MainActor.assumeIsolated { done() } }
	}

	func windowShouldClose(_ sender: NSWindow) -> Bool { mayEnd() }

	func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
		// The window closed: it asked already.
		guard page != nil else { return .terminateNow }
		if window?.isVisible == true || window?.isMiniaturized == true, !mayEnd() { return .terminateCancel }
		leave { NSApp.reply(toApplicationShouldTerminate: true) }
		return .terminateLater
	}

	/// Whether the app may end: a download that still runs would be lost, so the person says.
	private func mayEnd() -> Bool {
		guard page?.isDownloading == true else { return true }
		let alert = NSAlert()
		alert.messageText = "A download is still running"
		alert.informativeText = "It stops when the app quits."
		alert.addButton(withTitle: "Quit")
		alert.addButton(withTitle: "Cancel")
		return alert.runModal() == .alertFirstButtonReturn
	}

	// MARK: - Removing

	/// Asks, then runs uninstall.sh, which ends this process and removes the app with its data.
	@objc private func removeApp(_ sender: Any?) {
		guard let app else { return }
		let alert = NSAlert()
		alert.messageText = "Remove “\(app.name)” from this Mac?"
		alert.informativeText =
			"The app, its sign-in here and what it saved here go. Its sign-in stays in the list on the Pi until it is removed there too."
		alert.addButton(withTitle: "Remove").hasDestructiveAction = true
		alert.addButton(withTitle: "Cancel")
		guard alert.runModal() == .alertFirstButtonReturn else { return }
		do {
			// The script is in this program (build.sh), and runs from a folder of its own: the bundle goes meanwhile.
			let folder = try FileManager.default.url(
				for: .itemReplacementDirectory, in: .userDomainMask, appropriateFor: .temporaryDirectory, create: true)
			let script = folder.appending(path: "uninstall.sh")
			try uninstallScript.write(to: script, atomically: true, encoding: .utf8)
			let shell = Process()
			shell.executableURL = URL(filePath: "/bin/sh")
			shell.arguments = ["-c", "sh \"$0/uninstall.sh\" \"$1\" >/dev/null; code=$?; rm -rf \"$0\"; exit $code", folder.path, app.id]
			shell.currentDirectoryURL = URL(filePath: "/")
			shell.terminationHandler = { shell in
				// Still here: it did not work.
				Task { @MainActor in if shell.terminationStatus != 0 { self.notRemoved() } }
			}
			try shell.run()
		} catch { notRemoved() }
	}

	private func notRemoved() {
		let alert = NSAlert()
		alert.messageText = "The app could not be removed"
		alert.informativeText = "You can move it to the Trash: it is in Applications in your home folder, under Pi Apps."
		alert.runModal()
	}

	// MARK: - The menu bar

	private func makeMenu(_ name: String) -> NSMenu {
		func item(_ title: String, _ action: Selector?, _ key: String = "", _ mask: NSEvent.ModifierFlags = .command)
			-> NSMenuItem
		{
			let item = NSMenuItem(title: title, action: action, keyEquivalent: key)
			item.keyEquivalentModifierMask = mask
			return item
		}
		/// The same command under a second key, never seen.
		func also(_ action: Selector, _ key: String, _ mask: NSEvent.ModifierFlags) -> NSMenuItem {
			let item = item("", action, key, mask)
			item.isHidden = true
			item.allowsKeyEquivalentWhenHidden = true
			return item
		}
		func menu(_ title: String, _ items: [NSMenuItem]) -> NSMenuItem {
			let holder = NSMenuItem(title: title, action: nil, keyEquivalent: "")
			let menu = NSMenu(title: title)
			items.forEach { menu.addItem($0) }
			holder.submenu = menu
			return holder
		}
		let window = menu(
			"Window",
			[
				item("Close", #selector(NSWindow.performClose(_:)), "w"),
				item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"),
				item("Zoom", #selector(NSWindow.performZoom(_:))),
				.separator(),
				item("Bring All to Front", #selector(NSApplication.arrangeInFront(_:))),
			])
		let bar = NSMenu()
		bar.items = [
			menu(
				name,
				[
					item("About \(name)", #selector(NSApplication.orderFrontStandardAboutPanel(_:))),
					item("Remove This App…", #selector(removeApp(_:))),
					.separator(),
					item("Hide \(name)", #selector(NSApplication.hide(_:)), "h"),
					item("Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]),
					item("Show All", #selector(NSApplication.unhideAllApplications(_:))),
					.separator(),
					item("Quit \(name)", #selector(NSApplication.terminate(_:)), "q"),
				]),
			// Without these items the keys do nothing in a web view.
			menu(
				"Edit",
				[
					item("Undo", Selector(("undo:")), "z"),
					item("Redo", Selector(("redo:")), "z", [.command, .shift]),
					.separator(),
					item("Cut", #selector(NSText.cut(_:)), "x"),
					item("Copy", #selector(NSText.copy(_:)), "c"),
					item("Paste", #selector(NSText.paste(_:)), "v"),
					item(
						"Paste and Match Style", #selector(NSTextView.pasteAsPlainText(_:)), "v",
						[.command, .option, .shift]),
					item("Delete", #selector(NSText.delete(_:))),
					item("Select All", #selector(NSText.selectAll(_:)), "a"),
				]),
			// AppKit adds Enter Full Screen to a menu of this name.
			menu(
				"View",
				[
					// Not Ctrl+R: that is a terminal's search, in a page that shows one.
					item("Reload", #selector(Page.reloadPage(_:)), "r"),
					also(#selector(Page.reloadPage(_:)), String(UnicodeScalar(NSF5FunctionKey)!), []),
					.separator(),
					item("Actual Size", #selector(Page.actualSize(_:)), "0"),
					item("Zoom In", #selector(Page.zoomIn(_:)), "+"),
					also(#selector(Page.zoomIn(_:)), "=", .command),
					item("Zoom Out", #selector(Page.zoomOut(_:)), "-"),
				]),
			window,
		]
		for item in bar.items[2].submenu!.items where item.action != nil { item.target = page }
		NSApp.windowsMenu = window.submenu
		return bar
	}
}
