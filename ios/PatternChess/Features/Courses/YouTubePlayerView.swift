import SwiftUI
import WebKit

/// Drives one embedded clip (the web's `useYouTubePlayer`, IFrame API
/// commands) and reads back where it is. The page stays loaded while the
/// lesson is open, so closing and reopening the clip is instant.
@MainActor
@Observable
final class YouTubeController: NSObject, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
    private(set) var currentTime: Double?
    private(set) var duration: Double?
    private(set) var playing = false
    /// The clip has really played: until then YouTube shows only black, so its still covers the frame.
    private(set) var started = false

    @ObservationIgnored private var web: WKWebView?
    @ObservationIgnored private var loadedKey = ""
    @ObservationIgnored private var ready = false
    /// Asked for before the player was ready (it loads with the panel).
    @ObservationIgnored private var pending: (at: Double, play: Bool)?

    func play() { run("pcPlay()") }
    func pause() { run("pcPause()") }

    /// Jumps to a moment, playing from there unless `play` is false.
    func seek(to seconds: Double, play: Bool = true) {
        currentTime = seconds
        guard ready else { pending = (seconds, play); return }
        run("pcSeek(\(Int(seconds)), \(play))")
    }

    private func run(_ js: String) { web?.evaluateJavaScript(js, completionHandler: nil) }

    /// The player's web view, loaded for a clip. YouTube refuses embeds without
    /// a valid origin, so the page has patternchess.com as its own.
    func view(videoId: String, start: Double?, end: Double?) -> WKWebView {
        let web = self.web ?? make()
        self.web = web
        let key = "\(videoId)|\(start ?? 0)|\(end ?? 0)"
        if loadedKey != key {
            loadedKey = key
            ready = false
            web.loadHTMLString(Self.html(videoId: videoId, start: start, end: end), baseURL: APIConfig.siteURL)
        }
        return web
    }

    private func make() -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        // "Watch the video" and a quote's timestamp play at once.
        config.mediaTypesRequiringUserActionForPlayback = []
        config.allowsPictureInPictureMediaPlayback = true
        config.userContentController.add(WeakHandler(self), name: "pc")
        let web = WKWebView(frame: .zero, configuration: config)
        web.isOpaque = false
        web.backgroundColor = .black
        web.scrollView.isScrollEnabled = false
        web.scrollView.bounces = false
        web.navigationDelegate = self
        web.uiDelegate = self
        web.accessibilityIdentifier = "course-video"
        return web
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let d = message.body as? [String: Any] else { return }
        // YouTube says what's wrong in the player itself: the still comes off.
        if d["error"] != nil { started = true }
        if d["ready"] != nil {
            ready = true
            if let p = pending { seek(to: p.at, play: p.play) }
            pending = nil
            return
        }
        guard pending == nil else { return }
        if let t = d["t"] as? Double { currentTime = t }
        if let n = d["d"] as? Double, n > 0 { duration = n }
        playing = d["p"] as? Bool ?? false
        if playing { started = true }
    }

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
        var player = null, ready = false;
        function post(m) { window.webkit.messageHandlers.pc.postMessage(m); }
        function onYouTubeIframeAPIReady() {
          player = new YT.Player('player', {
            host: 'https://www.youtube-nocookie.com',
            videoId: '\(id)', width: '100%', height: '100%',
            playerVars: { \(vars) },
            events: {
              onReady: function () { ready = true; post({ ready: true }); },
              onStateChange: report,
              onError: function (e) { post({ error: e.data }); }
            }
          });
        }
        function report() {
          if (!ready || !player.getPlayerState) return;
          var s = player.getPlayerState();
          post({ t: player.getCurrentTime() || 0, d: player.getDuration() || 0, p: s === 1 || s === 3 });
        }
        setInterval(function () { if (ready && player.getPlayerState && player.getPlayerState() === 1) report(); }, 500);
        function pcSeek(t, play) {
          if (!ready) return;
          player.seekTo(t, true);
          if (play) player.playVideo(); else player.pauseVideo();
        }
        function pcPlay() { if (ready) player.playVideo(); }
        function pcPause() { if (ready) player.pauseVideo(); }
        </script>
        <script src="https://www.youtube.com/iframe_api"></script>
        </body></html>
        """
    }

    /// WebKit keeps its message handlers: hold the controller weakly.
    private final class WeakHandler: NSObject, WKScriptMessageHandler {
        weak var target: YouTubeController?
        init(_ target: YouTubeController) { self.target = target }
        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            target?.userContentController(controller, didReceive: message)
        }
    }
}

/// A creator's YouTube video, embedded (never downloaded or re-hosted), clipped to `start`…`end`.
struct YouTubePlayerView: UIViewRepresentable {
    var videoId: String
    var start: Double? = nil
    var end: Double? = nil
    var controller: YouTubeController

    func makeUIView(context: Context) -> UIView {
        let box = UIView()
        box.backgroundColor = .black
        attach(box)
        return box
    }

    func updateUIView(_ box: UIView, context: Context) { attach(box) }

    private func attach(_ box: UIView) {
        let web = controller.view(videoId: videoId, start: start, end: end)
        guard web.superview !== box else { return }
        web.frame = box.bounds
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        box.addSubview(web)
    }
}

/// A video's still with a play mark: the lesson's "Watch the video" button (the web's `VideoStill`).
struct VideoStill: View {
    var videoId: String

    var body: some View {
        Color.black
            .aspectRatio(16 / 9, contentMode: .fit)
            .overlay { YouTubeStill(videoId: videoId, qualities: ["mqdefault", "hqdefault"]) }
            .overlay {
                Glyph(.play, size: 11)
                    .foregroundStyle(.white)
                    .frame(width: 20, height: 20)
                    .background(PC.goldDark)
            }
            .clipped()
            .accessibilityHidden(true)
    }
}

/// The lesson's video, in the board's place: the clip, a timeline you can drag
/// (a mark at each moment of the lesson), Play / Pause and "Go to my move".
/// Ports src/components/courses/LessonVideo.tsx.
struct LessonVideoPanel: View {
    var video: LessonPlayerModel.Video
    var controller: YouTubeController
    var marks: [Double]
    /// The moment the board is at.
    var moment: Double?
    @State private var drag: Double?

    var body: some View {
        let lo = video.start ?? 0
        let hi = max(lo + 1, video.end ?? controller.duration ?? marks.last.map { $0 + 30 } ?? lo + 60)
        let now = min(hi, max(lo, drag ?? controller.currentTime ?? lo))
        VStack(alignment: .leading, spacing: 10) {
            YouTubePlayerView(videoId: video.id, start: video.start, end: video.end, controller: controller)
                .aspectRatio(16 / 9, contentMode: .fit)
                .overlay {
                    if !controller.started { VideoStill(videoId: video.id).allowsHitTesting(false) }
                }
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                .layoutPriority(1)
            timeline(lo: lo, hi: hi, now: now)
            HStack(spacing: 8) {
                Button(controller.playing ? "Pause" : "Play") {
                    if controller.playing { controller.pause() } else { controller.play() }
                }
                .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                .accessibilityIdentifier("lesson-video-play")
                if let moment {
                    Button("Go to my move \(YouTube.clock(moment))") { controller.seek(to: moment) }
                        .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                        .accessibilityIdentifier("lesson-video-moment")
                }
            }
        }
        .foregroundStyle(PC.ink)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("lesson-video")
    }

    private func timeline(lo: Double, hi: Double, now: Double) -> some View {
        HStack(spacing: 10) {
            GeometryReader { geo in
                let w = geo.size.width
                let x = { (s: Double) in CGFloat((s - lo) / (hi - lo)) * w }
                ZStack(alignment: .leading) {
                    Rectangle().fill(PC.ink.opacity(0.15)).frame(height: 10)
                    Rectangle().fill(PC.goldDark.opacity(0.6)).frame(width: x(now), height: 10)
                    ForEach(marks.filter { $0 >= lo && $0 <= hi }, id: \.self) { m in
                        Rectangle().fill(PC.ink.opacity(0.5)).frame(width: 2, height: 10).offset(x: x(m) - 1)
                    }
                    Rectangle().fill(PC.action)
                        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                        .frame(width: 14, height: 26)
                        .offset(x: min(w - 14, max(0, x(now) - 7)))
                }
                .frame(maxHeight: .infinity)
                .contentShape(Rectangle())
                .gesture(DragGesture(minimumDistance: 0)
                    .onChanged { drag = lo + Double(min(1, max(0, $0.location.x / w))) * (hi - lo) }
                    .onEnded { _ in
                        if let drag { controller.seek(to: drag) }
                        drag = nil
                    })
            }
            .frame(height: 36)
            .accessibilityElement()
            .accessibilityLabel("Moments in the video")
            .accessibilityValue(YouTube.clock(now))
            .accessibilityAdjustableAction { dir in
                controller.seek(to: min(hi, max(lo, now + (dir == .increment ? 10 : -10))))
            }
            .accessibilityIdentifier("lesson-video-slider")
            Text("\(YouTube.clock(now - lo)) / \(YouTube.clock(hi - lo))")
                .font(PCFont.mono(13, .semibold))
                .monospacedDigit()
                .fixedSize()
                .accessibilityIdentifier("lesson-video-time")
        }
    }
}

/// A watch-only day: the 16:9 clip with a "Watch on YouTube" link under it.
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
        .accessibilityIdentifier("course-video-card")
    }
}
