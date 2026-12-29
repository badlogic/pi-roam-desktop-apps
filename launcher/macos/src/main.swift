// The executable of every desktop app of a Pi (docs/design.md, "Mac"): a window for the one page its bundle's app.json
// names. install.sh and uninstall.sh run it too:
//
//   pi-app --check <folder>      checks what is about to be installed
//   pi-app --installed           notes where the new bundle is, and clears what is left of apps that are gone
//   pi-app --tell-removed        tells the Pi that this app goes; exit 0 if it knows now
//   pi-app --say <what> <why>    a message, once an app is gone that would have said it

import AppKit
import WebKit

/// The app.json of the bundle this program is in.
func ownApp() throws -> AppFile {
	guard let file = Bundle.main.url(forResource: "app", withExtension: "json"), let data = try? Data(contentsOf: file)
	else { throw Refused("This program opens one page of a Pi as an app. A Pi installs it; it does nothing by itself.") }
	return try AppFile(data)
}

setvbuf(stdout, nil, _IOLBF, 0)
let arguments = CommandLine.arguments
if arguments.count > 1, arguments[1] == "--check" {
	do {
		guard arguments.count == 3 else { throw Refused("Which folder?") }
		print(try AppFile.check(URL(filePath: arguments[2])), terminator: "")
		exit(0)
	} catch {
		fputs(((error as? Refused)?.reason ?? "The folder can't be read.") + "\n", stderr)
		exit(1)
	}
}

if arguments.count == 2, arguments[1] == "--installed" {
	guard let app = try? ownApp() else { exit(1) }
	Place(of: Bundle.main.bundleURL)?.write(to: AppData(id: app.id).placeFile)
	Sweep.run(own: app.id)
	exit(0)
}
if arguments.count == 2, arguments[1] == "--tell-removed" {
	MainActor.assumeIsolated {
		guard let app = try? ownApp() else { exit(1) }
		NSApplication.shared.setActivationPolicy(.accessory)
		let farewell = Farewell(app) { why in
			if let why { fputs("The Pi could not be told: \(why)\n", stderr) }
			exit(why == nil ? 0 : 1)
		}
		withExtendedLifetime(farewell) { NSApplication.shared.run() }
	}
}
if arguments.count == 4, arguments[1] == "--say" {
	MainActor.assumeIsolated {
		NSApplication.shared.setActivationPolicy(.accessory)
		let alert = NSAlert()
		alert.messageText = arguments[2]
		alert.informativeText = arguments[3]
		if let icon = NSImage(contentsOf: URL(filePath: arguments[0]).deletingLastPathComponent().appending(path: "app.icns")) {
			alert.icon = icon
		}
		// Shown once the program runs as an app: before that VoiceOver finds nothing of it.
		DispatchQueue.main.async {
			NSApp.activate()
			alert.runModal()
			exit(0)
		}
		NSApplication.shared.run()
	}
}

MainActor.assumeIsolated {
	let delegate = App()
	NSApplication.shared.delegate = delegate
	NSApplication.shared.setActivationPolicy(.regular)
	// The application holds its delegate weakly.
	withExtendedLifetime(delegate) { NSApplication.shared.run() }
}
