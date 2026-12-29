#include "entry.h"
#include "places.h"

namespace {

const wchar_t kList[] = L"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall";
const wchar_t kPrefix[] = L"PiApps.";

wstring keyOf(const wstring& id) { return wstring(kList) + L"\\" + kPrefix + id; }

wstring text(const wstring& key, const wchar_t* name) {
  DWORD size = 0;
  if (RegGetValueW(HKEY_CURRENT_USER, key.c_str(), name, RRF_RT_REG_SZ, nullptr, nullptr, &size)) return {};
  wstring out(size / sizeof(wchar_t), L'\0');
  if (RegGetValueW(HKEY_CURRENT_USER, key.c_str(), name, RRF_RT_REG_SZ, nullptr, out.data(), &size)) return {};
  out.resize(wcsnlen(out.data(), out.size()));
  return out;
}

std::vector<std::pair<const wchar_t*, wstring>> texts(const App& app, const wstring& launcher) {
  const wstring folder = appFolder(app.id), program = L"\"" + launcher + L"\" ";
  return {{L"DisplayName", app.name},          {L"DisplayIcon", folder + L"\\icon.ico"},
          {L"Publisher", L"Pi Apps"},          {L"InstallLocation", folder},
          {L"UninstallString", program + L"--remove " + app.id}, {L"QuietUninstallString", program + L"--uninstall " + app.id}};
}

}  // namespace

void writeEntry(const App& app, const wstring& launcher) {
  const wstring key = keyOf(app.id);
  LSTATUS failed = 0;
  for (const auto& [name, value] : texts(app, launcher))
    if (!failed) failed = RegSetKeyValueW(HKEY_CURRENT_USER, key.c_str(), name, REG_SZ, value.c_str(), static_cast<DWORD>((value.size() + 1) * sizeof(wchar_t)));
  const DWORD yes = 1;
  for (const wchar_t* name : {L"NoModify", L"NoRepair"})
    if (!failed) failed = RegSetKeyValueW(HKEY_CURRENT_USER, key.c_str(), name, REG_DWORD, &yes, sizeof yes);
  if (failed) throw Failure{L"The app could not be added to Windows' list of installed apps" + reason(static_cast<DWORD>(failed)) + L"."};
}

void removeEntry(const wstring& id) {
  const LSTATUS failed = RegDeleteTreeW(HKEY_CURRENT_USER, keyOf(id).c_str());
  if (failed && failed != ERROR_FILE_NOT_FOUND) throw Failure{L"The app was removed, but not from Windows' list of installed apps" + reason(static_cast<DWORD>(failed)) + L"."};
}

std::optional<Entry> readEntry(const wstring& id) {
  const wstring key = keyOf(id), command = text(key, L"UninstallString"), name = text(key, L"DisplayName");
  if (command.empty() && name.empty()) return std::nullopt;
  const size_t end = command.find(L'"', 1);
  return Entry{name, command.starts_with(L"\"") && end != wstring::npos ? command.substr(1, end - 1) : L""};
}

bool entryInPlace(const App& app, const wstring& launcher) {
  for (const auto& [name, value] : texts(app, launcher))
    if (text(keyOf(app.id), name) != value) return false;
  return true;
}

std::vector<wstring> entryLaunchers() {
  std::vector<wstring> out;
  HKEY list = nullptr;
  if (RegOpenKeyExW(HKEY_CURRENT_USER, kList, 0, KEY_READ, &list)) return out;
  wchar_t name[256];
  for (DWORD i = 0, size = ARRAYSIZE(name); RegEnumKeyExW(list, i, name, &size, nullptr, nullptr, nullptr, nullptr) != ERROR_NO_MORE_ITEMS; i++, size = ARRAYSIZE(name)) {
    const wstring key = name;
    if (!key.starts_with(kPrefix)) continue;
    if (const auto entry = readEntry(key.substr(wcslen(kPrefix)))) out.push_back(entry->launcher);
  }
  RegCloseKey(list);
  return out;
}
