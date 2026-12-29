// Reads one JSON object strictly and writes strings; enough for app.json, install.json and window.json.
#pragma once
#include <map>
#include "base.h"

struct Json {
  enum Kind { String, Number, Bool, Null, Nested } kind = Null;
  wstring text;       // String
  double number = 0;  // Number, Bool
};
using JsonObject = std::map<wstring, Json>;

// Nothing when the bytes are not exactly one object in UTF-8, or a key comes twice.
std::optional<JsonObject> readObject(std::string_view bytes);
string jsonString(const wstring& text);

wstring textOf(const JsonObject& object, const wchar_t* key);  // empty when missing or no string
std::optional<double> numberOf(const JsonObject& object, const wchar_t* key);
