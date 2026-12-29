// The rules that need no window: app.json, addresses, names, the trailer, the window's place. Exit 1 and a line for each failure.
#include <cstdio>
#include "app.h"
#include "install.h"
#include "json.h"
#include "placement.h"

static int failures = 0, checks = 0;
static void check(bool ok, const char* what, const string& detail = "") {
  checks++;
  if (!ok) failures++, printf("FAILED %s %s\n", what, detail.c_str());
}
template <class F>
static wstring refusal(F f) {
  try { f(); } catch (const Failure& x) { return x.text; }
  return L"";
}
static string file(const string& more, const string& id = "k3v9x2m4q8", const string& name = "\"Budget\"", const string& url = "\"https://pi.example/at/x\"") {
  return "{\"v\":1,\"id\":\"" + id + "\",\"name\":" + name + ",\"url\":" + url + more + "}";
}
static void refused(const char* what, const string& json) {
  const wstring said = refusal([&] { readApp(json); });
  check(!said.empty(), what, "was taken");
  check(said.find(L"SECRET") == wstring::npos && said.find(L"pi.example") == wstring::npos, what, "quotes the file");
}
static void accepted(const char* what, const string& json) {
  const wstring said = refusal([&] { readApp(json); });
  check(said.empty(), what, toUtf8(said));
}

static void jsonRules() {
  for (const char* bad : {"", "{", "[]", "null", "\"a\"", "{}x", "{\"a\":1,}", "{\"a\" 1}", "{a:1}", "{\"a\":01}", "{\"a\":1.}", "{\"a\":+1}", "{\"a\":.5}", "{\"a\":1e}", "{\"a\":\"\n\"}", "{\"a\":\"\\x\"}",
                          "{\"a\":\"\\u12g4\"}", "{\"a\":\"\\ud800\"}", "{\"a\":\"\\ud800\\u0041\"}", "{\"a\":\"\\udc00\"}", "{\"a\":1,\"a\":2}", "{\"a\":[1,]}", "{\"a\":[1}", "{\"a\":nul}", "{\"a\":\"\xff\"}", "{\"a\":\"\xed\xa0\x80\"}", "{\"a\":1}{}"})
    check(!readObject(bad), "json refused", bad);
  check(!readObject("{\"a\":" + string(40, '[') + string(40, ']') + "}"), "json depth");
  const auto o = readObject("\xEF\xBB\xBF {\"s\":\"a\\u00fc\\\"\\\\\\/\\n\\ud83d\\ude00\",\"n\":-1.5e2,\"t\":true,\"z\":null,\"x\":[1,{\"y\":[]}],\"e\":{}} \r\n");
  check(o && textOf(*o, L"s") == L"a\u00fc\"\\/\n\U0001F600" && numberOf(*o, L"n") == -150 && o->at(L"t").number == 1, "json values");
  check(o && textOf(*o, L"n").empty() && !numberOf(*o, L"s") && textOf(*o, L"none").empty(), "json kinds");
  const wstring odd = L"q\"\\\x01\x1f\u00fc\u6f22\U0001F469\u200D\U0001F4BB";
  const auto back = readObject("{\"a\":" + jsonString(odd) + "}");
  check(back && textOf(*back, L"a") == odd, "json string there and back");
}

