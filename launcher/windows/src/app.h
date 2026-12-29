// app.json: what an app is, and the rules a file must keep (docs/design.md, "app.json").
#pragma once
#include "base.h"

struct App {
  wstring id, name, url;
  wstring start;  // a secret: never in a message, a log, a command line or a shortcut

  bool operator==(const App&) const = default;
};

App readApp(std::string_view json);  // throws a Failure in words when a rule is broken
string writeApp(const App& app);

bool validId(const wstring& id);
bool validIcon(std::string_view ico);

// Addresses, as Windows' own parser normalises them.
wstring originOf(const wstring& url);  // "https://host:443"; empty unless http(s) with a host and no user name
wstring serverOf(const wstring& url);  // the address up to its path, as written
wstring hostOf(const wstring& url);
wstring pathOf(const wstring& url);    // decoded, so that %C3%BC and u-umlaut are the same path
wstring withoutFragment(const wstring& url);

// The name as a file name without its ending: characters a file can't have become "-".
wstring fileNameOf(const wstring& name, size_t limit);
