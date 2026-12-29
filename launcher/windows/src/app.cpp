#include "app.h"
#include <algorithm>
#include <shlwapi.h>
#include <urlmon.h>
#include <wrl/client.h>
#include "json.h"

using Microsoft::WRL::ComPtr;

namespace {

size_t pathStart(const wstring& url) {  // where the path, the query or the fragment begins
  const size_t server = url.find(L"://");
  return std::min(url.size(), url.find_first_of(L"/?#", server == wstring::npos ? 0 : server + 3));
}

// The server part alone: Windows' parser refuses a path such as /100%, which a browser opens.
ComPtr<IUri> parse(const wstring& url) {
  // What the two parsers (Windows' and the browser's) could read differently is refused before either sees it.
  for (wchar_t c : url)
    if (c <= 0x20 || c == 0x7F || c == L'\\') return nullptr;
  ComPtr<IUri> uri;
  if (FAILED(CreateUri(url.substr(0, pathStart(url)).c_str(), Uri_CREATE_CANONICALIZE, 0, &uri))) return nullptr;
  DWORD scheme = 0;
  if (FAILED(uri->GetScheme(&scheme)) || (scheme != URL_SCHEME_HTTP && scheme != URL_SCHEME_HTTPS)) return nullptr;
  BOOL user = FALSE;
  if (FAILED(uri->HasProperty(Uri_PROPERTY_USER_INFO, &user)) || user) return nullptr;
  return uri;
}

wstring host(IUri* uri) {
  BSTR text = nullptr;
  wstring out;
  if (uri->GetHost(&text) == S_OK && text) out = text;
  SysFreeString(text);
  return out;
}

bool isHttps(IUri* uri) {
  DWORD scheme = 0;
  return SUCCEEDED(uri->GetScheme(&scheme)) && scheme == URL_SCHEME_HTTPS;
}

size_t characters(const wstring& text) {  // code points: an emoji counts once
  size_t n = 0;
  for (wchar_t c : text) n += c < 0xDC00 || c > 0xDFFF;
  return n;
}

}  // namespace

wstring originOf(const wstring& url) {
  const auto uri = parse(url);
  if (!uri) return {};
  const wstring name = host(uri.Get());
  DWORD port = 0;
  if (name.empty() || uri->GetPort(&port) != S_OK) return {};
  return (isHttps(uri.Get()) ? L"https://" : L"http://") + name + L":" + std::to_wstring(port);
}

wstring serverOf(const wstring& url) { return url.substr(0, pathStart(url)); }

wstring hostOf(const wstring& url) {
  const auto uri = parse(url);
  return uri ? host(uri.Get()) : wstring();
}

wstring pathOf(const wstring& url) {
  if (!parse(url)) return {};
  const size_t from = pathStart(url);
  const string bytes = toUtf8(url.substr(from, url.find_first_of(L"?#", from) - from));
  string out;
  auto digit = [](char c) { return c >= '0' && c <= '9' ? c - '0' : c >= 'a' && c <= 'f' ? c - 'a' + 10 : c >= 'A' && c <= 'F' ? c - 'A' + 10 : -1; };
  for (size_t i = 0; i < bytes.size(); i++) {
    const int high = i + 2 < bytes.size() && bytes[i] == '%' ? digit(bytes[i + 1]) : -1, low = high >= 0 ? digit(bytes[i + 2]) : -1;
    if (low >= 0) { out += static_cast<char>(high * 16 + low); i += 2; }
    else out += bytes[i];
  }
  const wstring path = fromUtf8(out).value_or(fromUtf8(bytes).value_or(L""));
  return path.empty() ? L"/" : path;
}

wstring withoutFragment(const wstring& url) { return url.substr(0, url.find(L'#')); }

bool validId(const wstring& id) {
  if (id.size() < 10 || id.size() > 32) return false;
  for (wchar_t c : id)
    if (!((c >= L'a' && c <= L'z') || (c >= L'0' && c <= L'9'))) return false;
  return true;
}