static void appRules() {
  accepted("plain", file(""));
  accepted("start", file(",\"start\":\"https://pi.example/_pi-roam/sign-in/desktop-app/#a.SECRET\""));
  accepted("start, port said", file(",\"start\":\"https://PI.example:443/s#SECRET\""));
  accepted("later fields", file(",\"later\":{\"a\":[1,2]}"));
  accepted("id 10", file("", "a123456789"));
  accepted("id 32", file("", string(32, 'a')));
  for (const char* id : {"", "a12345678", "A123456789", "a12345678-", "a1234567/9", "..........", "a12345678 "}) refused("id", file("", id));
  refused("id 33", file("", string(33, 'a')));
  for (const char* v : {"{\"v\":2,\"id\":\"k3v9x2m4q8\",\"name\":\"B\",\"url\":\"https://pi.example/\"}", "{\"v\":\"1\",\"id\":\"k3v9x2m4q8\",\"name\":\"B\",\"url\":\"https://pi.example/\"}", "{\"id\":\"k3v9x2m4q8\",\"name\":\"B\",\"url\":\"https://pi.example/\"}"}) refused("version", v);

  string many, emoji;
  for (int i = 0; i < 80; i++) many += "x", emoji += "\xF0\x9F\x98\x80";
  accepted("name 80", file("", "k3v9x2m4q8", "\"" + many + "\""));
  refused("name 81", file("", "k3v9x2m4q8", "\"" + many + "x\""));
  accepted("name 80 emoji", file("", "k3v9x2m4q8", "\"" + emoji + "\""));
  refused("name 81 emoji", file("", "k3v9x2m4q8", "\"" + emoji + "\xF0\x9F\x98\x80\""));
  accepted("name joined emoji", file("", "k3v9x2m4q8", "\"\\ud83d\\udc69\\u200d\\ud83d\\udcbb\""));
  for (const char* name : {"\"\"", "1", "null", "\"a\\u0000b\"", "\"a\\nb\"", "\"a\\u007fb\"", "\"a\\u0085b\"", "\"a\\u202egpj.exe\"", "\"a\\u2067b\"", "\" a\"", "\"a \"", "\" \""}) refused("name", file("", "k3v9x2m4q8", name));

  for (const char* url : {"\"https://pi.example\"", "\"https://pi.example:8443/a?b=c&d#e\"", "\"http://localhost:3000/\"", "\"http://127.0.0.1/\"", "\"http://[::1]:80/a\"", "\"https://b\\u00fccher.example/\"", "\"HTTPS://PI.example/\""})
    accepted(url, file("", "k3v9x2m4q8", "\"B\"", url));
  for (const char* url : {"\"\"", "5", "\"http://pi.example/\"", "\"http://localhost.pi.example/\"", "\"http://127.0.0.1.pi.example/\"", "\"http://127.0.0.2/\"", "\"ftp://pi.example/\"", "\"file:///C:/Windows/win.ini\"", "\"javascript:alert(1)\"",
                          "\"https://\"", "\"/a\"", "\"pi.example\"", "\"https://localhost@pi.example/\"", "\"http://localhost\\\\@pi.example/\"", "\"https://a:b@pi.example/\"", "\"https://pi.example/a b\"", "\"https://pi.example/\\u0000\"", "\" https://pi.example/\"", "\"https:\\\\\\\\pi.example\""})
    refused(url, file("", "k3v9x2m4q8", "\"B\"", url));
  for (const char* start : {"\"https://other.example/#SECRET\"", "\"http://pi.example/#SECRET\"", "\"https://pi.example:444/#SECRET\"", "\"https://pi.example@other.example/#SECRET\"", "\"SECRET\"", "\"\"", "7", "\"javascript:SECRET\""})
    refused("start elsewhere", file(string(",\"start\":") + start));

  App app = readApp(file(",\"start\":\"https://pi.example/s#SECRET\"", "k3v9x2m4q8", "\"\\\"B\\u00fc\\\" \\ud83d\\ude00\""));
  check(readApp(writeApp(app)) == app, "written and read");
  app.start.clear();
  check(writeApp(app).find("start") == string::npos, "no start written");
}

static void addresses() {
  check(originOf(L"https://Pi.Example/a#b") == L"https://pi.example:443", "origin");
  check(originOf(L"https://xn--bcher-kva.example/") == originOf(L"https://b\u00fccher.example/"), "origin punycode");
  check(originOf(L"http://pi.example/") != originOf(L"https://pi.example/"), "origin scheme");
  check(originOf(L"https://pi.example/100%?a=%zz") == L"https://pi.example:443", "origin with a stray %");
  check(originOf(L"https://pi.example?x@y") == L"https://pi.example:443" && originOf(L"https://pi.example#@other") == L"https://pi.example:443", "origin ends at ? and #");
  check(originOf(L"about:blank").empty() && originOf(L"blob:https://pi.example/x").empty() && originOf(L"data:text/html,x").empty() && originOf(L"mailto:a@b.c").empty(), "origin of others");
  check(pathOf(L"https://a/at/w/%C3%BC%20x?y#z") == L"/at/w/\u00fc x" && pathOf(L"https://a/at/w/\u00fc%20x") == L"/at/w/\u00fc x", "path decoded", toUtf8(pathOf(L"https://a/at/w/\u00fc%20x")));
  check(pathOf(L"https://a") == L"/" && pathOf(L"https://a/%zz") == L"/%zz" && pathOf(L"https://a/x/") != pathOf(L"https://a/x"), "path plain", toUtf8(pathOf(L"https://a") + L" " + pathOf(L"https://a/%zz")));
  check(withoutFragment(L"https://a/b?c#d#e") == L"https://a/b?c" && withoutFragment(L"https://a") == L"https://a", "fragment");
}

static void names() {
  const std::pair<const wchar_t*, const wchar_t*> table[] = {{L"Budget", L"Budget"}, {L"a<b>c:d\"e/f\\g|h?i*j", L"a-b-c-d-e-f-g-h-i-j"}, {L"CON", L"CON-"}, {L"con", L"con-"}, {L"nul.txt", L"nul-.txt"}, {L"COM1", L"COM1-"}, {L"LPT\u00B9", L"LPT\u00B9-"},
    {L"COM10", L"COM10"}, {L"CONSOLE", L"CONSOLE"}, {L"CONIN$", L"CONIN$-"}, {L"a.", L"a."}, {L"...", L"..."}, {L"\u6f22\u5b57", L"\u6f22\u5b57"}, {L"AUX .x", L"AUX -.x"}};
  for (const auto& [name, want] : table) check(fileNameOf(name, 200) == want, "file name", toUtf8(fileNameOf(name, 200)));
  check(fileNameOf(wstring(300, L'x'), 100).size() == 100, "file name cut");
  check(fileNameOf(L"ab\U0001F600", 3) == L"ab", "no half emoji");
}

