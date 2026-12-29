#include "window.h"
#include <propkey.h>
#include <propvarutil.h>
#include <shellapi.h>
#include <shlobj.h>
#include <wrl.h>
#include <algorithm>
#include "WebView2.h"
#include "guard.h"
#include "install.h"
#include "notice.h"
#include "placement.h"
#include "remove.h"
#include "saving.h"
#include "places.h"
#include "shortcuts.h"

using Microsoft::WRL::Callback;
using Microsoft::WRL::ComPtr;

namespace {

constexpr UINT kComeForward = WM_APP + 1;
constexpr UINT_PTR kRetry = 1;
constexpr UINT kRetryEvery = 4000;
constexpr UINT kRemove = 0x0010;  // the system menu's own entries begin at 0xF000 and leave the low four bits out

// http, https and mailto only, and never anything a program could take for an option or a file.
void openOutside(HWND window, const wstring& address) {
  if (originOf(address).empty()) {
    if (_wcsnicmp(address.c_str(), L"mailto:", 7) != 0) return;
    for (wchar_t c : address)
      if (c <= 0x20 || c >= 0x7F || c == L'"') return;
  }
  ShellExecuteW(window, L"open", address.c_str(), nullptr, nullptr, SW_SHOWNORMAL);
}

void bringForward(HWND window) {
  if (IsIconic(window)) ShowWindow(window, SW_RESTORE);
  SetForegroundWindow(window);
  if (GetForegroundWindow() == window) return;
  // Windows gives the keyboard only to whom the person just used. The window is at least put above the others.
  constexpr UINT stay = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE;
  SetWindowPos(window, HWND_TOPMOST, 0, 0, 0, 0, stay);
  SetWindowPos(window, HWND_NOTOPMOST, 0, 0, 0, 0, stay);
}

class AppWindow {
 public:
  AppWindow(App app, wstring folder) : app_(std::move(app)), folder_(std::move(folder)), origin_(originOf(app_.url)), last_(app_.start.empty() ? app_.url : app_.start) {}

  int run(int show) {
    makeWindow(show);
    startBrowser();
    MSG message;
    while (GetMessageW(&message, nullptr, 0, 0) > 0) {
      if (notice_.shown() && message.message == WM_KEYDOWN && (message.wParam == VK_F5 || (message.wParam == L'R' && GetKeyState(VK_CONTROL) < 0))) {
        again();
        continue;
      }
      if (notice_.shown() && IsDialogMessageW(window_, &message)) continue;
      TranslateMessage(&message);
      DispatchMessageW(&message);
    }
    return static_cast<int>(message.wParam);
  }
  bool removing() const { return removing_; }
  const wstring& name() const { return app_.name; }

 private:
  // ---- The window ----

