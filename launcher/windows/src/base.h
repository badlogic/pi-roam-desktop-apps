// Strings, files and hashes: what the other parts share. Nothing here knows of apps.
#pragma once
#include <windows.h>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

using std::string;
using std::wstring;

// Thrown with a sentence for the person. It never holds a start address.
struct Failure {
  wstring text;
};

std::optional<wstring> fromUtf8(std::string_view bytes);  // nothing when it is not UTF-8
string toUtf8(const wstring& text);
wstring reason(DWORD error);   // " (Windows error 5: Access is denied.)"
wstring hex(HRESULT hr);
wstring sha256(std::string_view bytes);  // 64 lower-case hex digits

wstring exePath();
bool exists(const wstring& path);
bool isFolder(const wstring& path);
void makeFolder(const wstring& path);  // its parent must be there
std::optional<string> readFile(const wstring& path, size_t limit);
void writeFile(const wstring& path, std::string_view bytes);  // whole or not at all: written beside, then moved
bool removeFile(const wstring& path);                         // true: it is gone
bool removeTree(const wstring& path);                         // true: it is gone; links are removed, not followed
void removeEmptyFolder(const wstring& path);                  // only when nothing is in it, and no link to another place
std::vector<wstring> list(const wstring& folder, bool folders);  // names in it

inline bool isHeld(DWORD error) { return error == ERROR_SHARING_VIOLATION || error == ERROR_ACCESS_DENIED || error == ERROR_LOCK_VIOLATION; }

// Runs `done` until it is true: for files a virus scanner or an ending browser holds for a moment.
template <class F>
bool retry(DWORD ms, F done) {
  const ULONGLONG end = GetTickCount64() + ms;
  while (!done()) {
    if (GetTickCount64() >= end) return false;
    Sleep(50);
  }
  return true;
}
