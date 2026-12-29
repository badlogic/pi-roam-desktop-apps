// Looks at windows and shortcuts for the tests and acts on windows of the tests by message, never with the mouse or keyboard.
// (Only `input`, for a build machine without a person, sends real input.) Answers in JSON.
#include <windows.h>
#include <shlobj.h>
#include <exdisp.h>
#include <propkey.h>
#include <propvarutil.h>
#include <servprov.h>
#include <shldisp.h>
#include <uiautomation.h>
#include <wrl/client.h>
#include <cstdio>
#include <string>
#include <vector>
using Microsoft::WRL::ComPtr;
using std::wstring;

static std::string js(const wstring& s) {
  std::string out = "\"";
  const int n = WideCharToMultiByte(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), nullptr, 0, nullptr, nullptr);
  std::string b(n, '\0');
  WideCharToMultiByte(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), b.data(), n, nullptr, nullptr);
  for (char c : b) {
    if (c == '"' || c == '\\') (out += '\\') += c;
    else if (static_cast<unsigned char>(c) < 0x20) { char h[8]; sprintf_s(h, "\\u%04x", c); out += h; }
    else out += c;
  }
  return out + "\"";
}
static wstring quote(const wstring& a) {
  wstring o = L"\"";
  size_t n = 0;
  for (wchar_t c : a) { if (c == L'\\') { n++; continue; } o.append(c == L'"' ? n * 2 + 1 : n, L'\\'); n = 0; o += c; }
  o.append(n * 2, L'\\');
  return o + L"\"";
}
static HWND handle(const wchar_t* text) { return reinterpret_cast<HWND>(static_cast<UINT_PTR>(_wcstoui64(text, nullptr, 10))); }
static wstring textOf(HWND h) { wstring t(4096, L'\0'); DWORD_PTR n = 0; SendMessageTimeoutW(h, WM_GETTEXT, t.size(), reinterpret_cast<LPARAM>(t.data()), SMTO_ABORTIFHUNG, 500, &n); t.resize(n); return t; }
static wstring classOf(HWND h) { wchar_t c[256] = L""; GetClassNameW(h, c, 256); return c; }
static wstring property(IPropertyStore* store, REFPROPERTYKEY key) {
  PROPVARIANT v; wchar_t t[2048] = L"";
  if (SUCCEEDED(store->GetValue(key, &v))) { if (v.vt != VT_EMPTY) PropVariantToString(v, t, 2048); PropVariantClear(&v); }
  return t;
}

// Every visible top window whose class or process fits.
static DWORD g_pid; static wstring g_class; static bool g_first = true;
static BOOL CALLBACK top(HWND h, LPARAM) {
  DWORD pid = 0;
  GetWindowThreadProcessId(h, &pid);
  const wstring cls = classOf(h);
  if (!IsWindowVisible(h) || (g_pid && pid != g_pid) || (!g_class.empty() && cls.rfind(g_class, 0) != 0)) return TRUE;
  std::string kids;
  EnumChildWindows(h, [](HWND k, LPARAM to) -> BOOL {
    const wstring c = classOf(k);
    if (c == L"Static" || c == L"Button" || c == L"PiAppsNotice") { auto& s = *reinterpret_cast<std::string*>(to); s += (s.empty() ? "" : ",") + ("{\"class\":" + js(c) + ",\"text\":" + js(textOf(k)) + ",\"visible\":" + (IsWindowVisible(k) ? "true" : "false") + ",\"hwnd\":" + std::to_string(reinterpret_cast<UINT_PTR>(k)) + "}"); }
    return TRUE;
  }, reinterpret_cast<LPARAM>(&kids));
  ComPtr<IPropertyStore> store;
  wstring id, command, name, icon;
  if (cls.rfind(L"badlogic.PiApps.", 0) == 0 && SUCCEEDED(SHGetPropertyStoreForWindow(h, IID_PPV_ARGS(&store)))) { id = property(store.Get(), PKEY_AppUserModel_ID); command = property(store.Get(), PKEY_AppUserModel_RelaunchCommand); name = property(store.Get(), PKEY_AppUserModel_RelaunchDisplayNameResource); icon = property(store.Get(), PKEY_AppUserModel_RelaunchIconResource); }
  RECT r; GetWindowRect(h, &r);
  printf("%s{\"hwnd\":%llu,\"pid\":%lu,\"class\":%s,\"title\":%s,\"rect\":[%ld,%ld,%ld,%ld],\"minimized\":%s,\"maximized\":%s,\"foreground\":%s,\"icon\":%s,\"appId\":%s,\"command\":%s,\"name\":%s,\"iconFile\":%s,\"children\":[%s]}", g_first ? "" : ",",
    static_cast<unsigned long long>(reinterpret_cast<UINT_PTR>(h)), pid, js(cls).c_str(), js(textOf(h)).c_str(), r.left, r.top, r.right - r.left, r.bottom - r.top, IsIconic(h) ? "true" : "false", IsZoomed(h) ? "true" : "false", GetForegroundWindow() == h ? "true" : "false",
    GetClassLongPtrW(h, GCLP_HICON) ? "true" : "false", js(id).c_str(), js(command).c_str(), js(name).c_str(), js(icon).c_str(), kids.c_str());
  g_first = false;
  return TRUE;
}

