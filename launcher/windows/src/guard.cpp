#include "guard.h"
#include <wrl.h>
#include <memory>

using Microsoft::WRL::Callback;
using Microsoft::WRL::ComPtr;

wstring taken(LPWSTR text) {
  const wstring out = text ? text : L"";
  CoTaskMemFree(text);
  return out;
}

void keepOn(const wstring& origin, ICoreWebView2Environment* environment, ICoreWebView2* view, std::function<void(ICoreWebView2NavigationStartingEventArgs*, const wstring&)> own,
            std::function<void(const wstring&)> elsewhere) {
  const auto stopped = std::make_shared<wstring>();  // the cancelled navigation whose request is still to come
  // Raised for the top page only, before each request of a navigation, redirects included.
  view->add_NavigationStarting(Callback<ICoreWebView2NavigationStartingEventHandler>([=](ICoreWebView2*, ICoreWebView2NavigationStartingEventArgs* args) -> HRESULT {
    LPWSTR text = nullptr;
    args->get_Uri(&text);
    const wstring address = taken(text);
    if (originOf(address) == origin) return own(args, address), S_OK;
    args->put_Cancel(TRUE);
    *stopped = withoutFragment(address);
    elsewhere(address);
    return S_OK;
  }).Get(), nullptr);
  // Cancelling does not keep the browser from sending the request, and the person's own browser asks for the same address:
  // a link that works once would be used up. So the cancelled one is answered here, before it leaves.
  view->AddWebResourceRequestedFilter(L"*", COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT);
  const ComPtr<ICoreWebView2Environment> makes = environment;
  view->add_WebResourceRequested(Callback<ICoreWebView2WebResourceRequestedEventHandler>([=](ICoreWebView2*, ICoreWebView2WebResourceRequestedEventArgs* args) -> HRESULT {
    if (stopped->empty()) return S_OK;
    ComPtr<ICoreWebView2WebResourceRequest> request;
    ComPtr<ICoreWebView2WebResourceResponse> nothing;
    LPWSTR text = nullptr;
    if (FAILED(args->get_Request(&request)) || FAILED(request->get_Uri(&text)) || withoutFragment(taken(text)) != *stopped) return S_OK;
    stopped->clear();
    if (SUCCEEDED(makes->CreateWebResourceResponse(nullptr, 204, L"No Content", L"", &nothing))) args->put_Response(nothing.Get());
    return S_OK;
  }).Get(), nullptr);
}
