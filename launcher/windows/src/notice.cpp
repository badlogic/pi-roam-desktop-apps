#include "notice.h"
#include <algorithm>

LRESULT CALLBACK Notice::proc(HWND window, UINT message, WPARAM w, LPARAM l) {
  if (message == WM_COMMAND && HIWORD(w) == BN_CLICKED) {
    PostMessageW(GetParent(window), kNoticePressed, 0, 0);
    return 0;
  }
  if (message == WM_CTLCOLORSTATIC || message == WM_CTLCOLORBTN) {
    SetTextColor(reinterpret_cast<HDC>(w), GetSysColor(COLOR_WINDOWTEXT));
    SetBkColor(reinterpret_cast<HDC>(w), GetSysColor(COLOR_WINDOW));
    return reinterpret_cast<LRESULT>(GetSysColorBrush(COLOR_WINDOW));
  }
  return DefWindowProcW(window, message, w, l);
}

void Notice::show(HWND parent, const wstring& title, const wstring& text) {
  if (!panel_) {
    const HINSTANCE instance = GetModuleHandleW(nullptr);
    WNDCLASSW wc = {};
    wc.lpfnWndProc = proc;
    wc.hInstance = instance;
    wc.hCursor = LoadCursorW(nullptr, IDC_ARROW);
    wc.hbrBackground = GetSysColorBrush(COLOR_WINDOW);
    wc.lpszClassName = L"PiAppsNotice";
    RegisterClassW(&wc);
    panel_ = CreateWindowExW(WS_EX_CONTROLPARENT, wc.lpszClassName, L"", WS_CHILD | WS_CLIPCHILDREN, 0, 0, 0, 0, parent, nullptr, instance, nullptr);
    title_ = CreateWindowExW(0, L"STATIC", L"", WS_CHILD | WS_VISIBLE | SS_CENTER | SS_NOPREFIX, 0, 0, 0, 0, panel_, nullptr, instance, nullptr);
    text_ = CreateWindowExW(0, L"STATIC", L"", WS_CHILD | WS_VISIBLE | SS_CENTER | SS_NOPREFIX, 0, 0, 0, 0, panel_, nullptr, instance, nullptr);
    button_ = CreateWindowExW(0, L"BUTTON", L"Try again", WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_DEFPUSHBUTTON, 0, 0, 0, 0, panel_, nullptr, instance, nullptr);
  }
  SetWindowTextW(title_, title.c_str());
  SetWindowTextW(text_, text.c_str());
  const bool first = !shown_;
  shown_ = true;
  layout();
  if (first) {
    SetWindowPos(panel_, HWND_TOP, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW);
    if (GetForegroundWindow() == parent) SetFocus(button_);
  }
}

void Notice::hide() {
  if (panel_) ShowWindow(panel_, SW_HIDE);
  shown_ = false;
}

void Notice::focus() { SetFocus(button_); }

void Notice::layout() {
  if (!panel_ || !shown_) return;
  const HWND parent = GetParent(panel_);
  RECT area;
  GetClientRect(parent, &area);
  const UINT dpi = GetDpiForWindow(parent);
  auto px = [&](int v) { return MulDiv(v, static_cast<int>(dpi), 96); };
  if (dpi != dpi_) {
    dpi_ = dpi;
    NONCLIENTMETRICSW metrics = {sizeof metrics};
    SystemParametersInfoForDpi(SPI_GETNONCLIENTMETRICS, sizeof metrics, &metrics, 0, dpi);
    LOGFONTW font = metrics.lfMessageFont;
    if (big_) DeleteObject(big_);
    if (normal_) DeleteObject(normal_);
    font.lfHeight = -px(15);
    normal_ = CreateFontIndirectW(&font);
    font.lfHeight = -px(24);
    big_ = CreateFontIndirectW(&font);
    SendMessageW(title_, WM_SETFONT, reinterpret_cast<WPARAM>(big_), TRUE);
    for (HWND child : {text_, button_}) SendMessageW(child, WM_SETFONT, reinterpret_cast<WPARAM>(normal_), TRUE);
  }
  MoveWindow(panel_, 0, 0, area.right, area.bottom, TRUE);
  const int width = std::min<int>(area.right - px(32), px(520)), left = (area.right - width) / 2;
  auto height = [&](HWND child, HFONT font) {
    wchar_t words[1024];
    GetWindowTextW(child, words, ARRAYSIZE(words));
    HDC dc = GetDC(child);
    const HGDIOBJ before = SelectObject(dc, font);
    RECT r = {0, 0, width, 0};
    DrawTextW(dc, words, -1, &r, DT_CALCRECT | DT_WORDBREAK | DT_NOPREFIX | DT_CENTER);
    SelectObject(dc, before);
    ReleaseDC(child, dc);
    return static_cast<int>(r.bottom);
  };
  const int h1 = height(title_, big_), h2 = height(text_, normal_), hb = px(34), wb = px(120), gap = px(14);
  int y = std::max<int>(px(16), (area.bottom - h1 - h2 - hb - 3 * gap) / 2);
  MoveWindow(title_, left, y, width, h1, TRUE);
  y += h1 + gap;
  MoveWindow(text_, left, y, width, h2, TRUE);
  y += h2 + 2 * gap;
  MoveWindow(button_, (area.right - wb) / 2, y, wb, hb, TRUE);
}
