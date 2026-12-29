// Every download of the page goes through the system's Save dialog. The file is written beside its place and moved there when
// it is whole, so a file that is replaced stays as it was until then.
#pragma once
#include <wrl/client.h>
#include <deque>
#include <functional>
#include <memory>
#include "WebView2.h"
#include "base.h"

constexpr UINT kSaving = WM_APP + 4;  // sent to the window: call next()
constexpr UINT_PTR kSavingTimer = 2;   // the window's timer while a file is saved: call look()

class Saving {
 public:
  Saving(wstring folder, std::function<void(const wstring&)> choseFolder) : folder_(std::move(folder)), choseFolder_(std::move(choseFolder)) {}
  void listen(HWND window, ICoreWebView2* view);
  void next();                                           // shows the next dialog or message, one at a time
  void look();                                           // each second: how far, and whether it broke off without a word
  bool busy() const { return !running_.empty(); }
  void end();                                            // the browser is gone: no half file stays

 private:
  struct Save {
    wstring address, beside, target;
    ULONGLONG seen = 0;  // when the file beside was last there
    Microsoft::WRL::ComPtr<ICoreWebView2DownloadOperation> operation;
  };
  struct Asked {
    Microsoft::WRL::ComPtr<ICoreWebView2DownloadStartingEventArgs> args;
    Microsoft::WRL::ComPtr<ICoreWebView2Deferral> deferral;
  };
  void ask(const Asked& asked);
  bool goesOn(const Asked& asked);
  void watch(const std::shared_ptr<Save>& save);
  wstring choose(const wstring& name);
  void changed(const std::shared_ptr<Save>& save);
  void failed(const std::shared_ptr<Save>& save, const wstring& words);

  HWND window_ = nullptr;
  wstring folder_;  // where the app saved last; empty: Downloads
  std::function<void(const wstring&)> choseFolder_;
  std::deque<Asked> asked_;
  std::deque<wstring> words_;
  wstring cancelled_;  // the address of the save that was cancelled last
  std::vector<std::shared_ptr<Save>> running_;
  bool showing_ = false;
};
