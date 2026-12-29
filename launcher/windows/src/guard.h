// Keeps a web view's top page on one origin, without a single request elsewhere.
#pragma once
#include <functional>
#include "WebView2.h"
#include "app.h"

wstring taken(LPWSTR text);  // WebView2 hands strings over to be freed

// `own` is told of each navigation on the origin, `elsewhere` of each that was stopped. Redirects count as well.
void keepOn(const wstring& origin, ICoreWebView2Environment* environment, ICoreWebView2* view, std::function<void(ICoreWebView2NavigationStartingEventArgs*, const wstring&)> own,
            std::function<void(const wstring&)> elsewhere);
