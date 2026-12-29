// The two shortcuts of an app. Its own are found by their AppUserModelID, so a renamed one is still its own.
#pragma once
#include "app.h"

wstring appModelId(const wstring& id);

// Writes both, named after the app, takes its older ones away, and gives their paths. Throws a Failure.
std::vector<wstring> placeShortcuts(const App& app, const wstring& launcher, const wstring& icon);
std::vector<wstring> removeShortcuts(const wstring& id);  // the paths of those removed
bool shortcutsInPlace(const App& app, const wstring& launcher);
std::vector<wstring> ownShortcuts(const wstring& id);

// What the taskbar pins that belong to one of `ids` start: those launchers must stay.
std::vector<wstring> pinnedTargets(const std::vector<wstring>& ids);
