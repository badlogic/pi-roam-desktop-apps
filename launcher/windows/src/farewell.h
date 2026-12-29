// Tells the Pi that an app is removed, with the sign-in its browser data holds: no window, five seconds at most.
#pragma once
#include "app.h"

bool tellPi(const App& app, const wstring& browserData);  // true: the Pi ended the app's sign-in
