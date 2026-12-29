// The window's size and place between starts (window.json).
#pragma once
#include "base.h"

struct Placement {
  RECT at;
  bool maximized = false;
  wstring folder;  // where the app saved a file last
};
std::optional<Placement> readPlacement(std::string_view json);
string writePlacement(const Placement& placement);

// Moved and shrunk so that its title bar can be taken hold of on one of the screens' work areas.
RECT onScreen(RECT at, const std::vector<RECT>& screens);
std::vector<RECT> workAreas();  // the main screen's first
