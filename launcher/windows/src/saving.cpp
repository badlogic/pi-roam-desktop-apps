#include "saving.h"
#include "guard.h"
#include <shlobj.h>
#include <wrl.h>
#include <algorithm>

using Microsoft::WRL::Callback;
using Microsoft::WRL::ComPtr;

namespace {

wstring nameOf(const wstring& path) { return path.substr(path.find_last_of(L'\\') + 1); }
wstring folderOf(const wstring& path) { return path.substr(0, path.find_last_of(L'\\')); }

wstring why(COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON reason) {
  switch (reason) {
    case COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_FILE_NO_SPACE: return L"The disk is full.";
    case COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_FILE_ACCESS_DENIED: return L"Windows does not let you write to that folder.";
    case COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_FILE_NAME_TOO_LONG: return L"The name is too long.";
    case COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_FILE_TOO_LARGE: return L"The file is too large for that disk.";
    case COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_FILE_MALICIOUS:
    case COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_FILE_BLOCKED_BY_POLICY:
    case COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_FILE_SECURITY_CHECK_FAILED: return L"Windows' protection stopped it.";
    default: return reason >= COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_NETWORK_FAILED && reason <= COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_SERVER_CROSS_ORIGIN_REDIRECT
                         ? L"The connection to the Pi broke off." : L"It broke off before the end (" + std::to_wstring(reason) + L").";
  }
}

// Puts the whole new file into the old one's place; the old one keeps its rights and is never half there.
DWORD put(const wstring& beside, const wstring& target) {
  DWORD error = 0;
  retry(2000, [&] {
    if (exists(target) && ReplaceFileW(target.c_str(), beside.c_str(), nullptr, REPLACEFILE_IGNORE_MERGE_ERRORS | REPLACEFILE_IGNORE_ACL_ERRORS, nullptr, nullptr)) return error = 0, true;
    if (MoveFileExW(beside.c_str(), target.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)) return error = 0, true;
    error = GetLastError();
    return !isHeld(error);
  });
  return error;
}

}  // namespace

void Saving::listen(HWND window, ICoreWebView2* view) {
  window_ = window;
  ComPtr<ICoreWebView2_4> withDownloads;
  if (FAILED(view->QueryInterface(IID_PPV_ARGS(&withDownloads)))) return;
  withDownloads->add_DownloadStarting(Callback<ICoreWebView2DownloadStartingEventHandler>([this](ICoreWebView2*, ICoreWebView2DownloadStartingEventArgs* args) -> HRESULT {
    Asked asked{args, nullptr};
    args->put_Handled(TRUE);  // no list of downloads over the page
    // A dialog inside this call would hold up the browser: it waits for the answer instead.
    if (FAILED(args->GetDeferral(&asked.deferral))) return args->put_Cancel(TRUE);
    asked_.push_back(asked);
    PostMessageW(window_, kSaving, 0, 0);
    return S_OK;
  }).Get(), nullptr);
}

void Saving::next() {
  if (showing_) return;
  showing_ = true;
  while (IsWindow(window_) && (!words_.empty() || !asked_.empty())) {
    if (!words_.empty()) {
      const wstring words = words_.front();
      words_.pop_front();
      MessageBoxW(window_, words.c_str(), L"Not saved", MB_OK | MB_ICONERROR);
    } else {
      const Asked asked = asked_.front();
      asked_.pop_front();
      ask(asked);
    }
  }
  showing_ = false;
}

// A download that broke off is begun again by the browser itself, as a new one that knows why. The person chose already.
bool Saving::goesOn(const Asked& asked) {
  ComPtr<ICoreWebView2DownloadOperation> operation;
  COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON reason = COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_NONE;
  LPWSTR text = nullptr;
  if (FAILED(asked.args->get_DownloadOperation(&operation)) || FAILED(operation->get_InterruptReason(&reason)) || reason == COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_NONE || FAILED(operation->get_Uri(&text))) return false;
  const wstring address = taken(text);
  const auto at = std::find_if(running_.begin(), running_.end(), [&](const auto& save) { return save->address == address; });
  if (at != running_.end()) {
    retry(1000, [&] { return removeFile((*at)->beside); });  // else the browser would write to another name
    (*at)->operation = operation;
    asked.args->put_ResultFilePath((*at)->beside.c_str());
    watch(*at);
  } else if (address == cancelled_) asked.args->put_Cancel(TRUE);
  else return false;
  asked.deferral->Complete();
  return true;
}

