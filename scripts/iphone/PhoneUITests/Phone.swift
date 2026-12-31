import XCTest

/// Drives the simulator from a script file: one step a line. What it saw is printed, pictures are attached as files.
final class Phone: XCTestCase {
	let out = ProcessInfo.processInfo.environment["PHONE_OUT"]!
	func testSteps() throws {
		continueAfterFailure = true
		let steps = try String(contentsOfFile: ProcessInfo.processInfo.environment["PHONE_STEPS"]!, encoding: .utf8)
		var app = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
		for line in steps.split(separator: "\n").map(String.init) where !line.hasPrefix("#") {
			let p = line.split(separator: " ", maxSplits: 1).map(String.init); let arg = p.count > 1 ? p[1] : ""
			print("STEP \(line)")
			switch p[0] {
			case "app": app = XCUIApplication(bundleIdentifier: arg)
			case "launch": app.launch()
			case "activate": app.activate()
			case "home": XCUIDevice.shared.press(.home); app = XCUIApplication(bundleIdentifier: "com.apple.springboard")
			case "wait": sleep(UInt32(arg)!)
			case "tap", "try":
				let q = (p[0] == "tap" && arg.hasPrefix("*") ? app.descendants(matching: .any) : app.descendants(matching: .any)).matching(NSPredicate(format: "label MATCHES[c] %@ OR identifier MATCHES[c] %@", arg, arg))
				let e = q.firstMatch
				if e.waitForExistence(timeout: p[0] == "try" ? 3 : 12) {
					let label = e.label, frame = e.frame
					e.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap(); print("OK \(label) \(frame)")
				} else { print("MISSING \(arg)") }
			case "at": let c = arg.split(separator: ",").map { Double($0)! }; app.coordinate(withNormalizedOffset: CGVector(dx: c[0], dy: c[1])).tap()
			case "hold": let e = app.descendants(matching: .any).matching(NSPredicate(format: "label MATCHES[c] %@", arg)).firstMatch; if e.waitForExistence(timeout: 8) { e.press(forDuration: 1.3) } else { print("MISSING \(arg)") }
			case "up": app.swipeUp()
			case "left": app.swipeLeft()
			case "type": app.typeText(arg)
			case "enter": app.typeText("\n")
			case "shot": try XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "\(out)/\(arg).png"))
			case "see": for l in app.debugDescription.split(separator: "\n") where l.contains("label:") || l.contains("identifier:") { print("SEE \(l.trimmingCharacters(in: .whitespaces).prefix(200))") }
			default: print("?? \(line)")
			}
		}
	}
}
