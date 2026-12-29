// Where things are under %LOCALAPPDATA%\Pi Apps, what install.json says, and the lock of a running app.
#pragma once
#include "app.h"

wstring rootFolder();
wstring appsFolder();
wstring launchersFolder();
wstring appFolder(const wstring& id);
wstring launcherPath(const wstring& hash);  // its first 16 digits

constexpr size_t kAppLimit = 64 * 1024, kIconLimit = 8 * 1024 * 1024;

App readInstalled(const wstring& id);  // throws a Failure when it is not installed or damaged

struct Record {
  wstring launcher;  // 16 hex digits
  wstring used;      // SHA-256 of a start that worked
};
std::optional<Record> readRecord(const wstring& id);
void writeRecord(const wstring& folder, const Record& record);

// The start worked: only its hash stays. Nothing happens when the file holds another one by now.
void dropStart(const wstring& id, const wstring& start);

constexpr UINT kCloseNow = WM_APP + 3;  // sent to an app's window: an install or a removal waits, close without a question

// One process at a time opens, replaces or removes an app. The window's class is named after the app as well.
wstring windowClass(const wstring& id);
class Instance {
 public:
  explicit Instance(const wstring& id);
  ~Instance();
  bool take(DWORD ms);  // true: this process has the app now
  void release();

 private:
  HANDLE mutex_;
  bool mine_ = false;
};
