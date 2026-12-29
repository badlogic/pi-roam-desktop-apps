#include "install.h"
#include <exdisp.h>
#include <servprov.h>
#include <shldisp.h>
#include <shlobj.h>
#include <wrl/client.h>
#include <algorithm>
#include "entry.h"
#include "farewell.h"
#include "places.h"
#include "shortcuts.h"

using Microsoft::WRL::ComPtr;

namespace {

constexpr char kMagic[] = "PIAPP001";
constexpr size_t kTail = 4 + 4 + 8, kProgramLimit = 64 * 1024 * 1024;

size_t u32(const string& bytes, size_t at) {
  size_t v = 0;
  for (int i = 4; i--;) v = v << 8 | static_cast<unsigned char>(bytes[at + i]);
  return v;
}

// One install or removal at a time for this person, also from two sign-ins of theirs. Windows drops the file with the process.
class Lock {
 public:
  Lock() {
    makeFolder(rootFolder());
    const wstring path = rootFolder() + L"\\install.lock";
    const ULONGLONG begun = GetTickCount64();
    DWORD error = 0;
    retry(60000, [&] {
      file_ = CreateFileW(path.c_str(), GENERIC_WRITE | DELETE, 0, nullptr, OPEN_ALWAYS, FILE_FLAG_DELETE_ON_CLOSE, nullptr);
      error = file_ == INVALID_HANDLE_VALUE ? GetLastError() : 0;
      if (error == ERROR_PATH_NOT_FOUND) return makeFolder(rootFolder()), false;  // a removal that just ended took the empty folder along
      // "Access denied" is also what a file says that is just going away.
      return error != ERROR_SHARING_VIOLATION && (error != ERROR_ACCESS_DENIED || GetTickCount64() - begun > 2000);
    });
    if (error == ERROR_SHARING_VIOLATION) throw Failure{L"Another install has been running for a minute. Try again when it is done."};
    if (error) throw Failure{L"The folder " + rootFolder() + L" cannot be written to" + reason(error) + L"."};
  }
  ~Lock() { release(); }
  void release() {
    if (file_ != INVALID_HANDLE_VALUE) CloseHandle(file_);
    file_ = INVALID_HANDLE_VALUE;
  }

