import SwiftUI
import WebKit

/// Drives one embedded clip: `seek` jumps to a moment and plays it (the
/// web's `useYouTubePlayer().seek`, IFrame API commands).
@MainActor
final class YouTubeController {
    fileprivate weak var webView: WKWebView?

    func seek(to seconds: Double) {
        webView?.evaluateJavaScript("pcSeek(\(Int(seconds)))", completionHandler: nil)
    }

    func pause() {
        webView?.evaluateJavaScript("pcPause()", completionHandler: nil)
    }
}

/// A creator's YouTube video, embedded (never downloaded or re-hosted), clipped
/// to `start`…`end`. The page is loaded with patternchess.com as its origin:
/// YouTube refuses embeds without a valid origin/referrer.
struct YouTubePlayerView: UIViewRepresentable {
    var videoId: String
    var start: Double? = nil
    var end: Double? = nil
    var controller: YouTubeController

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        var loadedKey = ""

        // Links out of the player (the YouTube logo, "Watch on YouTube") open in the YouTube app or Safari.
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
            if action.navigationType == .linkActivated, let url = action.request.url {
                UIApplication.shared.open(url)
                decisionHandler(.cancel)
                return
            }
            decisionHandler(.allow)
        }

        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                     for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            if let url = action.request.url { UIApplication.shared.open(url) }
            return nil
        }
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        // Tapping a quote's timestamp plays from there.
        config.mediaTypesRequiringUserActionForPlayback = []
        config.allowsPictureInPictureMediaPlayback = true
        let web = WKWebView(frame: .zero, configuration: config)
        web.isOpaque = false
        web.backgroundColor = .black
        web.scrollView.isScrollEnabled = false
        web.scrollView.bounces = false
        web.navigationDelegate = context.coordinator
        web.uiDelegate = context.coordinator
        web.accessibilityIdentifier = "course-video"
        controller.webView = web
        load(web, context.coordinator)
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {
        controller.webView = web
        load(web, context.coordinator)
    }

    static func dismantleUIView(_ web: WKWebView, coordinator: Coordinator) {
        web.evaluateJavaScript("pcPause()", completionHandler: nil)
    }

    private var key: String { "\(videoId)|\(start ?? 0)|\(end ?? 0)" }

    private func load(_ web: WKWebView, _ coordinator: Coordinator) {
        guard coordinator.loadedKey != key else { return }
        coordinator.loadedKey = key
        web.loadHTMLString(Self.html(videoId: videoId, start: start, end: end), baseURL: APIConfig.siteURL)
    }

    static func html(videoId: String, start: Double?, end: Double?) -> String {
        let id = videoId.filter { $0.isLetter || $0.isNumber || $0 == "-" || $0 == "_" }
        var vars = "playsinline: 1, rel: 0, enablejsapi: 1, origin: '\(APIConfig.siteURL.absoluteString)'"
        if let start, start >= 1 { vars += ", start: \(Int(start))" }
        if let end, end >= 1 { vars += ", end: \(Int(end))" }
        return """
        <!doctype html>
        <html><head>
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
        <meta name="referrer" content="strict-origin-when-cross-origin">
        <style>html,body{margin:0;padding:0;height:100%;background:#000;overflow:hidden}#player{position:absolute;inset:0;width:100%;height:100%}</style>
        </head><body>
        <div id="player"></div>
        <script>
        var player = null, ready = false, pending = null;
        function onYouTubeIframeAPIReady() {
          player = new YT.Player('player', {
            host: 'https://www.youtube-nocookie.com',
            videoId: '\(id)', width: '100%', height: '100%',
            playerVars: { \(vars) },
            events: { onReady: function () { ready = true; if (pending !== null) { pcSeek(pending); pending = null; } } }
          });
        }
        function pcSeek(t) {
          if (!ready) { pending = t; return; }
          player.seekTo(t, true);
          player.playVideo();
        }
        function pcPause() { if (ready) player.pauseVideo(); }
        </script>
        <script src="https://www.youtube.com/iframe_api"></script>
        </body></html>
        """
    }
}

/// The 16:9 clip with a "Watch on YouTube" link under it.
struct CourseVideoCard: View {
    var title: String
    var videoId: String
    var start: Double?
    var end: Double?
    var controller: YouTubeController
    @Environment(\.openURL) private var openURL

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).font(PCFont.label)
            YouTubePlayerView(videoId: videoId, start: start, end: end, controller: controller)
                .aspectRatio(16 / 9, contentMode: .fit)
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
            HStack {
                Spacer()
                Button {
                    openURL(YouTube.watchURL(videoId, start: start))
                } label: {
                    GlyphLabel("Watch on YouTube", .play, size: 12)
                        .font(PCFont.mono(13, .semibold))
                }
                .buttonStyle(PCRowButtonStyle())
                .accessibilityIdentifier("course-watch-on-youtube")
            }
        }
        .foregroundStyle(PC.ink)
        .pcCard(padding: 12)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("lesson-video")
    }
}
