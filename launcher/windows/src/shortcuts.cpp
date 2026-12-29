#include "shortcuts.h"
#include <shlobj.h>
#include <propkey.h>
#include <propvarutil.h>
#include <wrl/client.h>
#include <algorithm>

using Microsoft::WRL::ComPtr;

namespace {

wstring known(REFKNOWNFOLDERID folder) {
  PWSTR path = nullptr;
  const HRESULT hr = SHGetKnownFolderPath(folder, KF_FLAG_CREATE, nullptr, &path);
  const wstring out = SUCCEEDED(hr) ? path : L"";
  CoTaskMemFree(path);
  if (out.empty()) throw Failure{L"Windows did not say where the Desktop or the Start menu is (" + hex(hr) + L")."};
  return out;
}

wstring desktop() { return known(FOLDERID_Desktop); }
wstring startMenu() { return known(FOLDERID_Programs) + L"\\Pi Apps"; }

constexpr DWORD kHeld = 5000;  // Windows' search reads each new shortcut, and holds it for a moment

struct Link {
  wstring appId, target;
};

Link readLink(const wstring& path) {
  Link out;
  ComPtr<IShellLinkW> link;
  ComPtr<IPersistFile> file;
  ComPtr<IPropertyStore> props;
  if (FAILED(CoCreateInstance(CLSID_ShellLink, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&link))) || FAILED(link.As(&file)) ||
      FAILED(file->Load(path.c_str(), STGM_READ | STGM_SHARE_DENY_NONE)) || FAILED(link.As(&props))) return out;
  PROPVARIANT value;
  if (SUCCEEDED(props->GetValue(PKEY_AppUserModel_ID, &value))) {
    if (value.vt == VT_LPWSTR && value.pwszVal) out.appId = value.pwszVal;
    PropVariantClear(&value);
  }
  wchar_t target[MAX_PATH] = L"";
  if (SUCCEEDED(link->GetPath(target, ARRAYSIZE(target), nullptr, SLGP_RAWPATH))) out.target = target;
  return out;
}

bool isLink(const wstring& name) { return name.size() > 4 && _wcsicmp(name.c_str() + name.size() - 4, L".lnk") == 0; }

std::vector<wstring> ownIn(const wstring& folder, const wstring& id) {
  std::vector<wstring> out;
  const wstring appId = appModelId(id);
  for (const wstring& name : list(folder, false))
    if (isLink(name) && readLink(folder + L"\\" + name).appId == appId) out.push_back(folder + L"\\" + name);
  return out;
}

bool contains(const std::vector<wstring>& paths, const wstring& path) {
  return std::any_of(paths.begin(), paths.end(), [&](const wstring& p) { return _wcsicmp(p.c_str(), path.c_str()) == 0; });
}

void check(HRESULT hr, const wstring& path) {
  if (FAILED(hr)) throw Failure{L"The shortcut " + path + L" could not be written (" + hex(hr) + L")."};
}

void writeLink(const wstring& path, const App& app, const wstring& launcher, const wstring& icon) {
  ComPtr<IShellLinkW> link;
  ComPtr<IPropertyStore> props;
  ComPtr<IPersistFile> file;
  check(CoCreateInstance(CLSID_ShellLink, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&link)), path);
  check(link->SetPath(launcher.c_str()), path);
  check(link->SetArguments((L"--app " + app.id).c_str()), path);
  check(link->SetIconLocation(icon.c_str(), 0), path);
  check(link.As(&props), path);
  PROPVARIANT value;
  check(InitPropVariantFromString(appModelId(app.id).c_str(), &value), path);
  const HRESULT set = props->SetValue(PKEY_AppUserModel_ID, value);
  PropVariantClear(&value);
  check(set, path);
  check(props->Commit(), path);
  check(link.As(&file), path);
  // Made in the app's folder and moved to its place whole: a half-written one would look like someone else's file for ever.
  const wstring beside = icon.substr(0, icon.find_last_of(L'\\')) + L"\\shortcut.lnk.new";
  check(file->Save(beside.c_str(), TRUE), path);
  DWORD error = 0;
  retry(kHeld, [&] {
    error = MoveFileExW(beside.c_str(), path.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_COPY_ALLOWED | MOVEFILE_WRITE_THROUGH) ? 0 : GetLastError();
    return !isHeld(error);
  });
  if (!error) return;
  removeFile(beside);
  throw Failure{L"The shortcut " + path + L" could not be written" + reason(error) + L"."};
}