 private:
  HANDLE file_ = INVALID_HANDLE_VALUE;
};

HWND windowOf(const wstring& id) { return FindWindowW(windowClass(id).c_str(), nullptr); }

// Closes the app's window and keeps the app from starting until `instance` is released. True: it was open.
bool closeApp(const wstring& id, Instance& instance) {
  if (instance.take(0)) return false;
  bool wasOpen = false;
  const ULONGLONG end = GetTickCount64() + 10000;
  while (GetTickCount64() < end) {
    // Again each time round: it may still have been starting.
    if (HWND window = windowOf(id)) {
      wasOpen = true;
      PostMessageW(window, kCloseNow, 0, 0);
    }
    if (instance.take(100)) return wasOpen;
  }
  if (HWND window = windowOf(id)) {  // it hangs
    DWORD pid = 0;
    GetWindowThreadProcessId(window, &pid);
    if (HANDLE process = OpenProcess(PROCESS_TERMINATE, FALSE, pid)) {
      TerminateProcess(process, 1);
      CloseHandle(process);
    }
  }
  if (!instance.take(5000)) throw Failure{L"The app is open and did not close. Close it and try again."};
  return wasOpen;
}

std::vector<wstring> installedIds() {
  std::vector<wstring> out;
  for (const wstring& name : list(appsFolder(), true))
    if (validId(name)) out.push_back(name);
  return out;
}

// What an earlier run could not finish: folders of half-made or removed apps, files written beside their place.
void sweep() {
  for (const wstring& name : list(appsFolder(), true))
    if (name.starts_with(L".")) removeTree(appsFolder() + L"\\" + name);
    else for (const wchar_t* file : {L"app.json.new", L"icon.ico.new", L"install.json.new", L"window.json.new", L"shortcut.lnk.new"}) removeFile(appsFolder() + L"\\" + name + L"\\" + file);
}

// True: only the one that runs is left over, which cannot delete itself.
bool pruneLaunchers(DWORD wait) {
  const std::vector<wstring> ids = installedIds();
  std::vector<wstring> used = pinnedTargets(ids);
  for (const wstring& launcher : entryLaunchers()) used.push_back(launcher);
  for (const wstring& id : ids) {
    const auto record = readRecord(id);
    if (!record) return false;  // an app that does not say which it uses: keep them all
    used.push_back(launcherPath(record->launcher));
  }
  const wstring own = exePath();
  bool ownLeft = false;
  for (const wstring& name : list(launchersFolder(), true)) {
    const wstring path = launcherPath(name);
    if (std::any_of(used.begin(), used.end(), [&](const wstring& u) { return _wcsicmp(u.c_str(), path.c_str()) == 0; })) continue;
    if (_wcsicmp(own.c_str(), path.c_str()) == 0) ownLeft = true;
    else retry(wait, [&] { return removeTree(launchersFolder() + L"\\" + name); });  // one that still runs goes the next time
  }
  return ownLeft;
}

void removeEmptyFolders() {
  for (const wstring& folder : {appsFolder(), launchersFolder(), rootFolder()}) removeEmptyFolder(folder);
}

wstring placeLauncher(const string& program) {
  const wstring hash = sha256(program).substr(0, 16), path = launcherPath(hash);
  const auto there = readFile(path, kProgramLimit);
  if (!there || *there != program) {
    makeFolder(launchersFolder());
    makeFolder(launchersFolder() + L"\\" + hash);
    writeFile(path, program);
  }
  return hash;
}

// The running Explorer starts it: outside a job that ends with whoever installed, without administrator rights, on the desktop.
bool openThroughExplorer(const wstring& program, const wstring& args) {
  ComPtr<IShellWindows> windows;
  ComPtr<IDispatch> desktop, background, application;
  ComPtr<IServiceProvider> services;
  ComPtr<IShellBrowser> browser;
  ComPtr<IShellView> view;
  ComPtr<IShellFolderViewDual> folder;
  ComPtr<IShellDispatch2> shell;
  VARIANT where, empty;
  VariantInit(&where);
  VariantInit(&empty);
  where.vt = VT_I4;
  where.lVal = CSIDL_DESKTOP;
  long window = 0;
  if (!GetShellWindow() || FAILED(CoCreateInstance(CLSID_ShellWindows, nullptr, CLSCTX_ALL, IID_PPV_ARGS(&windows))) ||
      windows->FindWindowSW(&where, &empty, SWC_DESKTOP, &window, SWFO_NEEDDISPATCH, &desktop) != S_OK || FAILED(desktop.As(&services)) ||
      FAILED(services->QueryService(SID_STopLevelBrowser, IID_PPV_ARGS(&browser))) || FAILED(browser->QueryActiveShellView(&view)) ||
      FAILED(view->GetItemObject(SVGIO_BACKGROUND, IID_PPV_ARGS(&background))) || FAILED(background.As(&folder)) ||
      FAILED(folder->get_Application(&application)) || FAILED(application.As(&shell))) return false;
  BSTR file = SysAllocString(program.c_str());
  VARIANT arguments;
  arguments.vt = VT_BSTR;
  arguments.bstrVal = SysAllocString(args.c_str());
  const HRESULT hr = shell->ShellExecute(file, arguments, empty, empty, empty);
  SysFreeString(file);
  VariantClear(&arguments);
  return SUCCEEDED(hr);
}

bool start(const wstring& program, const wstring& args, DWORD flags, HANDLE* inherit = nullptr, DWORD count = 0) {
  wstring line = L"\"" + program + L"\" " + args;
  STARTUPINFOEXW info = {};
  info.StartupInfo.cb = sizeof info;
  std::vector<char> list;
  if (count) {
    SIZE_T size = 0;
    InitializeProcThreadAttributeList(nullptr, 1, 0, &size);
    list.resize(size);
    info.lpAttributeList = reinterpret_cast<LPPROC_THREAD_ATTRIBUTE_LIST>(list.data());
    if (!InitializeProcThreadAttributeList(info.lpAttributeList, 1, 0, &size) ||
        !UpdateProcThreadAttribute(info.lpAttributeList, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST, inherit, count * sizeof(HANDLE), nullptr, nullptr)) return false;
  }
  PROCESS_INFORMATION process;
  if (!CreateProcessW(program.c_str(), line.data(), nullptr, nullptr, count > 0, flags | EXTENDED_STARTUPINFO_PRESENT, nullptr, nullptr, &info.StartupInfo, &process)) return false;
  CloseHandle(process.hThread);
  CloseHandle(process.hProcess);
  return true;
}

// A program cannot delete its own file: a copy in the temporary folder waits for this one's end and does it. The copy's file is
// opened to go with its last handle, which Windows allows only before it runs.
void tidyLater() {
  wchar_t folder[MAX_PATH + 1], copy[MAX_PATH + 1];
  if (!GetTempPathW(ARRAYSIZE(folder), folder) || !GetTempFileNameW(folder, L"pia", 0, copy)) return;
  SECURITY_ATTRIBUTES pass = {sizeof pass, nullptr, TRUE};
  HANDLE file = INVALID_HANDLE_VALUE;
  if (CopyFileW(exePath().c_str(), copy, FALSE)) file = CreateFileW(copy, DELETE | SYNCHRONIZE, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, &pass, OPEN_EXISTING, FILE_FLAG_DELETE_ON_CLOSE, nullptr);
  if (file == INVALID_HANDLE_VALUE) {
    DeleteFileW(copy);
    return;
  }
  start(copy, L"--tidy " + std::to_wstring(GetCurrentProcessId()) + L" " + std::to_wstring(reinterpret_cast<UINT_PTR>(file)), 0, &file, 1);
  CloseHandle(file);
}

}  // namespace