static HRESULT throughExplorer(const wchar_t* path) {  // as a double click on the Desktop: the running Explorer opens it
  ComPtr<IShellWindows> windows; ComPtr<IDispatch> d, bg, app; ComPtr<IServiceProvider> sp; ComPtr<IShellBrowser> br; ComPtr<IShellView> view; ComPtr<IShellFolderViewDual> fv; ComPtr<IShellDispatch2> sh;
  VARIANT where, empty; VariantInit(&where); VariantInit(&empty); where.vt = VT_I4; where.lVal = CSIDL_DESKTOP; long hw = 0;
  HRESULT hr = CoCreateInstance(CLSID_ShellWindows, nullptr, CLSCTX_ALL, IID_PPV_ARGS(&windows));
  if (SUCCEEDED(hr)) hr = windows->FindWindowSW(&where, &empty, SWC_DESKTOP, &hw, SWFO_NEEDDISPATCH, &d) == S_OK ? S_OK : E_FAIL;
  if (SUCCEEDED(hr)) hr = d.As(&sp);
  if (SUCCEEDED(hr)) hr = sp->QueryService(SID_STopLevelBrowser, IID_PPV_ARGS(&br));
  if (SUCCEEDED(hr)) hr = br->QueryActiveShellView(&view);
  if (SUCCEEDED(hr)) hr = view->GetItemObject(SVGIO_BACKGROUND, IID_PPV_ARGS(&bg));
  if (SUCCEEDED(hr)) hr = bg.As(&fv);
  if (SUCCEEDED(hr)) hr = fv->get_Application(&app);
  if (SUCCEEDED(hr)) hr = app.As(&sh);
  BSTR f = SysAllocString(path);
  if (SUCCEEDED(hr)) hr = sh->ShellExecute(f, empty, empty, empty, empty);
  SysFreeString(f);
  return hr;
}

