import SwiftUI

@main
struct PatternChessApp: App {
    @State private var auth = AuthStore()

    init() {
        Analytics.setup()
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(auth)
                .tint(PC.accent)
                .task { await auth.restore() }
        }
    }
}

struct RootView: View {
    @Environment(AuthStore.self) private var auth
    @AppStorage("pc:appearance") private var appearance: AppearanceSetting = .system
    @State private var look = LookModel.shared
    /// Shared by guest mode and the signed-in shell, so signing in from an
    /// account wall lands on the same tab.
    @State private var router = AppRouter()
    @State private var settled = false

    var body: some View {
        #if DEBUG
        if let fixture = DebugLaunch.fixture {
            TodayFixtureRoot(mode: fixture).environment(router)
        } else if DebugLaunch.gallery {
            GalleryView()
        } else if DebugLaunch.drillFixture {
            DrillFixtureView()
        } else if EndgamesFixture.active {
            EndgamesFixtureRoot()
        } else {
            root
        }
        #else
        root
        #endif
    }

    private var root: some View {
        Group {
            switch auth.phase {
            case .loading:
                SplashView()
            case .signedOut:
                // Signed out: the welcome screen, then a username (train your
                // own blunders as a guest). "Just play a bot" opens the tab shell,
                // with account walls on everything that needs your games.
                if router.browseBots { GuestRoot() } else { StartFlow() }
            case .offline:
                VStack(spacing: 0) {
                    PCErrorState(title: "Can't reach PatternChess", error: URLError(.notConnectedToInternet)) {
                        Task { await auth.retrySession() }
                    }
                    Button("Sign out") { Task { await auth.signOut() } }
                        .buttonStyle(.pcSecondary)
                        .padding(20)
                }
                .pcScreen()
            case .signedIn:
                // A new user (a guest who signed up, an account switch) gets a
                // fresh root: its own AppModel, sync and onboarding state.
                SignedInRoot().id(auth.user?.id)
            }
        }
        .environment(router)
        // Not on the first screen: the window is still laying out then, and the
        // animation would slide everything in from the corner.
        .animation(settled ? .easeInOut(duration: 0.2) : nil, value: auth.phase)
        .task {
            try? await Task.sleep(for: .seconds(1))
            settled = true
        }
        .onChange(of: auth.user) { old, new in
            // A guest signed up (the merge moved their games and positions):
            // land back in training on the real account.
            if old?.isGuest == true, let new, !new.isGuest {
                router.showSignIn = false
                router.guestStart = nil
                router.resumeTraining = true
            }
        }
        .onChange(of: auth.phase) { _, phase in
            switch phase {
            case .signedIn:
                // Keep the tab; drop guest-only sheets and games.
                router.showSignIn = false
                router.signInReason = nil
                router.botGame = nil
            case .signedOut:
                router = AppRouter()
                // Guests get the default look (a signed-in theme came from the profile).
                LookModel.shared.apply(theme: DebugLaunch.theme, pieceSet: nil)
            case .loading, .offline:
                break
            }
        }
        // A themed page (anything but Default) sets its own light or dark.
        // Set on the window, so sheets and covers follow and "System" really
        // goes back to the system (`.preferredColorScheme(nil)` doesn't undo
        // an earlier dark in an open sheet).
        .background(WindowStyleSetter(scheme: look.forcedScheme ?? appearance.scheme))
    }
}

/// Sets the hosting window's `overrideUserInterfaceStyle` (nil = follow the system).
struct WindowStyleSetter: UIViewRepresentable {
    var scheme: ColorScheme?

    func makeUIView(context: Context) -> StyleView { StyleView() }

    func updateUIView(_ view: StyleView, context: Context) {
        view.style = scheme.map { $0 == .dark ? .dark : .light } ?? .unspecified
    }

    final class StyleView: UIView {
        var style: UIUserInterfaceStyle = .unspecified { didSet { apply() } }