  void makeWindow(int show) {
    const HINSTANCE instance = GetModuleHandleW(nullptr);
    const wstring cls = windowClass(app_.id), icon = folder_ + L"\\icon.ico";
    WNDCLASSEXW wc = {sizeof wc};
    wc.lpfnWndProc = [](HWND window, UINT message, WPARAM w, LPARAM l) -> LRESULT {
      if (message == WM_NCCREATE) SetWindowLongPtrW(window, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(reinterpret_cast<CREATESTRUCTW*>(l)->lpCreateParams));
      auto* self = reinterpret_cast<AppWindow*>(GetWindowLongPtrW(window, GWLP_USERDATA));
      return self ? self->proc(window, message, w, l) : DefWindowProcW(window, message, w, l);
    };
    wc.hInstance = instance;
    wc.hCursor = LoadCursorW(nullptr, IDC_ARROW);
    wc.hbrBackground = GetSysColorBrush(COLOR_WINDOW);
    wc.lpszClassName = cls.c_str();
    auto load = [&](int metric) {
      const int size = GetSystemMetrics(metric);
      HANDLE own = LoadImageW(nullptr, icon.c_str(), IMAGE_ICON, size, size, LR_LOADFROMFILE);
      return own ? static_cast<HICON>(own) : LoadIconW(instance, MAKEINTRESOURCEW(1));
    };
    wc.hIcon = load(SM_CXICON);
    wc.hIconSm = load(SM_CXSMICON);
    RegisterClassExW(&wc);

    const auto kept = readFile(folder_ + L"\\window.json", 4096);
    const auto placement = kept ? readPlacement(*kept) : std::nullopt;
    if (placement) savedIn_ = placement->folder;
    saving_ = std::make_unique<Saving>(savedIn_, [this](const wstring& folder) {
      savedIn_ = folder;
      keepPlacement();
    });
    const auto screens = workAreas();
    const int dpi = static_cast<int>(GetDpiForSystem());
    RECT at;
    if (placement) at = onScreen(placement->at, screens);
    else {
      const RECT s = screens.empty() ? RECT{0, 0, 1024, 768} : screens[0];
      const long w = std::min<long>(MulDiv(1100, dpi, 96), s.right - s.left), h = std::min<long>(MulDiv(750, dpi, 96), s.bottom - s.top);
      at = {s.left + (s.right - s.left - w) / 2, s.top + (s.bottom - s.top - h) / 2, 0, 0};
      at.right = at.left + w;
      at.bottom = at.top + h;
    }
    normal_ = at;
    if (!CreateWindowExW(0, cls.c_str(), app_.name.c_str(), WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN, at.left, at.top, at.right - at.left, at.bottom - at.top, nullptr, nullptr, instance, this))
      throw Failure{L"The window could not be made" + reason(GetLastError()) + L"."};
    HMENU menu = GetSystemMenu(window_, FALSE);
    AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);
    AppendMenuW(menu, MF_STRING, kRemove, L"Remove this app...");
    nameForTaskbar(true);
    if (placement && placement->maximized && (show == SW_SHOWNORMAL || show == SW_SHOWDEFAULT || show == SW_SHOW)) show = SW_SHOWMAXIMIZED;
    ShowWindow(window_, show);
    if (show != SW_SHOWMINNOACTIVE && show != SW_SHOWMINIMIZED && show != SW_MINIMIZE && show != SW_SHOWNOACTIVATE && show != SW_SHOWNA && show != SW_HIDE) bringForward(window_);
  }

  // What the taskbar shows for the button, and starts when a person pins the window.
  void nameForTaskbar(bool set) {
    ComPtr<IPropertyStore> props;
    if (FAILED(SHGetPropertyStoreForWindow(window_, IID_PPV_ARGS(&props)))) return;
    const std::pair<PROPERTYKEY, wstring> values[] = {{PKEY_AppUserModel_RelaunchCommand, L"\"" + exePath() + L"\" --app " + app_.id},
                                                      {PKEY_AppUserModel_RelaunchDisplayNameResource, app_.name},
                                                      {PKEY_AppUserModel_RelaunchIconResource, folder_ + L"\\icon.ico,0"},
                                                      {PKEY_AppUserModel_ID, appModelId(app_.id)}};
    for (const auto& [key, text] : values) {
      PROPVARIANT value;
      PropVariantInit(&value);
      if (set && FAILED(InitPropVariantFromString(text.c_str(), &value))) continue;
      props->SetValue(key, value);
      PropVariantClear(&value);
    }
  }

  void keepPlacement() {
    const bool maximized = IsZoomed(window_) || (IsIconic(window_) && wasMaximized_);
    try {
      writeFile(folder_ + L"\\window.json", writePlacement({normal_, maximized, savedIn_}));
    } catch (const Failure&) {}  // a full disk is no reason to bother someone who closes a window
  }

