// What the tests do on the screen that a shell can't: click, press keys, list an app's windows and processes; and as an
// app of its own (`Catcher.app`), take mailto: and pitest: links and write them down.
import AppKit

func number(_ text: String) -> Double { Double(text)! }

final class Catcher: NSObject, NSApplicationDelegate {
	func application(_ application: NSApplication, open urls: [URL]) {
		let file = URL.temporaryDirectory.appending(path: "catcher.log")
		let old = (try? String(contentsOf: file, encoding: .utf8)) ?? ""
		try! (old + urls.map(\.absoluteString).joined(separator: "\n") + "\n").write(to: file, atomically: true, encoding: .utf8)
	}
}

func post(_ type: CGEventType, _ point: CGPoint, _ button: CGMouseButton) {
	CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: point, mouseButton: button)!.post(tap: .cghidEventTap)
	usleep(60000)
}

let args = CommandLine.arguments
switch args.count > 1 ? args[1] : "" {
case "click", "rightclick":
	let point = CGPoint(x: number(args[2]), y: number(args[3]))
	let right = args[1] == "rightclick"
	post(.mouseMoved, point, .left)
	post(right ? .rightMouseDown : .leftMouseDown, point, right ? .right : .left)
	post(right ? .rightMouseUp : .leftMouseUp, point, right ? .right : .left)
case "windows":  // <pid>: x y width height of its windows on the screen, the front one first
	let all = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as! [[String: Any]]
	for window in all where "\(window[kCGWindowOwnerPID as String]!)" == args[2] && window[kCGWindowLayer as String] as? Int == 0 {
		let b = window[kCGWindowBounds as String] as! [String: Double]
		print(b["X"]!, b["Y"]!, b["Width"]!, b["Height"]!, window[kCGWindowNumber as String]!)
	}
case "everything":  // every window on the screen, for a report of what covers it
	let all = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as! [[String: Any]]
	for window in all { print(window[kCGWindowOwnerName as String] ?? "", window[kCGWindowLayer as String]!, window[kCGWindowBounds as String]!) }
case "apps":  // <bundle id>: the processes of it
	for app in NSRunningApplication.runningApplications(withBundleIdentifier: args[2]) { print(app.processIdentifier) }
case "front":
	print(NSWorkspace.shared.frontmostApplication?.bundleIdentifier ?? "")
case "screen":
	let frame = NSScreen.screens[0].frame
	print(frame.width, frame.height)
case "default":  // <path of an app> <scheme>: makes it the scheme's default; without a path says the default
	if args.count == 3 {
		print(NSWorkspace.shared.urlForApplication(toOpen: URL(string: args[2] + "://x")!)?.path ?? "none")
	} else {
		let done = DispatchSemaphore(value: 0)
		NSWorkspace.shared.setDefaultApplication(at: URL(filePath: args[2]), toOpenURLsWithScheme: args[3]) { error in
			print(error.map { "\($0)" } ?? "ok")
			done.signal()
		}
		_ = done.wait(timeout: .now() + 10)
	}
default:
	let catcher = Catcher()
	NSApplication.shared.delegate = catcher
	NSApplication.shared.run()
}
