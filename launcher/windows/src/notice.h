// The launcher's own page: a plain panel over the web page, with words and one button. No web content, so it also works when
// the browser is gone.
#pragma once
#include "base.h"

constexpr UINT kNoticePressed = WM_APP + 2;  // sent to the parent: the button

class Notice {
 public:
  void show(HWND parent, const wstring& title, const wstring& text);
  void hide();
  bool shown() const { return shown_; }
  void layout();  // the parent's size or scale changed
  void focus();

 private:
  static LRESULT CALLBACK proc(HWND window, UINT message, WPARAM w, LPARAM l);
  HWND panel_ = nullptr, title_ = nullptr, text_ = nullptr, button_ = nullptr;
  HFONT big_ = nullptr, normal_ = nullptr;
  UINT dpi_ = 0;
  bool shown_ = false;
};