  LRESULT proc(HWND window, UINT message, WPARAM w, LPARAM l) {
    window_ = window;
    switch (message) {
      case WM_SIZE:
        if (w != SIZE_MINIMIZED) wasMaximized_ = w == SIZE_MAXIMIZED;
        if (controller_) controller_->put_IsVisible(w != SIZE_MINIMIZED && !notice_.shown());
        if (w != SIZE_MINIMIZED) fit();
        [[fallthrough]];
      case WM_MOVE:
        if (!IsIconic(window) && !IsZoomed(window)) GetWindowRect(window, &normal_);
        if (controller_) controller_->NotifyParentWindowPositionChanged();
        return 0;
      case WM_EXITSIZEMOVE:
        keepPlacement();
        return 0;
      case WM_SETFOCUS:
        if (notice_.shown()) notice_.focus();
        else if (controller_) controller_->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
        return 0;
      case WM_GETMINMAXINFO: {
        const int dpi = static_cast<int>(GetDpiForWindow(window));
        reinterpret_cast<MINMAXINFO*>(l)->ptMinTrackSize = {MulDiv(280, dpi, 96), MulDiv(200, dpi, 96)};
        return 0;
      }
      case WM_DPICHANGED: {
        const RECT* r = reinterpret_cast<const RECT*>(l);
        SetWindowPos(window, nullptr, r->left, r->top, r->right - r->left, r->bottom - r->top, SWP_NOZORDER | SWP_NOACTIVATE);
        return 0;
      }
      case WM_TIMER:
        if (w == kRetry) again();
        else if (w == kSavingTimer) saving_->look();
        return 0;
      case kNoticePressed:
        again();
        return 0;
      case kComeForward:
        bringForward(window);
        return 1;
      case WM_SYSCOMMAND:
        if ((w & 0xFFF0) == kRemove) {
          remove();
          return 0;
        }
        break;
      case WM_ENDSESSION:
        if (w) keepPlacement();
        return 0;
      case kSaving:
        saving_->next();
        return 0;
      case WM_CLOSE:
        if (saving_->busy() && MessageBoxW(window, L"A file is still being saved. Close and stop saving it?", app_.name.c_str(), MB_YESNO | MB_ICONWARNING | MB_DEFBUTTON2) != IDYES) return 0;
        [[fallthrough]];
      case kCloseNow:
        keepPlacement();
        DestroyWindow(window);
        return 0;
      case WM_DESTROY:
        nameForTaskbar(false);
        stopBrowser();
        PostQuitMessage(0);
        return 0;
    }
    return DefWindowProcW(window, message, w, l);
  }

  void fit() {
    RECT area;
    GetClientRect(window_, &area);
    if (controller_) controller_->put_Bounds(area);
    notice_.layout();
  }

  void remove() {
    if (!askRemoval(window_, app_.name)) return;
    removing_ = true;  // done once this window and its browser are gone
    keepPlacement();
    DestroyWindow(window_);
  }

  // ---- The browser ----

  void startBrowser() {
    shownPage_ = false;
    const HRESULT hr = CreateCoreWebView2EnvironmentWithOptions(nullptr, (folder_ + L"\\web").c_str(), nullptr,
      Callback<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler>([this](HRESULT result, ICoreWebView2Environment* environment) -> HRESULT {
        if (closed_) return S_OK;
        environment_ = environment;
        if (SUCCEEDED(result))
          result = environment->CreateCoreWebView2Controller(window_, Callback<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler>(
            [this](HRESULT made, ICoreWebView2Controller* controller) -> HRESULT {
              if (closed_) {
                if (controller) controller->Close();
              } else if (FAILED(made)) noBrowser(made);
              else haveBrowser(controller);
              return S_OK;
            }).Get());
        if (FAILED(result)) noBrowser(result);
        return S_OK;
      }).Get());
    if (FAILED(hr)) noBrowser(hr);
  }

  void stopBrowser() {
    closed_ = true;
    saving_->end();
    if (controller_) controller_->Close();
    view_.Reset();
    controller_.Reset();
    environment_.Reset();
  }

  void noBrowser(HRESULT hr) {
    showNotice(L"The web view could not start", L"Windows answered " + hex(hr) + L". Try again, or restart the computer if this stays.", false);
  }

