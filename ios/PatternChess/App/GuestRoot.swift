import SwiftUI

/// Signed out, after "Just play a bot" on GuestStartView: the tab shell, no
/// account. Play works (the first two
/// villains run on the phone through Maia, nothing is recorded); Today,
/// Train, Insights and Games show an account wall that opens the sign-in
/// sheet. No RPC fires here (`AppModel(signedOut:)` and RPCClient both refuse).
struct GuestRoot: View {
    @Environment(AuthStore.self) private var auth
    @Environment(AppRouter.self) private var router
    @State private var app = AppModel(signedOut: true)

    var body: some View {
        @Bindable var router = router
        MainTabs(selection: $router.tab) { tab in
            switch tab {
            case .play: AnyView(NavigationStack { BotLadderView() })
            default: AnyView(NavigationStack { AccountWallView(tab: tab) })
            }
        }
        .id(LookModel.shared.key)
        .environment(app)
        .task { DebugLaunch.openScreens(router) }
        .fullScreenCover(item: $router.botGame) { request in
            if let bot = BotRoster.shared.bot(request.botId) {
                BotGameView(bot: bot)
                    .environment(app)
                    .environment(router)
                    .environment(auth)
            }
        }
        .sheet(isPresented: $router.showSignIn, onDismiss: { router.signInReason = nil }) {
            SignInSheet(reason: router.signInReason)
                .environment(auth)
        }
    }
}

/// The sign-in screen as a sheet (from an account wall, the top bar or a
/// locked villain). Signing in swaps the whole root, which closes it.
struct SignInSheet: View {
    var reason: String?
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: "Sign in", leading: .close) { dismiss() }
            SignInView(reason: reason, showsHero: false)
        }
        .pcScreen()
    }
}

/// What a guest sees on a tab that needs an account: what the screen does
/// with your own games, a sample of it, and a free sign-up.
struct AccountWallView: View {
    let tab: AppTab
    @Environment(AppRouter.self) private var router

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                TopBar(title: tab.title)
                VStack(alignment: .leading, spacing: 16) {
                    Text(copy.headline)
                        .font(PCFont.headingXL)
                        .fixedSize(horizontal: false, vertical: true)
                    Text(copy.body)
                        .font(PCFont.body)
                        .fixedSize(horizontal: false, vertical: true)
                    preview
                    Button {
                        // Back to the username screen: train your own blunders first.
                        router.browseBots = false
                    } label: {
                        Text("Find my blunders")
                    }
                    .buttonStyle(.pcPrimary)
                    .accessibilityIdentifier("wall-sign-up")
                    Button("I already have an account") { router.askToSignIn() }
                        .buttonStyle(.pcSecondary)
                        .accessibilityIdentifier("wall-sign-in")
                }
                .foregroundStyle(PC.ink)
                .pcCard()
                .accessibilityElement(children: .contain)
                .accessibilityIdentifier("account-wall-\(tab.rawValue)")

                playNow
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
        }
        .pcScreen()
        .toolbar(.hidden, for: .navigationBar)
    }

    /// No account needed for the bots: the way in for a curious guest.
    private var playNow: some View {
        Button { router.tab = .play } label: {
            HStack(spacing: 12) {
                Image("portrait-bishopman-smug")
                    .resizable()
                    .frame(width: 52, height: 52)
                    .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                VStack(alignment: .leading, spacing: 3) {
                    Text("Play a villain now").font(PCFont.headingMD)
                    Text("No account needed. Two of \(BotRoster.shared.city)'s villains are waiting.")
                        .font(PCFont.small)
                        .multilineTextAlignment(.leading)
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right").font(.system(size: 13, weight: .semibold))
            }
            .foregroundStyle(PC.ink)
            .padding(12)
            .background(PC.surface3)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("wall-play-now")
    }

    // MARK: Per tab

    private struct Copy {
        var headline: String
        var body: String
        var reason: String
    }

    private var copy: Copy {
        switch tab {
        case .today:
            Copy(headline: "Your daily plan is built from your own games",
                 body: "Type your Lichess or Chess.com username. PatternChess finds the mistakes in your games and turns them into a few minutes of training a day.",
                 reason: "Your daily plan is built from your own games.")
        case .train:
            Copy(headline: "Drill the positions you got wrong",
                 body: "Every position here comes from a game you played. Solve it again and again, at widening intervals, until the right move is automatic.",
                 reason: "Train the mistakes from your own games.")
        case .insights:
            Copy(headline: "See where your games slip",
                 body: "The openings you leave too early, the endgames you let go, and the tactics you miss most, counted from your own games.",
                 reason: "Insights come from your own games.")
        case .games, .play:
            Copy(headline: "Your games, checked for blunders",
                 body: "Link Lichess or Chess.com and every game you play is analyzed on your phone. The big mistakes become your training queue.",
                 reason: "Link your games to find your mistakes.")
        }
    }

    @ViewBuilder private var preview: some View {
        switch tab {
        case .today:
            SamplePlan()
        default:
            ChessBoardView(
                fen: "r1bqk2r/pppp1ppp/2n2n2/2b1p1N1/2B1P3/8/PPPP1PPP/RNBQK2R w KQkq - 6 5",
                lastMove: UCIMove("f8c5"),
                arrows: [BoardArrow(from: "g5", to: "f7", color: PC.accent.opacity(0.85))]
            )
            .frame(maxWidth: 320)
            .frame(maxWidth: .infinity)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        }
    }
}

/// A sample of the daily plan (the Regular preset), so a guest sees what
/// they get.
private struct SamplePlan: View {
    private let steps = ["Train 10 positions", "Review 3 openings", "Play 2 endgames", "Play 1 game"]

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("Today's plan").font(PCFont.label)
                Spacer()
                Pill(text: "Example")
            }
            ForEach(Array(steps.enumerated()), id: \.offset) { i, step in
                HStack(spacing: 10) {
                    Rectangle()
                        .fill(i == 0 ? PC.correct : Color.clear)
                        .frame(width: 18, height: 18)
                        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                        .overlay {
                            if i == 0 {
                                Image(systemName: "checkmark").font(.system(size: 10, weight: .heavy)).foregroundStyle(Color.white)
                            }
                        }
                    Text(step).font(PCFont.body)
                }
            }
        }
        .foregroundStyle(PC.ink)
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(PC.surface3)
        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: 1))
        .accessibilityElement(children: .combine)
    }
}