void Saving::watch(const std::shared_ptr<Save>& save) {
  // Of a download that was begun again only the newest counts.
  ICoreWebView2DownloadOperation* const mine = save->operation.Get();
  save->operation->add_StateChanged(Callback<ICoreWebView2StateChangedEventHandler>([=, this](ICoreWebView2DownloadOperation*, IUnknown*) -> HRESULT {
    if (save->operation.Get() == mine) changed(save);
    return S_OK;
  }).Get(), nullptr);
  save->seen = GetTickCount64();
  SetTimer(window_, kSavingTimer, 1000, nullptr);
}

void Saving::ask(const Asked& asked) {
  if (goesOn(asked)) return;
  LPWSTR text = nullptr;
  asked.args->get_ResultFilePath(&text);
  const wstring name = nameOf(taken(text)), target = choose(name.empty() ? L"file" : name);
  ComPtr<ICoreWebView2DownloadOperation> operation;
  wstring address;
  if (SUCCEEDED(asked.args->get_DownloadOperation(&operation)) && SUCCEEDED(operation->get_Uri(&text))) address = taken(text);
  if (target.empty()) {
    cancelled_ = address;
    asked.args->put_Cancel(TRUE);
    asked.deferral->Complete();
    return;
  }
  const auto save = std::make_shared<Save>();
  save->target = target;
  save->address = address;
  save->operation = operation;
  wchar_t number[24];
  swprintf_s(number, L"~pi-app-%08llx.part", (GetTickCount64() << 12 ^ GetCurrentProcessId() ^ reinterpret_cast<UINT_PTR>(save.get())) & 0xFFFFFFFF);
  save->beside = folderOf(target) + L"\\" + number;
  // Asked of Windows first: the browser would only say that it failed.
  HANDLE file = CreateFileW(save->beside.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_NEW, FILE_FLAG_DELETE_ON_CLOSE, nullptr);
  const DWORD error = GetLastError();
  if (file != INVALID_HANDLE_VALUE) CloseHandle(file);
  if (file == INVALID_HANDLE_VALUE || !operation || FAILED(asked.args->put_ResultFilePath(save->beside.c_str()))) {
    asked.args->put_Cancel(TRUE);
    asked.deferral->Complete();
    words_.push_back(L"\"" + nameOf(target) + L"\" was not saved" + (file == INVALID_HANDLE_VALUE ? reason(error) : L"") + L".");
    return;
  }
  running_.push_back(save);
  watch(save);
  asked.deferral->Complete();
  changed(save);  // it may have broken off while the person chose a place
}

wstring Saving::choose(const wstring& name) {
  ComPtr<IFileSaveDialog> dialog;
  ComPtr<IShellItem> folder, chosen;
  if (FAILED(CoCreateInstance(CLSID_FileSaveDialog, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&dialog)))) return {};
  FILEOPENDIALOGOPTIONS options = 0;
  dialog->GetOptions(&options);
  dialog->SetOptions(options | FOS_OVERWRITEPROMPT | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST | FOS_NOREADONLYRETURN);
  if (folder_.empty() || !isFolder(folder_) || FAILED(SHCreateItemFromParsingName(folder_.c_str(), nullptr, IID_PPV_ARGS(&folder)))) SHGetKnownFolderItem(FOLDERID_Downloads, KF_FLAG_DEFAULT, nullptr, IID_PPV_ARGS(&folder));
  if (folder) dialog->SetFolder(folder.Get());
  const size_t dot = name.find_last_of(L'.');
  const wstring ending = dot == wstring::npos || dot == 0 ? L"" : name.substr(dot + 1), pattern = L"*." + ending;
  wstring kind = ending;
  std::transform(kind.begin(), kind.end(), kind.begin(), [](wchar_t c) { return static_cast<wchar_t>(towupper(c)); });
  kind += L" file";
  // The ending the page gave stays unless the person writes another.
  const COMDLG_FILTERSPEC kinds[] = {{kind.c_str(), pattern.c_str()}, {L"All files", L"*.*"}};
  if (!ending.empty() && ending.find_first_of(L"*?;") == wstring::npos) {
    dialog->SetFileTypes(2, kinds);
    dialog->SetDefaultExtension(ending.c_str());
  }
  dialog->SetFileName(name.c_str());
  PWSTR path = nullptr;
  if (FAILED(dialog->Show(window_)) || FAILED(dialog->GetResult(&chosen)) || FAILED(chosen->GetDisplayName(SIGDN_FILESYSPATH, &path))) return {};
  const wstring out = path;
  CoTaskMemFree(path);
  folder_ = folderOf(out);
  choseFolder_(folder_);
  return out;
}