  void haveBrowser(ICoreWebView2Controller* controller) {
    controller_ = controller;
    controller_->get_CoreWebView2(&view_);
    fit();
    listen();
    // F5 always reloads. Ctrl+R is left to the browser, which reloads only when the page did not take it (a terminal's history).
    controller_->add_AcceleratorKeyPressed(Callback<ICoreWebView2AcceleratorKeyPressedEventHandler>([this](ICoreWebView2Controller*, ICoreWebView2AcceleratorKeyPressedEventArgs* args) -> HRESULT {
      UINT key = 0;
      COREWEBVIEW2_KEY_EVENT_KIND kind;
      args->get_VirtualKey(&key);
      args->get_KeyEventKind(&kind);
      if (key != VK_F5) return S_OK;
      args->put_Handled(TRUE);
      if (kind == COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN) view_->Reload();
      return S_OK;
    }).Get(), nullptr);
    controller_->put_IsVisible(!IsIconic(window_) && !notice_.shown());
    if (GetFocus() == window_) controller_->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
    view_->Navigate(last_.c_str());
  }

  void listen() {
    // An own folder, so that the browser suggests the page's name for a file and no "name (1)": the person chooses the place.
    ComPtr<ICoreWebView2_13> withProfile;
    ComPtr<ICoreWebView2Profile> profile;
    if (SUCCEEDED(view_.As(&withProfile)) && SUCCEEDED(withProfile->get_Profile(&profile))) profile->put_DefaultDownloadFolderPath((folder_ + L"\\web").c_str());
    saving_->listen(window_, view_.Get());

    keepOn(origin_, environment_.Get(), view_.Get(),
      [this](ICoreWebView2NavigationStartingEventArgs* args, const wstring& address) {
        args->get_NavigationId(&navigation_);
        last_ = address;
      },
      [this](const wstring& address) {
        const wstring host = hostOf(address);
        // Nothing was shown yet, so no person asked for it: the server itself sends the app elsewhere, to a sign-in of a proxy say.
        if (!shownPage_) showNotice(hostOf(app_.url) + L" goes on to " + (host.empty() ? L"another address" : host), L"This app stays on its own server, so that page was not opened. Whoever runs the Pi can say why it leads there.", false);
        else openOutside(window_, address);
      });

    // The page is there: the navigation can no longer end elsewhere.
    view_->add_ContentLoading(Callback<ICoreWebView2ContentLoadingEventHandler>([this](ICoreWebView2*, ICoreWebView2ContentLoadingEventArgs* args) -> HRESULT {
      BOOL error = FALSE;
      UINT64 id = 0;
      args->get_IsErrorPage(&error);
      args->get_NavigationId(&id);
      errorPage_ = error ? id : 0;
      if (!error) shownPage_ = true;
      if (!error && id == navigation_ && !app_.start.empty() && pathOf(last_) == pathOf(app_.url)) startWorked();
      return S_OK;
    }).Get(), nullptr);

    view_->add_NavigationCompleted(Callback<ICoreWebView2NavigationCompletedEventHandler>([this](ICoreWebView2*, ICoreWebView2NavigationCompletedEventArgs* args) -> HRESULT {
      UINT64 id = 0;
      int http = 0;
      COREWEBVIEW2_WEB_ERROR_STATUS error = COREWEBVIEW2_WEB_ERROR_STATUS_UNKNOWN;
      ComPtr<ICoreWebView2NavigationCompletedEventArgs2> more;
      args->get_NavigationId(&id);
      args->get_WebErrorStatus(&error);
      if (SUCCEEDED(args->QueryInterface(IID_PPV_ARGS(&more)))) more->get_HttpStatusCode(&http);
      if (id == navigation_) completed(id == errorPage_, http, error);
      return S_OK;
    }).Get(), nullptr);

    view_->add_NewWindowRequested(Callback<ICoreWebView2NewWindowRequestedEventHandler>([this](ICoreWebView2*, ICoreWebView2NewWindowRequestedEventArgs* args) -> HRESULT {
      LPWSTR text = nullptr;
      BOOL person = FALSE;
      args->put_Handled(TRUE);
      args->get_IsUserInitiated(&person);
      if (SUCCEEDED(args->get_Uri(&text)) && person) openOutside(window_, taken(text));
      return S_OK;
    }).Get(), nullptr);

    // Other programs' addresses from a frame; those of the top page end in NavigationStarting.
    ComPtr<ICoreWebView2_18> withSchemes;
    if (SUCCEEDED(view_.As(&withSchemes)))
      withSchemes->add_LaunchingExternalUriScheme(Callback<ICoreWebView2LaunchingExternalUriSchemeEventHandler>([this](ICoreWebView2*, ICoreWebView2LaunchingExternalUriSchemeEventArgs* args) -> HRESULT {
        LPWSTR text = nullptr;
        BOOL person = FALSE;
        args->put_Cancel(TRUE);
        args->get_IsUserInitiated(&person);
        if (SUCCEEDED(args->get_Uri(&text)) && person) openOutside(window_, taken(text));
        return S_OK;
      }).Get(), nullptr);

    // The app's own pages may ask the person; a page of another origin in a frame may not.
    view_->add_PermissionRequested(Callback<ICoreWebView2PermissionRequestedEventHandler>([this](ICoreWebView2*, ICoreWebView2PermissionRequestedEventArgs* args) -> HRESULT {
      LPWSTR text = nullptr;
      COREWEBVIEW2_PERMISSION_KIND kind = COREWEBVIEW2_PERMISSION_KIND_UNKNOWN_PERMISSION;
      args->get_Uri(&text);
      args->get_PermissionKind(&kind);
      if (originOf(taken(text)) != origin_) args->put_State(COREWEBVIEW2_PERMISSION_STATE_DENY);
      // Each file has its Save dialog already; a second question whether there may be several would only stand in the way.
      else if (kind == COREWEBVIEW2_PERMISSION_KIND_MULTIPLE_AUTOMATIC_DOWNLOADS) args->put_State(COREWEBVIEW2_PERMISSION_STATE_ALLOW);
      return S_OK;
    }).Get(), nullptr);

    view_->add_WindowCloseRequested(Callback<ICoreWebView2WindowCloseRequestedEventHandler>([this](ICoreWebView2*, IUnknown*) -> HRESULT {
      PostMessageW(window_, WM_CLOSE, 0, 0);
      return S_OK;
    }).Get(), nullptr);

    view_->add_ProcessFailed(Callback<ICoreWebView2ProcessFailedEventHandler>([this](ICoreWebView2*, ICoreWebView2ProcessFailedEventArgs* args) -> HRESULT {
      COREWEBVIEW2_PROCESS_FAILED_KIND kind;
      args->get_ProcessFailedKind(&kind);
      if (kind != COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED && kind != COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED) return S_OK;
      browserGone_ = browserGone_ || kind == COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED;
      showNotice(L"This page stopped working", L"Its process ended. Nothing saved on the Pi is lost.", false);
      return S_OK;
    }).Get(), nullptr);
  }