Self splitProgram(string file) {
  Self self;
  if (file.size() >= kTail && file.compare(file.size() - 8, 8, kMagic, 8) == 0) {
    const size_t json = u32(file, file.size() - kTail), icon = u32(file, file.size() - kTail + 4), room = file.size() - kTail;
    const Failure damaged{L"This download is damaged. Download it again."};
    if (!json || !icon || json > kAppLimit || icon > kIconLimit || json + icon >= room) throw damaged;
    const size_t end = room - json - icon;
    self.carried = Package{readApp(std::string_view(file).substr(end, json)), file.substr(end + json, icon)};
    if (!validIcon(self.carried->icon)) throw damaged;
    file.resize(end);
    // A second trailer under the first would make the installed launcher install again at each start.
    if (file.size() >= 8 && file.compare(file.size() - 8, 8, kMagic, 8) == 0) throw damaged;
  }
  if (file.compare(0, 2, "MZ") != 0) throw Failure{L"This download is damaged. Download it again."};
  self.program = std::move(file);
  return self;
}

Self readSelf() {
  auto file = readFile(exePath(), kProgramLimit);
  if (!file) throw Failure{L"This program could not read its own file" + reason(GetLastError()) + L"."};
  return splitProgram(std::move(*file));
}

Package readPackage(const wstring& folder) {
  if (!isFolder(folder)) throw Failure{L"There is no folder to install from."};
  const auto json = readFile(folder + L"\\app.json", kAppLimit), icon = readFile(folder + L"\\icon.ico", kIconLimit);
  if (!json) throw Failure{L"The folder holds no app.json that can be read."};
  if (!icon) throw Failure{L"The folder holds no icon.ico that can be read."};
  Package package{readApp(*json), *icon};
  if (!validIcon(package.icon)) throw Failure{L"The app's icon is not an icon file."};
  return package;
}

std::vector<wstring> install(Package package, const string& program, Open open) {
  App& app = package.app;
  Lock lock;
  sweep();
  const wstring folder = appFolder(app.id), json = folder + L"\\app.json", icon = folder + L"\\icon.ico";
  const auto oldJson = readFile(json, kAppLimit), oldIcon = readFile(icon, kIconLimit);
  const auto oldRecord = readRecord(app.id);
  std::optional<App> old;
  if (oldJson) try { old = readApp(*oldJson); } catch (const Failure&) {}  // damaged: replaced

  Record record{sha256(program).substr(0, 16), oldRecord ? oldRecord->used : L""};
  // A download opened a second time: its start worked long ago.
  if (!app.start.empty() && sha256(toUtf8(app.start)) == record.used) app.start.clear();

  const wstring launcher = launcherPath(record.launcher);
  if (old == app && oldIcon == package.icon && oldRecord && oldRecord->launcher == record.launcher && readFile(launcher, kProgramLimit) == program && shortcutsInPlace(app, launcher) && entryInPlace(app, launcher)) {
    const auto shortcuts = ownShortcuts(app.id);
    lock.release();
    if (open == Open::Yes) openApp(app.id, launcher);
    return shortcuts;
  }

  Instance instance(app.id);
  const bool wasOpen = closeApp(app.id, instance), isNew = !isFolder(folder);
  std::vector<wstring> shortcuts;
  try {
    placeLauncher(program);
    makeFolder(appsFolder());
    if (isNew) {
      // Made beside its place and moved there whole, so that no half app is ever found.
      const wstring beside = appsFolder() + L"\\." + app.id;
      makeFolder(beside);
      writeFile(beside + L"\\app.json", writeApp(app));
      writeFile(beside + L"\\icon.ico", package.icon);
      writeRecord(beside, record);
      if (!retry(3000, [&] { return MoveFileExW(beside.c_str(), folder.c_str(), 0) != 0; }))
        throw Failure{L"The folder " + folder + L" could not be made" + reason(GetLastError()) + L"."};
    } else {
      writeFile(icon, package.icon);
      writeRecord(folder, record);
      writeFile(json, writeApp(app));
    }
    shortcuts = placeShortcuts(app, launcher, icon);
    writeEntry(app, launcher);
  } catch (const Failure&) {
    // Back to how it was, as far as the disk lets us.
    try {
      if (isNew) {
        removeTree(appsFolder() + L"\\." + app.id);
        removeShortcuts(app.id);
        removeTree(folder);
        removeEntry(app.id);
      } else {
        if (oldJson) writeFile(json, *oldJson);
        if (oldIcon) writeFile(icon, *oldIcon);
        if (oldRecord) writeRecord(folder, *oldRecord);
        if (old && oldRecord) {
          placeShortcuts(*old, launcherPath(oldRecord->launcher), icon);
          writeEntry(*old, launcherPath(oldRecord->launcher));
        }
      }
      pruneLaunchers(200);
    } catch (const Failure&) {}
    instance.release();
    if (isNew) { lock.release(); removeEmptyFolders(); }
    else if (wasOpen && oldRecord) openApp(app.id, launcherPath(oldRecord->launcher));
    throw;
  }
  pruneLaunchers(200);
  instance.release();
  lock.release();
  if (open == Open::Yes || (open == Open::IfWasOpen && wasOpen)) openApp(app.id, launcher);
  return shortcuts;
}

