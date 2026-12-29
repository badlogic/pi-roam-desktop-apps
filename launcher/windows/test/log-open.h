// Forced into every file of the test build pi-app-log.exe: what would open in the person's browser is written down instead.
#pragma once
#include <windows.h>
#include <shellapi.h>
#include <cstdio>
#include <cstdlib>
static inline HINSTANCE logOpen(HWND, LPCWSTR, LPCWSTR address, LPCWSTR, LPCWSTR, INT) {
  const wchar_t* path = _wgetenv(L"PI_TEST_OPEN_LOG");
  if (FILE* file = path ? _wfopen(path, L"a, ccs=UTF-8") : nullptr) {
    fwprintf(file, L"%s\n", address);
    fclose(file);
  }
  return reinterpret_cast<HINSTANCE>(33);
}
#define ShellExecuteW logOpen

// WebView2 takes no arguments from the environment where the person is an administrator throughout, as on a build machine. There
// the tests drive this build, which hands PI_TEST_BROWSER_ARGUMENTS over itself.
#include <wrl.h>
#include "WebView2.h"
#include "WebView2EnvironmentOptions.h"
static inline HRESULT withArguments(PCWSTR browser, PCWSTR data, ICoreWebView2EnvironmentOptions*, ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler* done) {
  const wchar_t* arguments = _wgetenv(L"PI_TEST_BROWSER_ARGUMENTS");
  const auto options = Microsoft::WRL::Make<CoreWebView2EnvironmentOptions>();
  if (arguments) options->put_AdditionalBrowserArguments(arguments);
  return CreateCoreWebView2EnvironmentWithOptions(browser, data, arguments ? options.Get() : nullptr, done);
}
#define CreateCoreWebView2EnvironmentWithOptions withArguments

// Nor does it take WEBVIEW2_BROWSER_EXECUTABLE_FOLDER there, the way to have no runtime.
static inline HRESULT versionOf(PCWSTR browser, LPWSTR* version) {
  if (_wgetenv(L"PI_TEST_NO_RUNTIME")) return HRESULT_FROM_WIN32(ERROR_FILE_NOT_FOUND);
  return GetAvailableCoreWebView2BrowserVersionString(browser, version);
}
#define GetAvailableCoreWebView2BrowserVersionString versionOf
