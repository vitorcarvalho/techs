import SwiftUI
import WebKit

struct WebShellView: UIViewRepresentable {
    @ObservedObject var model: WebShellModel

    func makeCoordinator() -> Coordinator { Coordinator(model: model) }

    func makeUIView(context: Context) -> WKWebView {
        let coordinator = context.coordinator
        try? coordinator.startServer()
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.allowsPictureInPictureMediaPlayback = true
        config.defaultWebpagePreferences.allowsContentJavaScript = true
        let user = WKUserContentController()
        user.addUserScript(WKUserScript(source: Self.bridgeJS, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        user.add(coordinator, name: "bin")
        config.userContentController = user
        let view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = coordinator
        view.uiDelegate = coordinator
        view.allowsBackForwardNavigationGestures = true
        view.scrollView.contentInsetAdjustmentBehavior = .never
        if #available(iOS 16.4, *) { view.isInspectable = true }
        coordinator.webView = view
        if let url = coordinator.origin?.appendingPathComponent("index.html") {
            view.load(URLRequest(url: url))
        }
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {
        guard let path = model.pathRequest, let origin = context.coordinator.origin else { return }
        model.pathRequest = nil
        view.load(URLRequest(url: origin.appendingPathComponent(path)))
    }

    static let bridgeJS = """
    window.BinNative = {
      platform: 'ios',
      isNativePlatform: function () { return true; }
    };
    window.Capacitor = { isNativePlatform: function () { return true; } };
    if (navigator.share) {
      navigator.share = function (data) {
        window.webkit.messageHandlers.bin.postMessage({ type: 'share', url: String(data && data.url || location.href), title: String(data && data.title || document.title) });
        return Promise.resolve();
      };
    }
    """

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
        let model: WebShellModel
        var server: LocalSiteServer?
        weak var webView: WKWebView?

        init(model: WebShellModel) { self.model = model }

        var origin: URL? { server.flatMap { $0.port == 0 ? nil : $0.origin } }

        func startServer() throws {
            guard server == nil else { return }
            guard let root = Bundle.main.url(forResource: "www", withExtension: nil) else {
                throw CocoaError(.fileNoSuchFile)
            }
            let s = LocalSiteServer(root: root)
            try s.start()
            server = s
        }

        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
            guard let body = message.body as? [String: Any], body["type"] as? String == "share" else { return }
            if let url = URL(string: body["url"] as? String ?? "") {
                Task { @MainActor in model.shareURL = url }
            }
        }

        func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = navigationAction.request.url else { return decisionHandler(.allow) }
            if url.host == "127.0.0.1" || url.host == "localhost" {
                decisionHandler(.allow)
                return
            }
            if url.scheme == "http" || url.scheme == "https" {
                UIApplication.shared.open(url)
                decisionHandler(.cancel)
                return
            }
            decisionHandler(.allow)
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            if let url = webView.url { Task { @MainActor in model.shareURL = url } }
        }

        func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
            decisionHandler(.grant)
        }

        @available(iOS 16.4, *)
        func webView(_ webView: WKWebView, requestGeolocationPermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
            decisionHandler(.grant)
        }
    }
}