        override func didMoveToWindow() {
            super.didMoveToWindow()
            apply()
        }

        private func apply() {
            guard let window, window.overrideUserInterfaceStyle != style else { return }
            window.overrideUserInterfaceStyle = style
        }
    }
}

/// Debug-only launch hooks for simulator screenshots and UI tests (launch
/// environment, `SIMCTL_CHILD_…` / `TEST_RUNNER_…`): `PC_DEBUG_THEME=<id>`
/// shows a theme without writing it to the profile, `PC_DEBUG_TAB=<tab>`
/// opens a tab, `PC_DEBUG_SHEET=account|drill|signin|paywall|endgames|courses|gallery|drillfixture`
/// opens a screen (`courses`, with `PC_DEBUG_COURSE=<slug>[/<day>]` for a
/// course or one of its days), `PC_DEBUG_SYNC_INTERVAL=<seconds>` shortens
/// the foreground auto-sync gap, and
/// `PC_RESET_SESSION=1` forgets the saved session (start signed out).
/// Release builds ignore all of it.
enum DebugLaunch {
    #if DEBUG
    static var env: [String: String] { ProcessInfo.processInfo.environment }
    static var theme: String? { env["PC_DEBUG_THEME"] }
    /// `PC_SKIP_TOURS=1`: Today's first-visit tour stays away.
    static var skipsTours: Bool { env["PC_SKIP_TOURS"] == "1" || fixture != nil }
    static var gallery: Bool { env["PC_DEBUG_SHEET"] == "gallery" }
    /// `PC_DEBUG_SHEET=drillfixture`: the drill on seeded positions, no account (`DrillFixture`).
    static var drillFixture: Bool { env["PC_DEBUG_SHEET"] == "drillfixture" }
    static var resetSession: Bool { env["PC_RESET_SESSION"] == "1" }
    /// `PC_DEBUG_FIXTURE=today|today-done|today-change|reward|rewards`:
    /// Today on made-up data, no backend needed.
    static var fixture: String? { env["PC_DEBUG_FIXTURE"] }
    /// `PC_DEBUG_ROW=tactics|openings|endgames|winning|time|progress|tournaments`: that row of Today starts open and in view (`recommended` only scrolls there).
    static var todayRow: String? { env["PC_DEBUG_ROW"] }
    static var syncInterval: TimeInterval? { env["PC_DEBUG_SYNC_INTERVAL"].flatMap(TimeInterval.init) }
    #else
    static let theme: String? = nil
    static let skipsTours = false
    static let resetSession = false
    static let syncInterval: TimeInterval? = nil
    #endif

    @MainActor
    static func openScreens(_ router: AppRouter) {
        #if DEBUG
        if let tab = env["PC_DEBUG_TAB"].flatMap(AppTab.init(rawValue:)) { router.tab = tab }
        switch env["PC_DEBUG_SHEET"] {
        case "account": router.showAccount = true
        case "drill": router.drill = AppRouter.DrillRequest(focus: .practiceAhead)
        case "signin": router.askToSignIn()
        case "paywall": router.paywall = .general
        case "endgames": router.openEndgames()
        case "journey": router.openJourney(JourneyTab(rawValue: env["PC_DEBUG_JOURNEY"] ?? "") ?? .map)
        case "openings": router.openOpenings(env["PC_DEBUG_OPENING"])
        case "courses":
            let parts = (env["PC_DEBUG_COURSE"] ?? "").split(separator: "/").map(String.init)
            router.openCourses(slug: parts.first, day: parts.count > 1 ? Int(parts[1]) : nil)
        default: break
        }
        #endif
    }
}

