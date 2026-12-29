// The executable of every desktop app of a Pi (docs/design.md, "Mac"): a window for the one page its bundle's app.json
// names. `pi-app --check <folder>` checks what install.sh is about to install.

import AppKit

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

MainActor.assumeIsolated {
	let delegate = App()
	NSApplication.shared.delegate = delegate
	NSApplication.shared.setActivationPolicy(.regular)
	// The application holds its delegate weakly.
	withExtendedLifetime(delegate) { NSApplication.shared.run() }
}
