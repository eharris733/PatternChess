import SwiftUI

/// App-wide navigation intents (drills open full screen, paywall and account
/// as sheets), so any screen can start one.
@MainActor
@Observable
final class AppRouter {
    struct BotGameRequest: Identifiable {
        let id = UUID()
        let botId: String
    }

    struct DrillRequest: Identifiable {
        let id = UUID()
        let focus: DrillFocus
        /// Part of a plan run: stop at the step's goal, then move on (PlanRun).
        var planRun = false
    }

    var tab: AppTab = .today
    var drill: DrillRequest?
    var botGame: BotGameRequest?
    var paywall: PaywallReason?
    var showAccount = false
    /// Guest mode: the sign-in sheet, with the line that asked for it.
    var showSignIn = false
    var signInReason: String?
    var showEndgames = false
    /// The endgames screen opened as a plan-run step.
    var endgamesPlanRun = false

    /// Signed out: the bot tab shell instead of the username screen ("Just play a bot").
    var browseBots = false
    /// "Train my blunders" was tapped: the account to set on the new guest.
    var guestStart: GuestStartRequest?
    /// A guest just signed up: open training on the real account once it loads.
    var resumeTraining = false

    struct GuestStartRequest: Equatable {
        var platform: ChessPlatform
        var username: String
        var perfs: [FeedbackDefaults.RatedPerf]
        var startedAt: Date
    }

    /// Start a drill run, unless the free daily limit for its kind is used up
    /// (then the daily-limit sheet, like `useQuotaGuard`).
    func startDrill(_ focus: DrillFocus, app: AppModel, planRun: Bool = false) {
        let q = app.quota
        if !q.unlimited {
            let kind: QuotaKind = focus == .openings ? .openings : .positions
            let state = kind == .openings ? q.openings : q.positions
            if state.locked {
                paywall = .dailyLimit(kind)
                return
            }
        }
        drill = DrillRequest(focus: focus, planRun: planRun)
    }

    /// Guest mode: anything that needs an account opens the sign-in sheet.
    func askToSignIn(_ reason: String? = nil) {
        signInReason = reason
        showSignIn = true
    }

    func openEndgames(planRun: Bool = false) {
        endgamesPlanRun = planRun
        showEndgames = true
    }

    /// Opens a plan step as part of a plan run (the web's `goToPlanStep`).
    /// Returns false when the step isn't an in-app screen (Play, a lesson).
    @discardableResult
    func openPlanStep(_ step: PlanStepId, app: AppModel) -> Bool {
        let plan = app.plan
        if let kind = PlanRun.quotaKind(step), app.quota[kind].locked {
            paywall = .dailyLimit(kind)
            return false
        }
        switch step {
        case .train:
            startDrill(plan.practiceNext ? .practiceAhead : .due, app: app, planRun: true)
            return true
        case .openings:
            startDrill(.openings, app: app, planRun: true)
            return true
        case .endgames:
            openEndgames(planRun: true)
            return true
        case .play:
            // In the app: the bot ladder (the next villain is highlighted).
            drill = nil
            showEndgames = false
            tab = .play
            return true
        case .lesson:
            return false
        }
    }

    /// Leave the drill screen for the endgames step: one full-screen cover at a time.
    func handOffToEndgames() {
        drill = nil
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(450))
            openEndgames(planRun: true)
        }
    }
}

extension PaywallReason: Identifiable {
    var id: String { title }
}

/// Everything behind sign-in: loads the profile, then onboarding (no linked
/// account and no games yet) or the tab shell.
struct SignedInRoot: View {
    @Environment(AuthStore.self) private var auth
    @State private var app = AppModel()
    @Environment(AppRouter.self) private var router
    @State private var store = SupporterStore()
    @State private var sync = SyncCoordinator()
    /// Latched when the profile first loads with no games (the web's
    /// useOnboardingGate): stays until the player taps "Start today's plan".
    @State private var onboarding: Bool?

