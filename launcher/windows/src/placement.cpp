#include "placement.h"
#include <algorithm>
#include <cmath>
#include "json.h"

std::optional<Placement> readPlacement(std::string_view json) {
  const auto object = readObject(json);
  if (!object || numberOf(*object, L"v") != 1) return std::nullopt;
  long v[4];
  int i = 0;
  for (const wchar_t* key : {L"x", L"y", L"w", L"h"}) {
    const auto n = numberOf(*object, key);
    if (!n || std::abs(*n) > 100000) return std::nullopt;
    v[i++] = static_cast<long>(*n);
  }
  if (v[2] < 100 || v[3] < 100) return std::nullopt;
  const auto max = object->find(L"maximized");
  return Placement{{v[0], v[1], v[0] + v[2], v[1] + v[3]}, max != object->end() && max->second.kind == Json::Bool && max->second.number == 1, textOf(*object, L"folder")};
}

string writePlacement(const Placement& p) {
  auto n = [](long v) { return std::to_string(v); };
  return "{\"v\":1,\"x\":" + n(p.at.left) + ",\"y\":" + n(p.at.top) + ",\"w\":" + n(p.at.right - p.at.left) + ",\"h\":" + n(p.at.bottom - p.at.top) +
         ",\"maximized\":" + (p.maximized ? "true" : "false") + (p.folder.empty() ? "" : ",\"folder\":" + jsonString(p.folder)) + "}\n";
}

RECT onScreen(RECT at, const std::vector<RECT>& screens) {
  if (screens.empty()) return at;
  const RECT* best = nullptr;
  long most = 0;
  for (const RECT& s : screens) {
    const long w = std::min(at.right, s.right) - std::max(at.left, s.left), h = std::min(at.bottom, s.bottom) - std::max(at.top, s.top);
    if (w > 0 && h > 0 && w * static_cast<long long>(h) > most) most = static_cast<long>(std::min<long long>(w * static_cast<long long>(h), LONG_MAX)), best = &s;
  }
  // Enough of the title bar to drag it by. A window that hangs out at a side a person put it to stays there.
  if (best && at.top >= best->top - 8 && at.top <= best->bottom - 40 && std::min(at.right, best->right) - std::max(at.left, best->left) >= 160 &&
      at.right - at.left <= best->right - best->left + 32 && at.bottom - at.top <= best->bottom - best->top + 32) return at;
  const RECT& s = best ? *best : screens[0];
  const long w = std::min(at.right - at.left, s.right - s.left), h = std::min(at.bottom - at.top, s.bottom - s.top);
  const long x = std::clamp(at.left, s.left, s.right - w), y = std::clamp(at.top, s.top, s.bottom - h);
  return {x, y, x + w, y + h};
}

std::vector<RECT> workAreas() {
  std::vector<RECT> out;
  EnumDisplayMonitors(nullptr, nullptr, [](HMONITOR monitor, HDC, LPRECT, LPARAM to) -> BOOL {
    auto& areas = *reinterpret_cast<std::vector<RECT>*>(to);
    MONITORINFO info = {sizeof info};
    if (GetMonitorInfoW(monitor, &info)) areas.insert(info.dwFlags & MONITORINFOF_PRIMARY ? areas.begin() : areas.end(), info.rcWork);
    return TRUE;
  }, reinterpret_cast<LPARAM>(&out));
  return out;
}
