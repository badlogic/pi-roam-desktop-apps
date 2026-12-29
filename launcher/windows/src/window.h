// The window of one app.
#pragma once
#include "base.h"

// Opens the app, or brings its window forward when it runs. Returns when the window is closed.
int runApp(const wstring& id, int show);