    var body: some View {
        @Bindable var router = router
        Group {
            if app.profile == nil {
                if let error = app.loadError {
                    VStack(spacing: 14) {
                        Text("Couldn't load your account").font(PCFont.headingMD)
                        Text(error).font(PCFont.small)
                        Button("Try again") { Task { await app.load() } }.buttonStyle(.pcPrimary)
                        Button("Sign out") { Task { await auth.signOut() } }.buttonStyle(.pcSecondary)
                    }
                    .foregroundStyle(PC.ink)
                    .padding(24)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .pcScreen()
                } else {
                    SplashView()
                }
            } else if auth.isGuest {
                // A guest account (typed a username, no sign-up yet): straight to
                // its own positions, then the sign-up wall.
                GuestTrainingRoot()
            } else if onboarding == true {
                OnboardingFlow(onFinish: finishOnboarding)
            } else if onboarding == nil {
                SplashView()
            } else {
                MainTabs(selection: $router.tab) { tab in
                    switch tab {
                    case .today: AnyView(NavigationStack { TodayView() })
                    case .train: AnyView(NavigationStack { TrainHubView() })
                    case .play: AnyView(NavigationStack { BotLadderView() })
                    case .insights: AnyView(NavigationStack { InsightsView() })
                    case .games: AnyView(NavigationStack { GamesView() })
                    }
                }
                // A new theme or piece set redraws every tab.
                .id(LookModel.shared.key)
            }
        }
        .onChange(of: "\(app.profile?.theme ?? "")|\(app.profile?.pieceSet ?? "")", initial: true) {
            LookModel.shared.apply(theme: DebugLaunch.theme ?? app.profile?.theme, pieceSet: app.profile?.pieceSet)
        }
        .onChange(of: app.profile?.soundsEnabled ?? true, initial: true) { _, on in Sounds.enabled = on }
        .environment(app)
        .environment(router)
        .environment(store)
        .environment(sync)
        .task {
            app.isGuestAccount = auth.isGuest
            store.onVerified = { [app] in await app.reloadSupporter() }
            await app.load()
            if auth.isGuest { return }
            if onboarding == nil, app.profile != nil {
                onboarding = (app.gameCount ?? 0) == 0
                // Returning players: pick up new games quietly, like the web on each visit.
                if onboarding == false, app.hasLinkedAccount { sync.start(app: app, analyzeLimit: 20) }
                if onboarding == false { DebugLaunch.openScreens(router) }
                // Signed up from the guest wall: back into training, on this account.
                if router.resumeTraining {
                    router.resumeTraining = false
                    if onboarding == false {
                        router.tab = .train
                        router.startDrill(.due, app: app)
                    }
                }
            }
        }
        .fullScreenCover(item: $router.drill) { request in
            NavigationStack { DrillView(focus: request.focus, planRun: request.planRun) }
                .environment(sync)
                .environment(app)
                .environment(router)
                .environment(store)
                .environment(auth)
        }
        .fullScreenCover(item: $router.botGame) { request in
            if let bot = BotRoster.shared.bot(request.botId) {
                BotGameView(bot: bot)
                    .environment(app)
                    .environment(router)
                    .environment(store)
                    .environment(auth)
                    .environment(sync)
            }
        }
        .sheet(item: $router.paywall) { reason in
            PaywallView(reason: reason)
                .environment(app)
                .environment(store)
                .environment(auth)
        }
        .sheet(isPresented: $router.showAccount) {
            AccountView()
                .environment(app)
                .environment(router)
                .environment(store)
                .environment(auth)
        }
        .fullScreenCover(isPresented: $router.showEndgames) {
            VStack(spacing: 0) {
                PCTopBar(title: "", leading: .close) { router.showEndgames = false }
                EndgamesView(planRun: router.endgamesPlanRun)
            }
            .pcScreen()
            .environment(app)
            .environment(router)
            .environment(store)
            .environment(auth)
            .environment(sync)
            .onDisappear {
                router.endgamesPlanRun = false
                Task { await app.refreshCounts() }
            }
        }
    }

    private func finishOnboarding() {
        onboarding = false
        Task { await app.refresh() }
    }
}
