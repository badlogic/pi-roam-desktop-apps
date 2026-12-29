// What the tests do on the screen that a shell can't: click, press keys, list an app's windows and processes; and as an
// app of its own (`Catcher.app`), take mailto: and pitest: links and write them down.
import AVFoundation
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

/// The first element under `element` that has `name`, by going through all of them.
func find(_ element: AXUIElement, _ name: String, _ depth: Int = 0) -> CGRect? {
	func value(_ attribute: String) -> AnyObject? {
		var value: AnyObject?
		return AXUIElementCopyAttributeValue(element, attribute as CFString, &value) == .success ? value : nil
	}
	let names = [kAXTitleAttribute, kAXValueAttribute, kAXDescriptionAttribute, kAXFilenameAttribute].map { value($0) as? String }
	if names.contains(name), let position = value(kAXPositionAttribute), let size = value(kAXSizeAttribute) {
		var (point, extent) = (CGPoint.zero, CGSize.zero)
		AXValueGetValue(position as! AXValue, .cgPoint, &point)
		AXValueGetValue(size as! AXValue, .cgSize, &extent)
		return CGRect(origin: point, size: extent)
	}
	guard depth < 25 else { return nil }
	for child in value(kAXChildrenAttribute) as? [AXUIElement] ?? [] {
		if let found = find(child, name, depth + 1) { return found }
	}
	return nil
}

/// A short film of one color, 320 by 240, two seconds, H.264.
func film(_ path: String) async throws {
	let writer = try AVAssetWriter(outputURL: URL(filePath: path), fileType: .mp4)
	let input = AVAssetWriterInput(
		mediaType: .video, outputSettings: [AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: 320, AVVideoHeightKey: 240])
	let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: nil)
	writer.add(input)
	writer.startWriting()
	writer.startSession(atSourceTime: .zero)
	for number in 0..<60 {
		var buffer: CVPixelBuffer?
		CVPixelBufferCreate(nil, 320, 240, kCVPixelFormatType_32BGRA, nil, &buffer)
		CVPixelBufferLockBaseAddress(buffer!, [])
		let bytes = CVPixelBufferGetBaseAddress(buffer!)!.assumingMemoryBound(to: UInt32.self)
		for pixel in 0..<(CVPixelBufferGetBytesPerRow(buffer!) / 4 * 240) { bytes[pixel] = 0xFF20_C040 }
		CVPixelBufferUnlockBaseAddress(buffer!, [])
		while !input.isReadyForMoreMediaData { try await Task.sleep(nanoseconds: 1_000_000) }
		adaptor.append(buffer!, withPresentationTime: CMTime(value: Int64(number), timescale: 30))
	}
	input.markAsFinished()
	await writer.finishWriting()
	if let error = writer.error { throw error }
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
case "texts":  // <pid>: every text its windows show
	func walk(_ element: AXUIElement, _ depth: Int) {
		var value: AnyObject?
		AXUIElementCopyAttributeValue(element, kAXRoleAttribute as CFString, &value)
		if value as? String == kAXStaticTextRole, AXUIElementCopyAttributeValue(element, kAXValueAttribute as CFString, &value) == .success {
			print(value as? String ?? "")
		}
		guard depth < 12, AXUIElementCopyAttributeValue(element, kAXChildrenAttribute as CFString, &value) == .success else { return }
		for child in value as? [AXUIElement] ?? [] { walk(child, depth + 1) }
	}
	walk(AXUIElementCreateApplication(pid_t(args[2])!), 0)
case "field":  // <pid>: what is in the first text field of its first sheet
	func walk(_ element: AXUIElement, _ inSheet: Bool, _ depth: Int) -> String? {
		var value: AnyObject?
		AXUIElementCopyAttributeValue(element, kAXRoleAttribute as CFString, &value)
		let role = value as? String
		if inSheet, role == kAXTextFieldRole, AXUIElementCopyAttributeValue(element, kAXValueAttribute as CFString, &value) == .success {
			return value as? String
		}
		guard depth < 25, AXUIElementCopyAttributeValue(element, kAXChildrenAttribute as CFString, &value) == .success else { return nil }
		for child in value as? [AXUIElement] ?? [] {
			if let text = walk(child, inSheet || role == kAXSheetRole, depth + 1) { return text }
		}
		return nil
	}
	print(walk(AXUIElementCreateApplication(pid_t(args[2])!), false, 0) ?? "")
case "find":  // <pid> <name>: x y width height of what has that name on the screen
	if let r = find(AXUIElementCreateApplication(pid_t(args[2])!), args[3]) { print(r.minX, r.minY, r.width, r.height) }
case "drag":  // from x y to x y, as slowly as a hand
	let (from, to) = (CGPoint(x: number(args[2]), y: number(args[3])), CGPoint(x: number(args[4]), y: number(args[5])))
	post(.mouseMoved, from, .left)
	post(.leftMouseDown, from, .left)
	usleep(300000)
	for step in 1...30 {
		let part = Double(step) / 30
		post(.leftMouseDragged, CGPoint(x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part), .left)
	}
	usleep(500000)
	post(.leftMouseDragged, CGPoint(x: to.x + 2, y: to.y), .left)
	usleep(300000)
	post(.leftMouseUp, CGPoint(x: to.x + 2, y: to.y), .left)
case "film":
	try await film(args[2])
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