// The first free name, or the one the app has already.
wstring freePath(const wstring& folder, const App& app, const std::vector<wstring>& own) {
  constexpr size_t kEnding = 11;  // " (9999).lnk"
  const size_t room = MAX_PATH - 1 - std::min<size_t>(folder.size() + 1 + kEnding, MAX_PATH - 2);
  const wstring base = folder + L"\\" + fileNameOf(app.name, room);
  for (int i = 1; i < 10000; i++) {
    const wstring path = base + (i > 1 ? L" (" + std::to_wstring(i) + L")" : L"") + L".lnk";
    if (contains(own, path) || !exists(path)) return path;
  }
  throw Failure{L"There is no free name for the shortcut in " + folder + L"."};
}

}  // namespace

wstring appModelId(const wstring& id) { return L"badlogic.PiApps." + id; }

std::vector<wstring> ownShortcuts(const wstring& id) {
  std::vector<wstring> out = ownIn(desktop(), id);
  for (const wstring& path : ownIn(startMenu(), id)) out.push_back(path);
  return out;
}

std::vector<wstring> placeShortcuts(const App& app, const wstring& launcher, const wstring& icon) {
  std::vector<wstring> out;
  const wstring folders[] = {desktop(), startMenu()};
  makeFolder(folders[1]);
  for (const wstring& folder : folders) {
    const std::vector<wstring> own = ownIn(folder, app.id);
    const wstring path = freePath(folder, app, own);
    writeLink(path, app, launcher, icon);
    out.push_back(path);
    SHChangeNotify(contains(own, path) ? SHCNE_UPDATEITEM : SHCNE_CREATE, SHCNF_PATHW, path.c_str(), nullptr);
    for (const wstring& old : own)
      if (_wcsicmp(old.c_str(), path.c_str()) != 0 && retry(kHeld, [&] { return removeFile(old); })) SHChangeNotify(SHCNE_DELETE, SHCNF_PATHW, old.c_str(), nullptr);
  }
  return out;
}

std::vector<wstring> removeShortcuts(const wstring& id) {
  std::vector<wstring> out;
  for (const wstring& path : ownShortcuts(id)) {
    if (!retry(kHeld, [&] { return removeFile(path); })) throw Failure{L"The shortcut " + path + L" could not be removed" + reason(GetLastError()) + L"."};
    SHChangeNotify(SHCNE_DELETE, SHCNF_PATHW, path.c_str(), nullptr);
    out.push_back(path);
  }
  RemoveDirectoryW(startMenu().c_str());  // only when nothing is left in it
  return out;
}

bool shortcutsInPlace(const App& app, const wstring& launcher) {
  for (const wstring& folder : {desktop(), startMenu()}) {
    const std::vector<wstring> own = ownIn(folder, app.id);
    if (own.size() != 1 || _wcsicmp(readLink(own[0]).target.c_str(), launcher.c_str()) != 0) return false;
  }
  return true;
}

std::vector<wstring> pinnedTargets(const std::vector<wstring>& ids) {
  std::vector<wstring> out;
  const wstring folder = known(FOLDERID_RoamingAppData) + L"\\Microsoft\\Internet Explorer\\Quick Launch\\User Pinned\\TaskBar";
  for (const wstring& name : list(folder, false)) {
    if (!isLink(name)) continue;
    const Link link = readLink(folder + L"\\" + name);
    for (const wstring& id : ids)
      if (link.appId == appModelId(id)) out.push_back(link.target);
  }
  return out;
}