bool validIcon(std::string_view ico) {
  auto u = [&](size_t at, int n) { unsigned long long v = 0; for (int i = n; i--;) v = v << 8 | static_cast<unsigned char>(ico[at + i]); return v; };
  if (ico.size() < 22 || u(0, 2) != 0 || u(2, 2) != 1) return false;
  const size_t count = static_cast<size_t>(u(4, 2));
  if (!count || ico.size() < 6 + 16 * count) return false;
  for (size_t i = 0; i < count; i++) {
    const auto bytes = u(6 + 16 * i + 8, 4), at = u(6 + 16 * i + 12, 4);
    if (!bytes || at < 6 + 16 * count || at + bytes > ico.size()) return false;
  }
  return true;
}

App readApp(std::string_view json) {
  const auto object = readObject(json);
  if (!object) throw Failure{L"The app's description (app.json) is damaged."};
  const auto version = numberOf(*object, L"v");
  if (!version) throw Failure{L"The app's description (app.json) names no version."};
  if (*version != 1) throw Failure{L"The app's description (app.json) was made for another version of this program."};

  App app{textOf(*object, L"id"), textOf(*object, L"name"), textOf(*object, L"url"), textOf(*object, L"start")};
  if (!validId(app.id)) throw Failure{L"The app's id must be 10 to 32 of a-z and 0-9."};
  const size_t length = characters(app.name);
  if (!length || length > 80) throw Failure{L"The app's name must have 1 to 80 characters."};
  for (wchar_t c : app.name)
    if (c < 0x20 || (c >= 0x7F && c <= 0x9F)) throw Failure{L"The app's name has a control character."};
  // They would make the name read as another one on the taskbar.
  for (wchar_t c : app.name)
    if ((c >= 0x202A && c <= 0x202E) || (c >= 0x2066 && c <= 0x2069)) throw Failure{L"The app's name changes the direction of its text."};
  if (app.name.front() == L' ' || app.name.back() == L' ') throw Failure{L"The app's name starts or ends with a space."};

  const wstring origin = originOf(app.url);
  if (origin.empty()) throw Failure{L"The app's address is not a web address."};
  if (!origin.starts_with(L"https://")) {
    const wstring name = hostOf(app.url);
    if (name != L"localhost" && name != L"127.0.0.1" && name != L"::1" && name != L"[::1]")
      throw Failure{L"The app's address must start with https://."};
  }
  // Said without the address: it signs in as the person.
  if (object->contains(L"start") && originOf(app.start) != origin) throw Failure{L"The app's sign-in address is not on the app's own server."};
  return app;
}

string writeApp(const App& app) {
  string out = "{\"v\":1,\"id\":" + jsonString(app.id) + ",\"name\":" + jsonString(app.name) + ",\"url\":" + jsonString(app.url);
  if (!app.start.empty()) out += ",\"start\":" + jsonString(app.start);
  return out + "}\n";
}

wstring fileNameOf(const wstring& name, size_t limit) {
  wstring out;
  for (wchar_t c : name) out += c < 0x20 || wcschr(L"<>:\"/\\|?*", c) ? L'-' : c;
  if (out.size() > limit) {
    out.resize(limit);
    if (!out.empty() && out.back() >= 0xD800 && out.back() <= 0xDBFF) out.pop_back();  // no half an emoji
  }
  // CON, NUL, COM1 and so on stay reserved with any ending: "CON.lnk" is the console.
  const wstring stem = out.substr(0, out.find(L'.'));
  wstring upper;
  for (wchar_t c : stem) upper += static_cast<wchar_t>(towupper(c));
  while (!upper.empty() && upper.back() == L' ') upper.pop_back();
  bool reserved = false;
  for (const wchar_t* w : {L"CON", L"PRN", L"AUX", L"NUL", L"CONIN$", L"CONOUT$"}) reserved |= upper == w;
  if (upper.size() == 4 && (upper.starts_with(L"COM") || upper.starts_with(L"LPT"))) reserved |= wcschr(L"0123456789\u00B9\u00B2\u00B3", upper[3]) != nullptr;
  if (reserved) out = stem + L"-" + out.substr(stem.size());
  return out;
}