  void startWorked() {
    try {
      dropStart(app_.id, app_.start);
    } catch (const Failure&) {
      return;  // tried again at the next page
    }
    app_.start.clear();
    // The browser wrote the address into its history.
    ComPtr<ICoreWebView2_13> withProfile;
    ComPtr<ICoreWebView2Profile> profile;
    ComPtr<ICoreWebView2Profile2> clears;
    if (SUCCEEDED(view_.As(&withProfile)) && SUCCEEDED(withProfile->get_Profile(&profile)) && SUCCEEDED(profile.As(&clears)))
      clears->ClearBrowsingData(COREWEBVIEW2_BROWSING_DATA_KINDS_BROWSING_HISTORY, Callback<ICoreWebView2ClearBrowsingDataCompletedHandler>([](HRESULT) -> HRESULT { return S_OK; }).Get());
  }

  void completed(bool errorPage, int http, COREWEBVIEW2_WEB_ERROR_STATUS error) {
    const bool proxy = http >= 502 && http <= 504;
    if (!errorPage && !proxy) {
      // No page and no error page: a download, or a navigation another one overtook. What was shown stays.
      if (error == COREWEBVIEW2_WEB_ERROR_STATUS_UNKNOWN || http) hideNotice();
      return;
    }
    const wstring host = hostOf(app_.url);
    if (http && !proxy) return showNotice(host + L" answered with an error", L"It said " + std::to_wstring(http) + L".", false);
    if (error >= COREWEBVIEW2_WEB_ERROR_STATUS_CERTIFICATE_COMMON_NAME_IS_INCORRECT && error <= COREWEBVIEW2_WEB_ERROR_STATUS_CERTIFICATE_IS_INVALID)
      return showNotice(host + L" cannot be trusted", L"Its certificate is not valid, so the page was not opened. This window tries again by itself.", true);
    showNotice(host + L" cannot be reached", L"The Pi does not answer. It may be off, or this computer is offline. This window tries again by itself.", true);
  }