/// Launch: carries on from the launch screen's mark, drawing the knight's path
/// and settling the name in under it. Once per launch: later waits show it finished.
struct SplashView: View {
    @MainActor private static var played = false
    /// 4 is what the launch screen shows (LaunchMark): the path draws itself from there.
    @State private var step = SplashView.played ? 5 : 4
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        // Centred on the whole screen, where iOS puts the launch image.
        AnimatedBrandMark(step: step, size: 120)
            .overlay(alignment: .top) {
                (Text("Pattern").foregroundColor(PC.ink) + Text("Chess").italic().foregroundColor(PC.goldLight))
                    .font(.custom("Georgia", size: 30))
                    .fixedSize()
                    .opacity(step >= 5 ? 1 : 0)
                    .offset(y: step >= 5 ? 142 : 150)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .ignoresSafeArea()
            .pcScreen()
            .task {
                guard !Self.played else { return }
                Self.played = true
                if reduceMotion { step = 5; return }
                try? await Task.sleep(for: .milliseconds(80))
                withAnimation(.easeOut(duration: 0.45)) { step = 5 }
            }
    }
}

/// The BrandMark (src/components/BrandLogo.tsx, the bundled `brand-mark`)
/// drawn in SwiftUI so each part can animate: the 120-unit viewBox shifted by
/// translate(20, 0); four flat gold squares drop in (top, middle, bottom,
/// left), the thin ink grid lines and the start dot follow, then the knight's
/// dashed trajectory draws itself to the end dot.
struct AnimatedBrandMark: View {
    var step: Int
    var size: CGFloat = 110

    var body: some View {
        let u = size / 120
        ZStack(alignment: .topLeading) {
            square(x: 40, y: 0, gold: PC.goldLight, visible: step >= 1, u: u)
            square(x: 40, y: 40, gold: PC.goldDark, visible: step >= 2, u: u)
            square(x: 40, y: 80, gold: PC.goldLight, visible: step >= 3, u: u)
            square(x: 0, y: 80, gold: PC.goldDark, visible: step >= 4, u: u)
            // M 0 80 L 80 80 M 40 0 L 40 120 M 40 40 L 80 40, stroke 1.5
            Path { p in
                p.move(to: pt(0, 80, u)); p.addLine(to: pt(80, 80, u))
                p.move(to: pt(40, 0, u)); p.addLine(to: pt(40, 120, u))
                p.move(to: pt(40, 40, u)); p.addLine(to: pt(80, 40, u))
            }
            .stroke(PC.ink, lineWidth: 1.5 * u)
            .opacity(step >= 4 ? 1 : 0)
            // M 20 100 Q 20 50 60 20, stroke 2, dash 3 4, opacity 0.75
            Path { p in
                p.move(to: pt(20, 100, u))
                p.addQuadCurve(to: pt(60, 20, u), control: pt(20, 50, u))
            }
            .trim(from: 0, to: step >= 5 ? 1 : 0)
            .stroke(PC.ink, style: StrokeStyle(lineWidth: 2 * u, dash: [3 * u, 4 * u]))
            .opacity(0.75)
            dot(20, 100, u).opacity(step >= 4 ? 1 : 0)
            dot(60, 20, u).opacity(step >= 5 ? 1 : 0)
        }
        .frame(width: size, height: size, alignment: .topLeading)
        .accessibilityElement()
        .accessibilityLabel("PatternChess")
    }

    /// A point in the mark's own units, after translate(20, 0).
    private func pt(_ x: CGFloat, _ y: CGFloat, _ u: CGFloat) -> CGPoint {
        CGPoint(x: (x + 20) * u, y: y * u)
    }

    private func dot(_ x: CGFloat, _ y: CGFloat, _ u: CGFloat) -> some View {
        Circle().fill(PC.ink).frame(width: 8 * u, height: 8 * u).position(pt(x, y, u))
    }

    private func square(x: CGFloat, y: CGFloat, gold: Color, visible: Bool, u: CGFloat) -> some View {
        Rectangle()
            .fill(gold)
            .frame(width: 40 * u, height: 40 * u)
            .offset(x: (x + 20) * u, y: visible ? y * u : y * u - 30 * u)
            .opacity(visible ? 1 : 0)
            .scaleEffect(visible ? 1 : 0.6)
    }
}