int wmain(int argc, wchar_t** argv) {
  SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
  if (FAILED(CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED)) || argc < 2) return 2;
  const wstring cmd = argv[1];
  if (cmd == L"launch") {  // <show> <exe> args...: SW_SHOWNOACTIVATE is 4
    wstring line;
    for (int i = 3; i < argc; i++) line += (i > 3 ? L" " : L"") + quote(argv[i]);
    STARTUPINFOW si = {sizeof si}; si.dwFlags = STARTF_USESHOWWINDOW; si.wShowWindow = static_cast<WORD>(_wtoi(argv[2]));
    PROCESS_INFORMATION pi;
    if (!CreateProcessW(argv[3], line.data(), nullptr, nullptr, FALSE, 0, nullptr, nullptr, &si, &pi)) { printf("{\"error\":%lu}", GetLastError()); return 1; }
    printf("{\"pid\":%lu}", pi.dwProcessId);
  } else if (cmd == L"windows") {  // <pid or 0> [class prefix]
    g_pid = wcstoul(argv[2], nullptr, 10); if (argc > 3) g_class = argv[3];
    printf("["); EnumWindows(top, 0); printf("]");
  } else if (cmd == L"post") {  // <hwnd> <message> <wparam>
    printf("%d", PostMessageW(handle(argv[2]), wcstoul(argv[3], nullptr, 0), wcstoul(argv[4], nullptr, 0), 0));
  } else if (cmd == L"show") {
    printf("%d", ShowWindowAsync(handle(argv[2]), _wtoi(argv[3])));
  } else if (cmd == L"move") {  // <hwnd> x y w h
    printf("%d", SetWindowPos(handle(argv[2]), nullptr, _wtoi(argv[3]), _wtoi(argv[4]), _wtoi(argv[5]), _wtoi(argv[6]), SWP_NOZORDER | SWP_NOACTIVATE));
  } else if (cmd == L"press") {  // <hwnd of a button>
    printf("%d", PostMessageW(handle(argv[2]), BM_CLICK, 0, 0));
  } else if (cmd == L"pick") {  // <hwnd of an Open dialog> <path>: types the name into its field by message and presses Open
    HWND box = handle(argv[2]), field = GetDlgItem(box, 0x47C);
    for (const wchar_t* c : {L"ComboBox", L"Edit"}) if (HWND inner = field ? FindWindowExW(field, nullptr, c, nullptr) : nullptr) field = inner;
    printf("%d", field && SendMessageW(field, WM_SETTEXT, 0, reinterpret_cast<LPARAM>(argv[3])) && PostMessageW(box, WM_COMMAND, IDOK, 0));
  } else if (cmd == L"saveas") {  // <hwnd of a Save dialog> <path>: writes the name into its field and presses Save, through UI Automation
    ComPtr<IUIAutomation> a; ComPtr<IUIAutomationElement> box, field, save; ComPtr<IUIAutomationCondition> isEdit, isField, both, isSave, isButton, bothSave; ComPtr<IUIAutomationValuePattern> value; ComPtr<IUIAutomationInvokePattern> press;
    if (FAILED(CoCreateInstance(CLSID_CUIAutomation, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&a))) || FAILED(a->ElementFromHandle(handle(argv[2]), &box))) return 1;
    VARIANT v; VariantInit(&v); v.vt = VT_BSTR; v.bstrVal = SysAllocString(L"1001"); a->CreatePropertyCondition(UIA_AutomationIdPropertyId, v, &isField); v.bstrVal = SysAllocString(L"1"); a->CreatePropertyCondition(UIA_AutomationIdPropertyId, v, &isSave);
    v.vt = VT_I4; v.lVal = UIA_EditControlTypeId; a->CreatePropertyCondition(UIA_ControlTypePropertyId, v, &isEdit); v.lVal = UIA_ButtonControlTypeId; a->CreatePropertyCondition(UIA_ControlTypePropertyId, v, &isButton);
    a->CreateAndCondition(isField.Get(), isEdit.Get(), &both); a->CreateAndCondition(isSave.Get(), isButton.Get(), &bothSave);
    for (int i = 0; i < 40; i++) {  // it fills in the moments after it appears
      field.Reset(); save.Reset();
      box->FindFirst(TreeScope_Descendants, both.Get(), &field); box->FindFirst(TreeScope_Descendants, bothSave.Get(), &save);
      if (field && save) break;
      Sleep(250);
    }
    BSTR was = nullptr;
    if (!field || !save || FAILED(field->GetCurrentPatternAs(UIA_ValuePatternId, IID_PPV_ARGS(&value))) || FAILED(save->GetCurrentPatternAs(UIA_InvokePatternId, IID_PPV_ARGS(&press)))) { printf("{\"error\":\"no field or button: %d %d\"}", field != nullptr, save != nullptr); return 1; }
    value->get_CurrentValue(&was);
    printf("{\"suggested\":%s}", js(was ? was : L"").c_str()); fflush(stdout);
    if (argc > 3) {
      if (_wgetenv(L"PI_TEST_REAL_INPUT")) {  // Windows 11 forgets a name that no key wrote
        SetForegroundWindow(handle(argv[2])); field->SetFocus(); Sleep(300);
        std::vector<INPUT> keys;
        auto key = [&](WORD vk, WORD character, DWORD flags) { INPUT k = {INPUT_KEYBOARD}; k.ki.wVk = vk; k.ki.wScan = character; k.ki.dwFlags = flags; keys.push_back(k); };
        key(VK_CONTROL, 0, 0); key('A', 0, 0); key('A', 0, KEYEVENTF_KEYUP); key(VK_CONTROL, 0, KEYEVENTF_KEYUP);
        for (const wchar_t* c = argv[3]; *c; c++) { key(0, *c, KEYEVENTF_UNICODE); key(0, *c, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP); }
        SendInput(static_cast<UINT>(keys.size()), keys.data(), sizeof(INPUT)); Sleep(500); keys.clear();
        key(VK_RETURN, 0, 0); key(VK_RETURN, 0, KEYEVENTF_KEYUP); SendInput(2, keys.data(), sizeof(INPUT));
        return 0;
      }
      const HRESULT set = value->SetValue(SysAllocString(argv[3]));
      BSTR now = nullptr; value->get_CurrentValue(&now);
      const HRESULT pressed = press->Invoke();
      fprintf(stderr, "saveas: set %lx, now %s, pressed %lx\n", set, js(now ? now : L"").c_str(), pressed);
    }
  } else if (cmd == L"lnk") {
    ComPtr<IShellLinkW> l; ComPtr<IPersistFile> f; ComPtr<IPropertyStore> s; wchar_t p[1024] = L"", a[4096] = L"", ic[1024] = L""; int ix = 0;
    if (FAILED(CoCreateInstance(CLSID_ShellLink, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&l)))) return 1;
    l.As(&f);
    const HRESULT hr = f->Load(argv[2], STGM_READ);
    l->GetPath(p, 1024, nullptr, SLGP_RAWPATH); l->GetArguments(a, 4096); l->GetIconLocation(ic, 1024, &ix); l.As(&s);
    printf("{\"hr\":%ld,\"target\":%s,\"arguments\":%s,\"icon\":%s,\"appId\":%s}", hr, js(p).c_str(), js(a).c_str(), js(ic).c_str(), js(property(s.Get(), PKEY_AppUserModel_ID)).c_str());
  } else if (cmd == L"shell") {
    printf("{\"hr\":%ld}", throughExplorer(argv[2]));
  } else if (cmd == L"folders") {
    std::string out;
    for (auto [name, id] : {std::pair{"desktop", FOLDERID_Desktop}, {"programs", FOLDERID_Programs}, {"local", FOLDERID_LocalAppData}, {"downloads", FOLDERID_Downloads}, {"roaming", FOLDERID_RoamingAppData}}) { PWSTR p = nullptr; SHGetKnownFolderPath(id, 0, nullptr, &p); out += (out.empty() ? "{\"" : ",\"") + std::string(name) + "\":" + js(p ? p : L""); CoTaskMemFree(p); }
    printf("%s}", out.c_str());
  } else if (cmd == L"hold") {  // <path>: keeps a file or folder open until standard input ends
    HANDLE h = CreateFileW(argv[2], GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS, nullptr);
    printf("%d\n", h != INVALID_HANDLE_VALUE); fflush(stdout); getchar();
  } else if (cmd == L"suspend") {  // <pid>: a program that hangs
    HANDLE p = OpenProcess(PROCESS_SUSPEND_RESUME, FALSE, wcstoul(argv[2], nullptr, 10));
    auto suspend = reinterpret_cast<LONG(NTAPI*)(HANDLE)>(reinterpret_cast<void*>(GetProcAddress(GetModuleHandleW(L"ntdll"), "NtSuspendProcess")));
    printf("%ld", p && suspend ? suspend(p) : -1);
  } else if (cmd == L"find" || cmd == L"invoke") {  // <hwnd or 0 for the taskbar> <text>: UI Automation elements whose name holds it; invoke presses the first
    ComPtr<IUIAutomation> a; ComPtr<IUIAutomationElement> e; ComPtr<IUIAutomationCondition> all; ComPtr<IUIAutomationElementArray> found;
    if (FAILED(CoCreateInstance(CLSID_CUIAutomation, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&a)))) return 1;
    a->CreateTrueCondition(&all);
    HWND h = handle(argv[2]);
    if (SUCCEEDED(a->ElementFromHandle(h ? h : FindWindowW(L"Shell_TrayWnd", nullptr), &e))) e->FindAll(TreeScope_Descendants, all.Get(), &found);
    int n = 0; bool first = true; if (found) found->get_Length(&n);
    printf("[");
    for (int i = 0; i < n; i++) {
      ComPtr<IUIAutomationElement> x; BSTR nm = nullptr, id = nullptr; CONTROLTYPEID t = 0; BOOL off = FALSE;
      found->GetElement(i, &x); x->get_CurrentName(&nm); x->get_CurrentAutomationId(&id); x->get_CurrentControlType(&t); x->get_CurrentIsOffscreen(&off);
      const wstring name = nm ? nm : L"", auto_ = id ? id : L"";
      if (name.find(argv[3]) == wstring::npos && auto_.find(argv[3]) == wstring::npos) continue;
      if (cmd == L"invoke" && t != UIA_ButtonControlTypeId) continue;
      RECT r = {}; x->get_CurrentBoundingRectangle(&r);
      printf("%s{\"name\":%s,\"id\":%s,\"type\":%d,\"offscreen\":%s,\"rect\":[%ld,%ld,%ld,%ld]", first ? "" : ",", js(name).c_str(), js(auto_).c_str(), t, off ? "true" : "false", r.left, r.top, r.right - r.left, r.bottom - r.top); first = false;
      if (cmd == L"invoke") { ComPtr<IUIAutomationInvokePattern> press; HRESULT hr = x->GetCurrentPatternAs(UIA_InvokePatternId, IID_PPV_ARGS(&press)); if (SUCCEEDED(hr) && press) hr = press->Invoke(); printf(",\"hr\":%ld}]", hr); return 0; }
      printf("}");
    }
    printf("]");
  } else if (cmd == L"input") {  // click|double <x> <y>, or keys <virtual key>...: real input, for a build machine only
    if (!_wgetenv(L"PI_TEST_REAL_INPUT")) { printf("refused"); return 1; }
    std::vector<INPUT> all;
    if (argv[2][0] == L'm') {  // move with the button held: x1 y1 x2 y2
      auto press = [](DWORD f) { INPUT m = {INPUT_MOUSE}; m.mi.dwFlags = f; SendInput(1, &m, sizeof m); };
      const int x = _wtoi(argv[3]), y = _wtoi(argv[4]), dx = _wtoi(argv[5]) - x, dy = _wtoi(argv[6]) - y;
      SetCursorPos(x, y); Sleep(200); press(MOUSEEVENTF_LEFTDOWN); Sleep(300);
      for (int i = 1; i <= 20; i++) { SetCursorPos(x + dx * i / 20, y + dy * i / 20); press(MOUSEEVENTF_MOVE); Sleep(40); }
      Sleep(400); press(MOUSEEVENTF_LEFTUP); printf("1"); return 0;
    }
    if (argv[2][0] == L'k') {
      for (int i = 3; i < argc; i++) { INPUT k = {INPUT_KEYBOARD}; k.ki.wVk = static_cast<WORD>(wcstoul(argv[i], nullptr, 0)); all.push_back(k); }
      for (int i = argc - 1; i >= 3; i--) { INPUT k = {INPUT_KEYBOARD}; k.ki.wVk = static_cast<WORD>(wcstoul(argv[i], nullptr, 0)); k.ki.dwFlags = KEYEVENTF_KEYUP; all.push_back(k); }
    } else {
      SetCursorPos(_wtoi(argv[3]), _wtoi(argv[4]));
      Sleep(100);
      for (int i = 0; i < (argv[2][0] == L'd' ? 2 : 1); i++) for (DWORD f : {static_cast<DWORD>(MOUSEEVENTF_LEFTDOWN), static_cast<DWORD>(MOUSEEVENTF_LEFTUP)}) { INPUT m = {INPUT_MOUSE}; m.mi.dwFlags = f; all.push_back(m); }
    }
    printf("%u", SendInput(static_cast<UINT>(all.size()), all.data(), sizeof(INPUT)));
  } else if (cmd == L"dragsource") {  // <x> <y> <path>...: a small window that is a file to be dragged, as in Explorer; ends after the drop
    static ComPtr<IDataObject> data;
    std::vector<PIDLIST_ABSOLUTE> items;
    if (FAILED(OleInitialize(nullptr))) return 1;
    for (int i = 4; i < argc; i++) items.push_back(ILCreateFromPathW(argv[i]));
    ComPtr<IShellItemArray> array;
    SHCreateShellItemArrayFromIDLists(static_cast<UINT>(items.size()), const_cast<LPCITEMIDLIST*>(reinterpret_cast<LPITEMIDLIST*>(items.data())), &array);
    if (!array || FAILED(array->BindToHandler(nullptr, BHID_DataObject, IID_PPV_ARGS(&data)))) return 1;
    WNDCLASSW wc = {}; wc.lpszClassName = L"PiTestDrag"; wc.hbrBackground = GetSysColorBrush(COLOR_HIGHLIGHT);
    wc.lpfnWndProc = [](HWND h, UINT m, WPARAM w, LPARAM l) -> LRESULT {
      if (m != WM_LBUTTONDOWN) return DefWindowProcW(h, m, w, l);
      DWORD effect = 0;
      const HRESULT hr = SHDoDragDrop(h, data.Get(), nullptr, DROPEFFECT_COPY | DROPEFFECT_LINK, &effect);
      printf("{\"hr\":%ld,\"effect\":%lu}\n", hr, effect); fflush(stdout); PostQuitMessage(0);
      return 0;
    };
    RegisterClassW(&wc);
    HWND h = CreateWindowExW(WS_EX_TOPMOST | WS_EX_TOOLWINDOW, wc.lpszClassName, L"", WS_POPUP, _wtoi(argv[2]), _wtoi(argv[3]), 60, 60, nullptr, nullptr, nullptr, nullptr);
    ShowWindow(h, SW_SHOWNOACTIVATE); printf("ready\n"); fflush(stdout);
    MSG msg; while (GetMessageW(&msg, nullptr, 0, 0) > 0) DispatchMessageW(&msg);
  } else if (cmd == L"desktop") {  // the window that holds the Desktop's icons
    HWND view = FindWindowExW(FindWindowW(L"Progman", nullptr), nullptr, L"SHELLDLL_DefView", nullptr);
    for (HWND w = FindWindowExW(nullptr, nullptr, L"WorkerW", nullptr); !view && w; w = FindWindowExW(nullptr, w, L"WorkerW", nullptr)) view = FindWindowExW(w, nullptr, L"SHELLDLL_DefView", nullptr);
    printf("%llu", static_cast<unsigned long long>(reinterpret_cast<UINT_PTR>(view)));
  } else if (cmd == L"clickat") {  // <hwnd> <screen x> <screen y>: by message
    HWND h = handle(argv[2]); POINT p = {_wtoi(argv[3]), _wtoi(argv[4])}; ScreenToClient(h, &p); const LPARAM at = MAKELPARAM(p.x, p.y);
    printf("%d", PostMessageW(h, WM_MOUSEMOVE, 0, at) && PostMessageW(h, WM_LBUTTONDOWN, MK_LBUTTON, at) && PostMessageW(h, WM_LBUTTONUP, 0, at));
  } else if (cmd == L"key") {  // <hwnd> <virtual key>: to the browser's window by message
    HWND target = nullptr;
    EnumChildWindows(handle(argv[2]), [](HWND k, LPARAM to) -> BOOL { if (classOf(k) == L"Chrome_WidgetWin_1") *reinterpret_cast<HWND*>(to) = k; return TRUE; }, reinterpret_cast<LPARAM>(&target));
    const WPARAM k = wcstoul(argv[3], nullptr, 0); const LPARAM scan = static_cast<LPARAM>(MapVirtualKeyW(static_cast<UINT>(k), MAPVK_VK_TO_VSC)) << 16 | 1;
    printf("%d", target && PostMessageW(target, WM_KEYDOWN, k, scan) && PostMessageW(target, WM_KEYUP, k, scan | 0xC0000000));
  }
  return 0;
}