  // ---- The launcher's own page ----

  void showNotice(const wstring& title, const wstring& text, bool retry) {
    notice_.show(window_, title, text);
    if (controller_) controller_->put_IsVisible(FALSE);
    if (retry) SetTimer(window_, kRetry, kRetryEvery, nullptr);
    else KillTimer(window_, kRetry);
  }

  void hideNotice() {
    KillTimer(window_, kRetry);
    if (!notice_.shown()) return;
    notice_.hide();
    if (!controller_) return;
    controller_->put_IsVisible(!IsIconic(window_));
    if (GetForegroundWindow() == window_) controller_->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
  }

  void again() {
    KillTimer(window_, kRetry);  // set again when this fails too
    if (browserGone_ || !view_) {
      stopBrowser();
      closed_ = browserGone_ = false;
      startBrowser();
    } else {
      view_->Navigate(last_.c_str());
    }
  }

  App app_;
  const wstring folder_, origin_;
  wstring last_;     // the top page's address: what Try again opens
  HWND window_ = nullptr;
  RECT normal_ = {};  // its place when neither minimised nor maximised
  bool wasMaximized_ = false, closed_ = false, browserGone_ = false, shownPage_ = false;
  UINT64 navigation_ = 0, errorPage_ = 0;
  bool removing_ = false;
  wstring savedIn_;  // the folder the app saved a file in last
  std::unique_ptr<Saving> saving_;
  Notice notice_;
  ComPtr<ICoreWebView2Environment> environment_;
  ComPtr<ICoreWebView2Controller> controller_;
  ComPtr<ICoreWebView2> view_;
};

// True: another process shows the app and was brought forward. False: this one has it now.
bool shownElsewhere(const wstring& id, Instance& instance) {
  const ULONGLONG end = GetTickCount64() + 15000;
  do {
    if (instance.take(100)) return false;
    if (HWND other = FindWindowW(windowClass(id).c_str(), nullptr)) {
      DWORD pid = 0;
      DWORD_PTR came = 0;
      GetWindowThreadProcessId(other, &pid);
      AllowSetForegroundWindow(pid);  // a double click gave this process the right; the window's process needs it
      if (SendMessageTimeoutW(other, kComeForward, 0, 0, SMTO_ABORTIFHUNG, 3000, &came) && came == 1) {
        Sleep(250);  // it may have been told to close just before: then this process opens the app after all
        if (IsWindow(other)) return true;
      }
    }
  } while (GetTickCount64() < end);
  throw Failure{L"This app is open but does not answer. Close it and try again."};
}

}  // namespace

int runApp(const wstring& id, int show) {
  if (!validId(id)) throw Failure{L"That is no app's id."};
  SetCurrentProcessExplicitAppUserModelID(appModelId(id).c_str());
  Instance instance(id);
  if (shownElsewhere(id, instance)) return 0;
  App app = readInstalled(id);  // after the wait: an install or a removal may have been under way

  LPWSTR version = nullptr;
  if (FAILED(GetAvailableCoreWebView2BrowserVersionString(nullptr, &version)) || taken(version).empty())
    throw Failure{L"\"" + app.name + L"\" needs Microsoft's WebView2 Runtime, which this computer does not have.\n\n"
                  L"Get the \"Evergreen Bootstrapper\" from\nhttps://developer.microsoft.com/microsoft-edge/webview2/\nand open the app again."};
  AppWindow window(std::move(app), appFolder(id));
  const int code = window.run(show);
  instance.release();
  return window.removing() ? removeAsked(id, window.name()) : code;
}
