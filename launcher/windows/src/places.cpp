#include "places.h"
#include <shlobj.h>
#include "json.h"
#include "shortcuts.h"

wstring rootFolder() {
  PWSTR path = nullptr;
  const HRESULT hr = SHGetKnownFolderPath(FOLDERID_LocalAppData, KF_FLAG_CREATE, nullptr, &path);
  const wstring out = SUCCEEDED(hr) ? path : L"";
  CoTaskMemFree(path);
  if (out.empty()) throw Failure{L"Windows did not say where this person's app data is (" + hex(hr) + L")."};
  return out + L"\\Pi Apps";
}

wstring appsFolder() { return rootFolder() + L"\\apps"; }
wstring launchersFolder() { return rootFolder() + L"\\launcher"; }
wstring appFolder(const wstring& id) { return appsFolder() + L"\\" + id; }
wstring launcherPath(const wstring& hash) { return launchersFolder() + L"\\" + hash + L"\\pi-app.exe"; }

App readInstalled(const wstring& id) {
  if (!validId(id)) throw Failure{L"That is no app's id."};
  const wstring path = appFolder(id) + L"\\app.json";
  const auto bytes = readFile(path, kAppLimit);
  if (!bytes) throw Failure{exists(path) ? L"The app's description could not be read" + reason(GetLastError()) + L"." : L"This app is not installed on this computer. Install it again from the Pi."};
  App app = readApp(*bytes);
  if (app.id != id) throw Failure{L"The app's description belongs to another app."};
  return app;
}

std::optional<Record> readRecord(const wstring& id) {
  const auto bytes = readFile(appFolder(id) + L"\\install.json", kAppLimit);
  const auto object = bytes ? readObject(*bytes) : std::nullopt;
  if (!object || numberOf(*object, L"v") != 1) return std::nullopt;
  Record record{textOf(*object, L"launcher"), textOf(*object, L"used")};
  if (record.launcher.size() != 16 || record.launcher.find_first_not_of(L"0123456789abcdef") != wstring::npos) return std::nullopt;
  return record;
}

void writeRecord(const wstring& folder, const Record& record) {
  string out = "{\"v\":1,\"launcher\":" + jsonString(record.launcher);
  if (!record.used.empty()) out += ",\"used\":" + jsonString(record.used);
  writeFile(folder + L"\\install.json", out + "}\n");
}

void dropStart(const wstring& id, const wstring& start) {
  App app = readInstalled(id);
  if (app.start != start) return;
  // The hash first: cut off between the two, the start is merely opened once more.
  if (auto record = readRecord(id)) {
    record->used = sha256(toUtf8(start));
    writeRecord(appFolder(id), *record);
  }
  app.start.clear();
  writeFile(appFolder(id) + L"\\app.json", writeApp(app));
}

wstring windowClass(const wstring& id) { return appModelId(id); }

Instance::Instance(const wstring& id) : mutex_(CreateMutexW(nullptr, FALSE, (L"Local\\" + appModelId(id)).c_str())) {}
Instance::~Instance() {
  release();
  if (mutex_) CloseHandle(mutex_);
}
bool Instance::take(DWORD ms) {
  if (!mine_) {
    const DWORD got = WaitForSingleObject(mutex_, ms);
    mine_ = got == WAIT_OBJECT_0 || got == WAIT_ABANDONED;
  }
  return mine_;
}
void Instance::release() {
  if (mine_) ReleaseMutex(mutex_);
  mine_ = false;
}
