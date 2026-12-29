// The app's line in Windows' own list of installed apps (Settings), under the person's key of the registry.
#pragma once
#include "app.h"

struct Entry {
  wstring name;
  wstring launcher;  // the program its Uninstall button starts
};

void writeEntry(const App& app, const wstring& launcher);
void removeEntry(const wstring& id);
std::optional<Entry> readEntry(const wstring& id);
bool entryInPlace(const App& app, const wstring& launcher);
std::vector<wstring> entryLaunchers();  // of every app in the list: a half-removed one still needs its launcher
