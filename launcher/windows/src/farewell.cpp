#include "farewell.h"
#include <wrl.h>
#include <memory>
#include "guard.h"

using Microsoft::WRL::Callback;
using Microsoft::WRL::ComPtr;

bool tellPi(const App& app, const wstring& browserData) {
  if (!isFolder(browserData)) return false;  // never opened: there is no sign-in to end
  const wstring page = serverOf(app.url) + L"/_pi-roam/sign-in/desktop-app/removed", origin = originOf(app.url), path = pathOf(page);
  HWND window = CreateWindowExW(0, L"STATIC", L"", WS_POPUP, 0, 0, 100, 100, nullptr, nullptr, GetModuleHandleW(nullptr), nullptr);
  if (!window) return false;
  // Kept by the handlers too: one may still come after this has given up.
  struct State {
    ComPtr<ICoreWebView2Controller> controller;
    ComPtr<ICoreWebView2> view;
    bool over = false, told = false;
  };
  const auto state = std::make_shared<State>();
  HRESULT hr = CreateCoreWebView2EnvironmentWithOptions(nullptr, browserData.c_str(), nullptr,
    Callback<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler>([=](HRESULT result, ICoreWebView2Environment* made) -> HRESULT {
      if (state->over) return S_OK;
      const ComPtr<ICoreWebView2Environment> environment = made;
      if (SUCCEEDED(result))
        result = environment->CreateCoreWebView2Controller(window, Callback<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler>([=](HRESULT result, ICoreWebView2Controller* controller) -> HRESULT {
          if (state->over) {
            if (controller) controller->Close();
            return S_OK;
          }
          if (FAILED(result)) return state->over = true, S_OK;
          state->controller = controller;
          controller->put_IsVisible(FALSE);
          controller->get_CoreWebView2(&state->view);
          // One that leads elsewhere ends below, as not completed: over at once, the browser would close before the request is stopped.
          keepOn(origin, environment.Get(), state->view.Get(), [](ICoreWebView2NavigationStartingEventArgs*, const wstring&) {}, [](const wstring&) {});
          state->view->add_NavigationCompleted(Callback<ICoreWebView2NavigationCompletedEventHandler>([=](ICoreWebView2*, ICoreWebView2NavigationCompletedEventArgs* args) -> HRESULT {
            BOOL ok = FALSE;
            if (FAILED(args->get_IsSuccess(&ok)) || !ok) state->over = true;
            return S_OK;
          }).Get(), nullptr);
          state->view->add_SourceChanged(Callback<ICoreWebView2SourceChangedEventHandler>([=](ICoreWebView2* view, ICoreWebView2SourceChangedEventArgs*) -> HRESULT {
            LPWSTR text = nullptr;
            view->get_Source(&text);
            const wstring now = taken(text), said = now.substr(withoutFragment(now).size());
            if (originOf(now) != origin || pathOf(now) != path || (said != L"#done" && said != L"#failed")) return S_OK;
            state->told = said == L"#done";
            state->over = true;
            return S_OK;
          }).Get(), nullptr);
          if (FAILED(state->view->Navigate(page.c_str()))) state->over = true;
          return S_OK;
        }).Get());
      if (FAILED(result)) state->over = true;
      return S_OK;
    }).Get());
  const ULONGLONG end = GetTickCount64() + 5000;
  while (SUCCEEDED(hr) && !state->over) {
    const ULONGLONG now = GetTickCount64();
    if (now >= end) break;
    MsgWaitForMultipleObjects(0, nullptr, FALSE, static_cast<DWORD>(end - now), QS_ALLINPUT);
    MSG message;
    while (PeekMessageW(&message, nullptr, 0, 0, PM_REMOVE)) {
      TranslateMessage(&message);
      DispatchMessageW(&message);
    }
  }
  state->over = true;
  if (state->controller) state->controller->Close();
  state->view.Reset();
  state->controller.Reset();
  DestroyWindow(window);
  return state->told;
}