Removed uninstall(const wstring& id, bool tell) {
  if (!validId(id)) throw Failure{L"That is no app's id."};
  Removed removed;
  if (!isFolder(rootFolder())) {
    removed.shortcuts = removeShortcuts(id);
    removeEntry(id);
    return removed;
  }
  bool ownLeft = false;
  {
    Lock lock;
    Instance instance(id);
    closeApp(id, instance);
    const wstring folder = appFolder(id), away = appsFolder() + L"\\." + id;
    retry(15000, [&] { return removeTree(away); });
    if (isFolder(folder)) {
      removed.was = true;
      if (tell) try { removed.told = tellPi(readInstalled(id), folder + L"\\web"); } catch (const Failure&) {}
      // First out of its place, whole: until then it is an app that can be opened and removed. The browser's processes end a
      // moment after the window and hold its files until then.
      DWORD error = 0;
      if (!retry(15000, [&] { return MoveFileExW(folder.c_str(), away.c_str(), 0) || (error = GetLastError(), false); }))
        throw Failure{L"The app's folder " + folder + L" is in use and could not be removed" + reason(error) + L"."};
    }
    removed.shortcuts = removeShortcuts(id);
    if (!retry(15000, [&] { return removeTree(away); })) throw Failure{L"The app was removed, but some of its browser data in " + away + L" is in use. Remove it once more to finish."};
    // Last: cut off before this, Windows' list still has the app and can finish it.
    removeEntry(id);
    sweep();
    ownLeft = pruneLaunchers(3000);  // Windows lets go of a program a moment after it ended
  }
  removeEmptyFolders();
  if (ownLeft) tidyLater();
  return removed;
}

void tidyAsCopy(DWORD waitFor, HANDLE file) {
  if (HANDLE process = OpenProcess(SYNCHRONIZE, FALSE, waitFor)) {
    WaitForSingleObject(process, 60000);
    CloseHandle(process);
  }
  try {
    if (isFolder(rootFolder())) {
      Lock lock;
      pruneLaunchers(3000);
    }
    removeEmptyFolders();
  } catch (const Failure&) {}  // the next install or removal does it
  // The last handle must close after this program has ended, else Windows keeps the file. ping merely waits two seconds with it.
  wchar_t system[MAX_PATH];
  if (GetSystemDirectoryW(system, ARRAYSIZE(system)) && SetHandleInformation(file, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT))
    start(wstring(system) + L"\\PING.EXE", L"-n 3 127.0.0.1", CREATE_NO_WINDOW, &file, 1);
}

void openApp(const wstring& id, const wstring& launcher) {
  const wstring args = L"--app " + id;
  AllowSetForegroundWindow(ASFW_ANY);  // whoever started this may bring a window forward; pass that on
  if (openThroughExplorer(launcher, args) || start(launcher, args, CREATE_BREAKAWAY_FROM_JOB) || start(launcher, args, 0)) return;
  throw Failure{L"The app is installed but could not be opened" + reason(GetLastError()) + L"."};
}
