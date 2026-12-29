// pi-app.exe: installs a page of a Pi as an app of this PC, opens it in a window of its own, and removes it.
// The commands are in docs/design.md, "Windows".
#include <windows.h>
#include <ole2.h>
#include <shellapi.h>
#include "install.h"
#include "json.h"
#include "remove.h"
#include "window.h"

namespace {

int say(const wstring& text, UINT icon) {
  MessageBoxW(nullptr, text.c_str(), L"Pi app", MB_OK | icon | MB_SETFOREGROUND);
  return icon == MB_ICONERROR ? 1 : 0;
}

int answer(const string& line, int code) {
  DWORD put = 0;
  WriteFile(GetStdHandle(STD_OUTPUT_HANDLE), line.data(), static_cast<DWORD>(line.size()), &put, nullptr);
  return code;
}

template <class F>
int answering(F run) {
  try {
    string paths;
    for (const wstring& path : run()) paths += (paths.empty() ? "" : ",") + jsonString(path);
    return answer("{\"ok\":true,\"shortcuts\":[" + paths + "]}\n", 0);
  } catch (const Failure& failure) {
    return answer("{\"ok\":false,\"error\":" + jsonString(failure.text) + "}\n", 1);
  }
}

int installFrom(const wstring& folder, bool open) {
  return answering([&] {
    const Self self = readSelf();
    auto shortcuts = install(readPackage(folder), self.program, open ? Open::Yes : Open::IfWasOpen);
    removeFile(folder + L"\\app.json");  // it holds the start address
    return shortcuts;
  });
}

int openedAlone() {
  Self self = readSelf();
  if (!self.carried)
    return say(L"This program shows pages of a Pi as apps. It has no app in it.\n\nInstall one from the Pi: \"Install as app\". If you downloaded this as an app, the download is not complete. Download it again.", MB_ICONINFORMATION);
  install(std::move(*self.carried), self.program, Open::Yes);
  return 0;
}

}  // namespace

int WINAPI wWinMain(HINSTANCE, HINSTANCE, PWSTR, int show) {
  // Downloads lie among other files: no DLL from there. And no folder is kept in use by being the current one.
  SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_SYSTEM32);
  wchar_t system[MAX_PATH];
  std::vector<wstring> args;
  int count = 0;
  LPWSTR* list = CommandLineToArgvW(GetCommandLineW(), &count);
  for (int i = 1; i < count; i++) args.push_back(list[i]);
  LocalFree(list);
  const wstring command = args.empty() ? L"" : args[0];
  wstring folder;
  if (command == L"--install" && args.size() > 1) {  // before the current folder changes
    folder.resize(32768);
    folder.resize(GetFullPathNameW(args[1].c_str(), static_cast<DWORD>(folder.size()), folder.data(), nullptr));
  }
  if (GetSystemDirectoryW(system, ARRAYSIZE(system))) SetCurrentDirectoryW(system);
  if (FAILED(OleInitialize(nullptr))) return 1;

  if (command == L"--install" && (args.size() == 2 || (args.size() == 3 && args[2] == L"--open"))) return installFrom(folder, args.size() == 3);
  if (command == L"--uninstall" && args.size() == 2) return answering([&] { return uninstall(args[1], true).shortcuts; });
  if (command == L"--uninstall" && args.size() == 3 && args[2] == L"--known") return answering([&] { return uninstall(args[1], false).shortcuts; });
  if (command == L"--install" || command == L"--uninstall") return answering([]() -> std::vector<wstring> { throw Failure{L"Use --install <folder> [--open] or --uninstall <id> [--known]."}; });
  try {
    if (command == L"--app" && args.size() == 2) return runApp(args[1], show);
    if (command == L"--remove" && args.size() == 2) return removeCommand(args[1]);
    if (command == L"--tidy" && args.size() == 3) {
      tidyAsCopy(wcstoul(args[1].c_str(), nullptr, 10), reinterpret_cast<HANDLE>(static_cast<UINT_PTR>(_wcstoui64(args[2].c_str(), nullptr, 10))));
      return 0;
    }
    if (args.empty()) return openedAlone();
    return say(L"This program shows pages of a Pi as apps. It does not know what it was asked to do.", MB_ICONERROR);
  } catch (const Failure& failure) {
    return say(failure.text, MB_ICONERROR);
  }
}