void Saving::changed(const std::shared_ptr<Save>& save) {
  COREWEBVIEW2_DOWNLOAD_STATE state;
  if (FAILED(save->operation->get_State(&state)) || state == COREWEBVIEW2_DOWNLOAD_STATE_IN_PROGRESS) return;
  const auto at = std::find(running_.begin(), running_.end(), save);
  if (at == running_.end()) return;
  if (state == COREWEBVIEW2_DOWNLOAD_STATE_COMPLETED) {
    const DWORD error = put(save->beside, save->target);
    if (error) return failed(save, (error == ERROR_SHARING_VIOLATION || error == ERROR_ACCESS_DENIED || error == ERROR_USER_MAPPED_FILE
                       ? L"It is open in another program or may not be changed." : L"Windows could not put it there" + reason(error) + L".") + wstring(exists(save->target) ? L" The old file is as it was." : L""));
    running_.erase(at);
    look();
    return SHChangeNotify(SHCNE_UPDATEITEM, SHCNF_PATHW, save->target.c_str(), nullptr);
  }
  COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON reason = COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_NONE;
  save->operation->get_InterruptReason(&reason);
  failed(save, reason == COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_USER_CANCELED || reason == COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_USER_SHUTDOWN ? L"" : why(reason));
}

void Saving::failed(const std::shared_ptr<Save>& save, const wstring& words) {
  running_.erase(std::find(running_.begin(), running_.end(), save));
  cancelled_ = save->address;  // should the browser begin it once more
  retry(1000, [&] { return removeFile(save->beside); });
  if (!words.empty()) words_.push_back(L"\"" + nameOf(save->target) + L"\" was not saved. " + words);
  look();
  PostMessageW(window_, kSaving, 0, 0);
}

void Saving::look() {
  // When it has begun a broken download again a few times, the browser gives up without telling: only the file is gone.
  const ULONGLONG now = GetTickCount64();
  for (const auto& save : std::vector(running_)) {
    if (exists(save->beside)) save->seen = now;
    else if (now - save->seen > 4000) return failed(save, L"The connection to the Pi broke off.");
  }
  // On the taskbar button: a large file takes a while.
  if (running_.empty()) KillTimer(window_, kSavingTimer);
  ComPtr<ITaskbarList3> bar;
  if (FAILED(CoCreateInstance(CLSID_TaskbarList, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&bar)))) return;
  INT64 done = 0, all = 0;
  for (const auto& save : running_) {
    INT64 a = 0, b = 0;
    save->operation->get_BytesReceived(&a);
    save->operation->get_TotalBytesToReceive(&b);
    done += a;
    all += std::max(a, b);
  }
  if (running_.empty() || all <= 0) bar->SetProgressState(window_, running_.empty() ? TBPF_NOPROGRESS : TBPF_INDETERMINATE);
  else bar->SetProgressValue(window_, static_cast<ULONGLONG>(done), static_cast<ULONGLONG>(all));
}

void Saving::end() {
  for (const Asked& asked : asked_) {
    asked.args->put_Cancel(TRUE);
    asked.deferral->Complete();
  }
  asked_.clear();
  for (const auto& save : running_) {
    save->operation->Cancel();
    save->operation.Reset();
    retry(3000, [&] { return removeFile(save->beside); });
  }
  running_.clear();
}
