#include "json.h"
#include <charconv>

namespace {

struct Reader {
  const wstring& s;
  size_t at = 0;
  bool bad = false;

  void space() { while (at < s.size() && (s[at] == L' ' || s[at] == L'\t' || s[at] == L'\n' || s[at] == L'\r')) at++; }
  bool take(wchar_t c) { return at < s.size() && s[at] == c ? (at++, true) : false; }
  bool word(const wchar_t* w) {
    const size_t n = wcslen(w);
    return s.compare(at, n, w) == 0 ? (at += n, true) : false;
  }

  int hex4() {
    int v = 0;
    for (int i = 0; i < 4; i++) {
      const wchar_t c = at < s.size() ? s[at++] : 0;
      const int d = c >= L'0' && c <= L'9' ? c - L'0' : c >= L'a' && c <= L'f' ? c - L'a' + 10 : c >= L'A' && c <= L'F' ? c - L'A' + 10 : -1;
      if (d < 0) return bad = true, 0;
      v = v * 16 + d;
    }
    return v;
  }

  wstring string() {
    wstring out;
    if (!take(L'"')) return bad = true, out;
    while (!bad) {
      if (at >= s.size() || s[at] < 0x20) return bad = true, out;
      const wchar_t c = s[at++];
      if (c == L'"') return out;
      if (c != L'\\') { out += c; continue; }
      const wchar_t e = at < s.size() ? s[at++] : 0;
      switch (e) {
        case L'"': case L'\\': case L'/': out += e; break;
        case L'b': out += L'\b'; break;
        case L'f': out += L'\f'; break;
        case L'n': out += L'\n'; break;
        case L'r': out += L'\r'; break;
        case L't': out += L'\t'; break;
        case L'u': {
          const int v = hex4();
          if (v >= 0xDC00 && v <= 0xDFFF) bad = true;  // half a pair is no character
          out += static_cast<wchar_t>(v);
          if (v >= 0xD800 && v <= 0xDBFF) {
            if (!take(L'\\') || !take(L'u')) return bad = true, out;
            const int low = hex4();
            if (low < 0xDC00 || low > 0xDFFF) bad = true;
            out += static_cast<wchar_t>(low);
          }
          break;
        }
        default: bad = true;
      }
    }
    return out;
  }

  double number() {
    const size_t from = at;
    auto digits = [&] { const size_t a = at; while (at < s.size() && s[at] >= L'0' && s[at] <= L'9') at++; return at > a; };
    take(L'-');
    if (!take(L'0') && !digits()) bad = true;
    if (take(L'.') && !digits()) bad = true;
    if (at < s.size() && (s[at] == L'e' || s[at] == L'E')) {
      at++;
      if (!take(L'+')) take(L'-');
      if (!digits()) bad = true;
    }
    std::string text;
    for (size_t i = from; i < at; i++) text += static_cast<char>(s[i]);
    double v = 0;
    if (!bad && std::from_chars(text.data(), text.data() + text.size(), v).ec != std::errc()) bad = true;
    return v;
  }

  Json value(int depth) {
    Json v;
    space();
    if (depth > 16 || at >= s.size()) return bad = true, v;
    if (s[at] == L'"') { v.kind = Json::String; v.text = string(); }
    else if (s[at] == L'{') { v.kind = Json::Nested; object(depth + 1); }
    else if (take(L'[')) {
      v.kind = Json::Nested;
      space();
      if (!take(L']')) {
        do { value(depth + 1); space(); } while (!bad && take(L','));
        if (!take(L']')) bad = true;
      }
    }
    else if (word(L"true")) { v.kind = Json::Bool; v.number = 1; }
    else if (word(L"false")) v.kind = Json::Bool;
    else if (word(L"null")) v.kind = Json::Null;
    else { v.kind = Json::Number; v.number = number(); }
    return v;
  }

  JsonObject object(int depth) {
    JsonObject out;
    space();
    if (!take(L'{')) return bad = true, out;
    space();
    if (take(L'}')) return out;
    do {
      space();
      const wstring key = string();
      space();
      if (!take(L':')) bad = true;
      const Json v = value(depth);
      if (!bad && !out.emplace(key, v).second) bad = true;
      space();
    } while (!bad && take(L','));
    if (!take(L'}')) bad = true;
    return out;
  }
};

}  // namespace

std::optional<JsonObject> readObject(std::string_view bytes) {
  if (bytes.starts_with("\xEF\xBB\xBF")) bytes.remove_prefix(3);  // Windows' editors put a mark in front
  const auto text = fromUtf8(bytes);
  if (!text) return std::nullopt;
  Reader reader{*text};
  JsonObject out = reader.object(0);
  reader.space();
  if (reader.bad || reader.at != text->size()) return std::nullopt;
  return out;
}

string jsonString(const wstring& text) {
  wstring out = L"\"";
  for (wchar_t c : text) {
    if (c == L'"' || c == L'\\') (out += L'\\') += c;
    else if (c < 0x20) { wchar_t b[8]; swprintf_s(b, L"\\u%04x", c); out += b; }
    else out += c;
  }
  return toUtf8(out + L"\"");
}

wstring textOf(const JsonObject& object, const wchar_t* key) {
  const auto it = object.find(key);
  return it != object.end() && it->second.kind == Json::String ? it->second.text : wstring();
}

std::optional<double> numberOf(const JsonObject& object, const wchar_t* key) {
  const auto it = object.find(key);
  if (it == object.end() || it->second.kind != Json::Number) return std::nullopt;
  return it->second.number;
}
