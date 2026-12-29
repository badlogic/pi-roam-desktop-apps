// Removing an app with the person looking on: from Windows' list of installed apps, or the window's menu.
#pragma once
#include "base.h"

bool askRemoval(HWND parent, const wstring& name);
int removeAsked(const wstring& id, const wstring& name);  // after a yes; says what the person must know
int removeCommand(const wstring& id);                     // --remove
