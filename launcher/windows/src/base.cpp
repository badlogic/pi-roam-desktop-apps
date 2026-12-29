#include "base.h"
#include <bcrypt.h>

std::optional<wstring> fromUtf8(std::string_view bytes) {
  if (bytes.empty()) return wstring();
  const int size = static_cast<int>(bytes.size());
  const int n = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, bytes.data(), size, nullptr, 0);
  if (n <= 0) return std::nullopt;
  wstring out(n, L'\0');
  MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, bytes.data(), size, out.data(), n);
  return out;
}

string toUtf8(const wstring& text) {
  if (text.empty()) return {};
  const int size = static_cast<int>(text.size());
  const int n = WideCharToMultiByte(CP_UTF8, 0, text.data(), size, nullptr, 0, nullptr, nullptr);
  string out(n, '\0');
  WideCharToMultiByte(CP_UTF8, 0, text.data(), size, out.data(), n, nullptr, nullptr);
  return out;
}

wstring reason(DWORD error) {
  wchar_t text[512];
  DWORD n = FormatMessageW(FORMAT_MESSAGE_FROM_SYSTEM | FORMAT_MESSAGE_IGNORE_INSERTS, nullptr, error, 0, text, ARRAYSIZE(text), nullptr);
  while (n && (text[n - 1] == L'\n' || text[n - 1] == L'\r' || text[n - 1] == L' ')) n--;
  return L" (Windows error " + std::to_wstring(error) + (n ? L": " + wstring(text, n) : L"") + L")";
}

wstring hex(HRESULT hr) {
  wchar_t text[16];
  swprintf_s(text, L"0x%08X", static_cast<unsigned>(hr));
  return text;
}

wstring sha256(std::string_view bytes) {
  UCHAR hash[32];
  if (BCryptHash(BCRYPT_SHA256_ALG_HANDLE, nullptr, 0, reinterpret_cast<PUCHAR>(const_cast<char*>(bytes.data())), static_cast<ULONG>(bytes.size()), hash, sizeof hash) != 0)
    throw Failure{L"Windows could not compute a checksum."};
  wstring out;
  for (UCHAR b : hash) {
    out += L"0123456789abcdef"[b >> 4];
    out += L"0123456789abcdef"[b & 15];
  }
  return out;
}

wstring exePath() {
  wstring path(32768, L'\0');
  path.resize(GetModuleFileNameW(nullptr, path.data(), static_cast<DWORD>(path.size())));
  return path;
}

bool exists(const wstring& path) { return GetFileAttributesW(path.c_str()) != INVALID_FILE_ATTRIBUTES; }

bool isFolder(const wstring& path) {
  const DWORD a = GetFileAttributesW(path.c_str());
  return a != INVALID_FILE_ATTRIBUTES && (a & FILE_ATTRIBUTE_DIRECTORY);
}

void makeFolder(const wstring& path) {
  if (CreateDirectoryW(path.c_str(), nullptr)) return;
  const DWORD error = GetLastError();
  if (!isFolder(path)) throw Failure{L"The folder " + path + L" could not be made" + reason(error) + L"."};
}

std::optional<string> readFile(const wstring& path, size_t limit) {
  HANDLE file = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr, OPEN_EXISTING, 0, nullptr);
  if (file == INVALID_HANDLE_VALUE) return std::nullopt;
  LARGE_INTEGER size;
  std::optional<string> out;
  if (GetFileSizeEx(file, &size) && static_cast<ULONGLONG>(size.QuadPart) <= limit) {
    string bytes(static_cast<size_t>(size.QuadPart), '\0');
    DWORD got = 0;
    if (ReadFile(file, bytes.data(), static_cast<DWORD>(bytes.size()), &got, nullptr) && got == bytes.size()) out = std::move(bytes);
  }
  CloseHandle(file);
  return out;
}

void writeFile(const wstring& path, std::string_view bytes) {
  const wstring beside = path + L".new";
  DWORD error = 0;
  HANDLE file = CreateFileW(beside.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (file == INVALID_HANDLE_VALUE) {
    error = GetLastError();
  } else {
    DWORD put = 0;
    if (!WriteFile(file, bytes.data(), static_cast<DWORD>(bytes.size()), &put, nullptr) || put != bytes.size() || !FlushFileBuffers(file)) error = GetLastError() ? GetLastError() : ERROR_DISK_FULL;
    CloseHandle(file);
    if (!error) retry(3000, [&] {
      error = MoveFileExW(beside.c_str(), path.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH) ? 0 : GetLastError();
      return !isHeld(error);
    });
  }
  if (!error) return;
  DeleteFileW(beside.c_str());
  throw Failure{L"The file " + path + L" could not be written" + reason(error) + L"."};
}

bool removeFile(const wstring& path) {
  if (DeleteFileW(path.c_str())) return true;
  const DWORD error = GetLastError();
  if (error == ERROR_FILE_NOT_FOUND || error == ERROR_PATH_NOT_FOUND) return true;
  // The read-only mark stops a delete.
  return error == ERROR_ACCESS_DENIED && SetFileAttributesW(path.c_str(), FILE_ATTRIBUTE_NORMAL) && DeleteFileW(path.c_str());
}

bool removeTree(const wstring& path) {
  const DWORD a = GetFileAttributesW(path.c_str());
  if (a == INVALID_FILE_ATTRIBUTES) return true;
  if (!(a & FILE_ATTRIBUTE_DIRECTORY)) return removeFile(path);
  if (!(a & FILE_ATTRIBUTE_REPARSE_POINT)) {
    for (const wstring& name : list(path, true)) removeTree(path + L"\\" + name);
    for (const wstring& name : list(path, false)) removeFile(path + L"\\" + name);
  }
  return RemoveDirectoryW(path.c_str()) || !exists(path);
}

void removeEmptyFolder(const wstring& path) {
  // Windows removes a link whatever is behind it: someone who moved the apps to another disk would lose them all.
  const DWORD a = GetFileAttributesW(path.c_str());
  if (a != INVALID_FILE_ATTRIBUTES && !(a & FILE_ATTRIBUTE_REPARSE_POINT)) RemoveDirectoryW(path.c_str());
}

std::vector<wstring> list(const wstring& folder, bool folders) {
  std::vector<wstring> out;
  WIN32_FIND_DATAW found;
  HANDLE search = FindFirstFileW((folder + L"\\*").c_str(), &found);
  if (search == INVALID_HANDLE_VALUE) return out;
  do {
    const wstring name = found.cFileName;
    if (name != L"." && name != L".." && !!(found.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) == folders) out.push_back(name);
  } while (FindNextFileW(search, &found));
  FindClose(search);
  return out;
}
