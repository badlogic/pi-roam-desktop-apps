#include "remove.h"
#include <commctrl.h>
#include "entry.h"
#include "install.h"
#include "places.h"

namespace {

int dialog(HWND parent, const wstring& title, const wstring& text, PCWSTR icon, const wchar_t* yes) {
  const TASKDIALOG_BUTTON button = {IDYES, yes};
  TASKDIALOGCONFIG config = {sizeof config};
  config.hwndParent = parent;
  config.hInstance = GetModuleHandleW(nullptr);
  config.dwFlags = TDF_ALLOW_DIALOG_CANCELLATION | TDF_POSITION_RELATIVE_TO_WINDOW | TDF_SIZE_TO_CONTENT;
  config.pszWindowTitle = L"Pi Apps";
  config.pszMainIcon = icon;
  config.pszMainInstruction = title.c_str();
  config.pszContent = text.c_str();
  config.pButtons = yes ? &button : nullptr;
  config.cButtons = yes ? 1 : 0;
  config.dwCommonButtons = yes ? TDCBF_CANCEL_BUTTON : TDCBF_OK_BUTTON;
  config.nDefaultButton = yes ? IDCANCEL : IDOK;
  int pressed = 0;
  return SUCCEEDED(TaskDialogIndirect(&config, &pressed, nullptr, nullptr)) ? pressed : 0;
}

}  // namespace

bool askRemoval(HWND parent, const wstring& name) {
  return dialog(parent, L"Remove \"" + name + L"\"?", name + L" is removed from this computer. What you made in it stays on your Pi.", nullptr, L"Remove") == IDYES;
}

int removeAsked(const wstring& id, const wstring& name) {
  try {
    const Removed removed = uninstall(id, true);
    if (removed.was && !removed.told)
      dialog(nullptr, name + L" is removed from this computer", L"Your Pi could not be told. The app may still be listed in Your apps on your Pi: remove it there too, which ends its sign-in.", TD_INFORMATION_ICON, nullptr);
    return 0;
  } catch (const Failure& failure) {
    dialog(nullptr, name + L" could not be removed", failure.text, TD_ERROR_ICON, nullptr);
    return 1;
  }
}

int removeCommand(const wstring& id) {
  if (!validId(id)) throw Failure{L"That is no app's id."};
  wstring name;
  try {
    name = readInstalled(id).name;
  } catch (const Failure&) {  // half removed, or its file is damaged: the list still knows its name
    if (const auto entry = readEntry(id)) name = entry->name;
  }
  if (name.empty() && !isFolder(appFolder(id))) throw Failure{L"This app is not installed on this computer any more."};
  if (name.empty()) name = L"This app";
  return askRemoval(nullptr, name) ? removeAsked(id, name) : 0;
}
