// Installs and removes apps; the trailer of a download.
#pragma once
#include "app.h"

struct Package {
  App app;
  string icon;
};

// The program's own bytes without a trailer, and what the trailer carries. A damaged trailer throws a Failure.
struct Self {
  string program;
  std::optional<Package> carried;
};
Self readSelf();
Self splitProgram(string file);

Package readPackage(const wstring& folder);

enum class Open { No, IfWasOpen, Yes };
std::vector<wstring> install(Package package, const string& program, Open open);  // the shortcuts' paths

struct Removed {
  std::vector<wstring> shortcuts;
  bool was = false;   // it was installed
  bool told = false;  // the Pi ended its sign-in
};
Removed uninstall(const wstring& id, bool tell);
void tidyAsCopy(DWORD waitFor, HANDLE file);  // --tidy, see tidyLater

void openApp(const wstring& id, const wstring& launcher);