static string u32(size_t v) { return {static_cast<char>(v), static_cast<char>(v >> 8), static_cast<char>(v >> 16), static_cast<char>(v >> 24)}; }
static void trailers() {
  string icon("\0\0\1\0\1\0\1\1\0\0\1\0\x20\0\4\0\0\0\x16\0\0\0pixl", 26);
  check(validIcon(icon), "icon");
  check(!validIcon(icon.substr(0, 25)) && !validIcon("") && !validIcon("GIF89a" + icon) && !validIcon(string(22, '\0')), "icon refused");
  const string program = "MZ" + string(500, 'p'), json = file("");
  auto with = [&](const string& p, const string& j, const string& i, size_t jl, size_t il) { return p + j + i + u32(jl) + u32(il) + "PIAPP001"; };
  const Self good = splitProgram(with(program, json, icon, json.size(), icon.size()));
  check(good.program == program && good.carried && good.carried->app.name == L"Budget" && good.carried->icon == icon, "trailer");
  const Self none = splitProgram(program);
  check(none.program == program && !none.carried, "no trailer");
  check(!splitProgram(with(program, json, icon, json.size(), icon.size()).substr(0, program.size() + 40)).carried, "cut off: no trailer");
  const string whole = with(program, json, icon, json.size(), icon.size());
  auto bad = [&](const char* what, const string& bytes) { check(!refusal([&] { splitProgram(bytes); }).empty(), what, "was taken"); };
  bad("json length 0", with(program, "", icon, 0, icon.size()));
  bad("icon length 0", with(program, json, "", json.size(), 0));
  bad("json length too large", with(program, json, icon, 0xFFFFFFFF, icon.size()));
  bad("both lengths wrap around", with(program, json, icon, 0x80000000, 0x80000000));
  bad("icon length too large", with(program, json, icon, json.size(), program.size() + icon.size() + 1));
  bad("whole file taken", with("", program, icon, program.size(), icon.size()));
  bad("lengths off by one", with(program, json, icon, json.size() + 1, icon.size()));
  bad("lengths swapped", with(program, json, icon, icon.size(), json.size()));
  bad("icon damaged", with(program, json, string(26, 'x'), json.size(), 26));
  bad("json damaged", with(program, string(json.size(), '{'), icon, json.size(), icon.size()));
  bad("a trailer under a trailer", with(whole, json, icon, json.size(), icon.size()));
  bad("only a trailer", with("", json, icon, json.size(), icon.size()));
  bad("magic alone", "PIAPP001");
}

static void placements() {
  const std::vector<RECT> two = {{0, 0, 1920, 1040}, {1920, 0, 3840, 1080}};
  auto same = [](RECT a, RECT b) { return EqualRect(&a, &b) != 0; };
  auto inside = [&](RECT r) { for (const RECT& s : two) if (r.left >= s.left && r.right <= s.right && r.top >= s.top && r.bottom <= s.bottom) return true; return false; };
  for (RECT keep : {RECT{100, 100, 900, 700}, RECT{2000, 50, 3000, 900}, RECT{-300, 10, 600, 500}, RECT{1500, 300, 2300, 900}, RECT{-8, -8, 1928, 1048}}) check(same(onScreen(keep, two), keep), "placement kept");
  for (RECT lost : {RECT{5000, 100, 5800, 700}, RECT{-2000, -2000, -1200, -1400}, RECT{100, -500, 900, 100}, RECT{100, 1030, 900, 1700}, RECT{-790, 10, 10, 500}, RECT{0, 0, 9000, 9000}}) check(inside(onScreen(lost, two)), "placement corrected");
  check(same(onScreen({1, 2, 3, 4}, {}), {1, 2, 3, 4}), "no screens");
  const auto p = readPlacement(writePlacement({{-5, 7, 795, 607}, true}));
  check(p && same(p->at, {-5, 7, 795, 607}) && p->maximized, "placement there and back");
  for (const char* bad : {"", "{}", "{\"v\":1}", "{\"v\":1,\"x\":0,\"y\":0,\"w\":5,\"h\":500}", "{\"v\":1,\"x\":1e300,\"y\":0,\"w\":500,\"h\":500}", "{\"v\":1,\"x\":\"0\",\"y\":0,\"w\":500,\"h\":500}", "{\"v\":2,\"x\":0,\"y\":0,\"w\":500,\"h\":500}"}) check(!readPlacement(bad), "placement refused", bad);
}

int main() {
  check(sha256("abc") == L"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", "sha256");
  jsonRules();
  appRules();
  addresses();
  names();
  trailers();
  placements();
  printf("%d checks, %d failed\n", checks, failures);
  return failures ? 1 : 0;
}
