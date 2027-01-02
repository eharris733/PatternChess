import SwiftUI

/// App-wide navigation intents (drills open full screen, paywall and account
/// as sheets), so any screen can start one.
@MainActor
@Observable
final class AppRouter {
    /// A game is open on the Games tab: it gets the tab bar's space too.
    var gameOpen = false
    /// A tutorial overlay is up (the first drill's walkthrough): the tab bar dims with the screen.
    var tutorialShowing = false

    struct BotGameRequest: Identifiable {
        let id = UUID()
        let botId: String
    }

    struct DrillRequest: Identifiable {
        let id = UUID()
        let focus: DrillFocus
        /// Part of a plan run: stop at the step's goal, then move on (PlanRun).
        var planRun = false
        /// Open on this position (the one onboarding showed).
        var lead: String? = nil
        /// The campaign's tactics stop before this challenger.
        var campaignStop: String? = nil
    }

    var tab: AppTab = .today
    var drill: DrillRequest?
    var botGame: BotGameRequest?
    /// A first win on its way back to its map, which shows it once (`WonState`).
    var justWon: String?
    var paywall: PaywallReason?
    var showAccount = false
    /// Guest mode: the sign-in sheet, with the line that asked for it.
    var showSignIn = false
    var signInReason: String?
    /// The sheet's email form starts on "Create account".
    var signInCreates = false
    /// The endgames screen: the plan's step, or one ending. The request carries
    /// both, so nothing that happens to an earlier cover can change them.
    var endgames: EndgamesRequest?
    var showEndgames: Bool { endgames != nil }

    struct CoursesRequest: Identifiable {
        let id = UUID()
        /// Open on this course (and day), else the list.
        var slug: String?
        var day: Int?
    }

    /// The Courses screens (list → course → day), full screen.
    var courses: CoursesRequest?

/// What the endgames screen opens on.
struct EndgamesRequest: Identifiable {
    let id = UUID()
    /// Opened as the plan's Endgames step.
    var planRun = false
    /// One ending instead of the list.
    var theme: EndgameTheme?
}

    struct OpeningsRequest: Identifiable {
        let id = UUID()
        /// Open on this opening ("<family>|w"), else the list.
        var key: String?
    }

    struct JourneyRequest: Identifiable {
        let id = UUID()
        var tab: JourneyTab = .map
    }

    /// What gold is: shown on the first tap of the chip.
    var explainGold = false

    /// The knight's journey (map, armory, estates), full screen.
    var journey: JourneyRequest?

    /// Opens the journey. Anything full screen closes first: one cover at a time.
    func openJourney(_ tab: JourneyTab = .map) {
        let covered = drill != nil || showEndgames || botGame != nil || showAccount || courses != nil || openings != nil
        drill = nil
        endgames = nil
        botGame = nil
        showAccount = false
        courses = nil
        openings = nil
        Task { @MainActor in
            if covered { try? await Task.sleep(for: .milliseconds(450)) }
            journey = JourneyRequest(tab: tab)
        }
    }

    /// The Openings screens (list → opening), full screen.
    var openings: OpeningsRequest?

    /// Signed out: the bot tab shell instead of the username screen ("Just play a bot").
    var browseBots = false
    /// StartFlow opens on the username step (from a bot tab's account wall).
    var askUsername = false
    /// What the player typed before logging in, so the next username step has it.
    var typedUsername: UsernameStep.TypedUsername?
    /// "Find my blunders" was tapped: the account to set on the new guest.
    var guestStart: GuestStartRequest?
    /// A guest just signed up: open training on the real account once it loads.
    var resumeTraining = false
    /// "Saved. 5 of 10 blunders done today." over that first drill (ResumedToast).
    var resumedNote = false

    struct GuestStartRequest: Equatable {
        var platform: ChessPlatform
        var username: String
        var perfs: [FeedbackDefaults.RatedPerf]
        var startedAt: Date
    }

    /// Start a drill run, unless the free daily limit for its kind is used up
    /// (then the daily-limit sheet, like `useQuotaGuard`).
    func startDrill(_ focus: DrillFocus, app: AppModel, planRun: Bool = false, lead: String? = nil, campaignStop: String? = nil) {
        let q = app.quota
        if !q.unlimited {
            let kind: QuotaKind = focus.quotaKind
            let state = kind == .openings ? q.openings : q.positions
            if state.locked {
                paywall = .dailyLimit(kind)
                return
            }
        }
        drill = DrillRequest(focus: focus, planRun: planRun, lead: lead, campaignStop: campaignStop)
    }

    /// Guest mode: anything that needs an account opens the sign-in sheet.
    func askToSignIn(_ reason: String? = nil, create: Bool = false) {
        signInReason = reason
        signInCreates = create
        showSignIn = true
    }

    /// From a cleared tactics stop on to its duel, once the drill has closed.
    func openDuel(_ botId: String) {
        drill = nil
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(450))
            botGame = BotGameRequest(botId: botId)
        }
    }

    func openEndgames(planRun: Bool = false, theme: EndgameTheme? = nil) {
        // Anything full screen closes first: one cover at a time.
        let covered = drill != nil || botGame != nil || showAccount || courses != nil || openings != nil
        drill = nil
        botGame = nil
        showAccount = false
        courses = nil
        openings = nil
        let request = EndgamesRequest(planRun: planRun, theme: theme)
        guard covered else {
            endgames = request
            return
        }
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(450))
            endgames = request
        }
    }

    /// Opens Courses, on a course or one of its days. Anything full screen
    /// closes first: one cover at a time.
    func openCourses(slug: String? = nil, day: Int? = nil) {
        let covered = drill != nil || showEndgames || botGame != nil || showAccount || openings != nil
        drill = nil
        endgames = nil
        botGame = nil
        showAccount = false
        openings = nil
        let request = CoursesRequest(slug: slug, day: day)
        guard covered else {
            courses = request
            return
        }
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(450))
            courses = request
        }
    }

    /// Opens "Your openings", on one opening ("<family>|w" / "<family>|b") if
    /// given. Anything full screen closes first: one cover at a time.
    func openOpenings(_ key: String? = nil) {
        let covered = drill != nil || showEndgames || botGame != nil || showAccount || courses != nil
        drill = nil
        endgames = nil
        botGame = nil
        showAccount = false
        courses = nil
        let request = OpeningsRequest(key: key)
        guard covered else {
            openings = request
            return
        }
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(450))
            openings = request
        }
    }

    /// `plan.lessonTarget` ("/courses/<slug>/<day>") as a slug and day.
    static func lessonTarget(_ target: String?) -> (slug: String, day: Int)? {
        let parts = (target ?? "").split(separator: "/").map(String.init)
        guard parts.count == 3, parts[0] == "courses", let day = Int(parts[2]) else { return nil }
        return (parts[1], day)
    }

    /// Opens a plan step as part of a plan run (the web's `goToPlanStep`).
    /// Returns false when the step can't open.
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
            // In the app: the Play tab (both pathways, the next opponent on each).
            drill = nil
            endgames = nil
            openings = nil
            courses = nil
            tab = .play
            return true
        case .lesson:
            // The followed course's next lesson (or today's, once done).
            let target = Self.lessonTarget(plan.lessonTarget)
            openCourses(slug: target?.slug, day: target?.day)
            return true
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
    @Environment(\.scenePhase) private var scenePhase
    /// Latched when the profile first loads with no games (the web's
    /// useOnboardingGate): stays until the player leaves the results screen.
    @State private var onboarding: Bool?

    /// New players only. An unknown count (it failed to load) never sends
    /// someone with a linked account back to the start.
    static func needsOnboarding(gameCount: Int?, hasLinkedAccount: Bool) -> Bool {
        gameCount.map { $0 == 0 } ?? !hasLinkedAccount
    }

    var body: some View {
        @Bindable var router = router
        Group {
            if app.profile == nil {
                if let error = app.loadFailure {
                    VStack(spacing: 0) {
                        PCEmptyState(
                            title: "We couldn't load your account",
                            message: "Your training is safe. \(PCErrorState.message(error))",
                            icon: .offline, actionTitle: "Try again"
                        ) { Task { await bootstrap() } }
                        .accessibilityIdentifier("account-load-error")
                        Button("Sign out") { Task { await auth.signOut() } }
                            .buttonStyle(.pcSecondary)
                            .padding(20)
                    }
                    .pcScreen()
                    // The connection is back: no tap needed.
                    .task {
                        await NetworkWatch.backOnline()
                        if !Task.isCancelled { await bootstrap() }
                    }
                } else if auth.isGuest, router.guestStart != nil {
                    // Straight from the time controls into the questions, no splash between.
                    VStack(spacing: 0) {
                        OnboardingHeader(step: (OnboardingStore.shared.state?.step ?? .target).headerIndex)
                        PCLoadingFill(label: "Getting your games…")
                    }
                    .pcScreen()
                } else if router.resumeTraining {
                    PCLoadingFill(label: "Saving your progress…").pcScreen()
                } else {
                    SplashView().overlay(alignment: .bottom) {
                        if app.accountLoad == .retrying {
                            Text("Still loading. Trying again…")
                                .font(PCFont.label)
                                .foregroundStyle(PC.ink)
                                .padding(.bottom, 40)
                                .accessibilityIdentifier("account-retrying")
                        }
                    }
                }
            } else if auth.isGuest {
                // A guest account (typed a username, no sign-up yet): straight to
                // its own positions, then the sign-up wall.
                GuestTrainingRoot()
            } else if onboarding == true {
                OnboardingFlow(onFinish: finishOnboarding)
            } else if onboarding == nil {
                if router.resumeTraining { PCLoadingFill(label: "Saving your progress…").pcScreen() } else { SplashView() }
            } else {
                MainTabs(selection: $router.tab) { tab in
                    switch tab {
                    case .today: AnyView(NavigationStack { TodayView() })
                    case .train: AnyView(NavigationStack { TrainHubView() })
                    case .play: AnyView(NavigationStack { PlayHubView() })
                    case .insights: AnyView(NavigationStack { InsightsView() })
                    case .games: AnyView(NavigationStack { GamesView() })
                    }
                }
                .collectedToast()
                .goldExplainer()
                // A new theme or piece set redraws every tab.
                .id(LookModel.shared.key)
            }
        }
        .onChange(of: "\(app.profile?.theme ?? "")|\(app.profile?.pieceSet ?? "")|\(app.profile?.boardSkin ?? "")", initial: true) {
            LookModel.shared.apply(theme: DebugLaunch.theme ?? app.profile?.theme, pieceSet: app.profile?.pieceSet, boardSkin: app.profile?.boardSkin)
        }
        .onChange(of: app.profile?.soundsEnabled ?? true, initial: true) { _, on in Sounds.enabled = on }
        // Back from the background (say, after a game on Lichess): pick up new
        // games like the web does on each visit, and today's counts.
        .onChange(of: scenePhase) { _, phase in
            guard phase == .active, onboarding == false, !auth.isGuest, app.profile != nil else { return }
            if app.hasLinkedAccount { sync.startIfStale(app: app) }
            Task {
                await app.refreshCounts()
                // Also how a server that just got the journey turns it on here.
                await app.gold.load()
            }
        }
        // A plan finished anywhere (a game, a lesson) pays its bonus.
        .onChange(of: app.plan.allDone) { _, done in
            if done { Task { await app.gold.sessionEnded(plan: app.plan) } }
        }
        // Inside the environment below: the sheet reads `app` and `store`.
        .paywallSheet(when: router.drill == nil && router.botGame == nil && !router.showEndgames && !router.showAccount
                       && router.courses == nil && router.openings == nil && router.journey == nil)
        .environment(app)
        .environment(router)
        .environment(store)
        .environment(sync)
        .task {
            app.isGuestAccount = auth.isGuest
            store.onVerified = { [app] in await app.reloadSupporter() }
            await bootstrap()
        }
        .fullScreenCover(item: $router.drill) { request in
            NavigationStack { DrillView(focus: request.focus, planRun: request.planRun, lead: request.lead, campaignStop: request.campaignStop) }
                .goldPop()
                .overlay(alignment: .top) { ResumedToast() }
                .paywallSheet()
                .environment(sync)
                .environment(app)
                .environment(router)
                .environment(store)
                .environment(auth)
        }
        .fullScreenCover(item: $router.botGame) { request in
            // Bot ids are unique across both pathways.
            Group {
                if let bot = BotRoster.shared.bot(request.botId) {
                    BotGameView(bot: bot)
                } else if let challenger = Story.shared.bot(request.botId) {
                    StoryGameView(bot: challenger)
                }
            }
            .goldPop()
            .paywallSheet()
            .environment(app)
            .environment(router)
            .environment(store)
            .environment(auth)
            .environment(sync)
        }
        .sheet(isPresented: $router.showAccount) {
            AccountView()
                .paywallSheet()
                .environment(sync)
                .environment(app)
                .environment(router)
                .environment(store)
                .environment(auth)
        }
        .fullScreenCover(item: $router.courses) { request in
            CoursesRoot(request: request)
                .goldPop()
                .environment(app)
                .environment(router)
                .environment(store)
                .environment(auth)
                .environment(sync)
                .onDisappear { Task { await app.refreshCounts() } }
        }
        .fullScreenCover(item: $router.openings) { request in
            OpeningsRoot(request: request)
                .environment(app)
                .environment(router)
                .environment(store)
                .environment(auth)
                .environment(sync)
                .onDisappear { Task { await app.refreshCounts() } }
        }
        .fullScreenCover(item: $router.journey) { request in
            JourneyView(tab: request.tab) { router.journey = nil }
                .paywallSheet()
                .environment(app)
                .environment(router)
                .environment(store)
                .environment(auth)
                .environment(sync)
        }
        .fullScreenCover(item: $router.endgames) { request in
            EndgamesView(planRun: request.planRun, theme: request.theme) { router.endgames = nil }
            .goldPop()
            .paywallSheet()
            .environment(app)
            .environment(router)
            .environment(store)
            .environment(auth)
            .environment(sync)
            .onDisappear { Task { await app.refreshCounts() } }
        }
    }

    /// Loads the account and decides where it opens. Also "Try again".
    private func bootstrap() async {
        guard !app.loading else { return }
        await app.load()
        if let error = app.loadFailure, AccountLoad.isOrphan(error) {
            // The session outlived its account.
            await auth.signOut()
            return
        }
        guard !auth.isGuest, onboarding == nil, app.profile != nil else { return }
        let new = Self.needsOnboarding(gameCount: app.gameCount, hasLinkedAccount: app.hasLinkedAccount)
        onboarding = new
        let resume = router.resumeTraining
        router.resumeTraining = false
        if new { return }
        Task { await app.gold.load() }
        // Returning players: pick up new games quietly, like the web on each visit.
        if app.hasLinkedAccount { sync.start(app: app, analyzeLimit: 20) }
        DebugLaunch.openScreens(router)
        // Signed up from the guest wall: back into training on this account,
        // with Today underneath.
        if resume {
            router.tab = .today
            router.resumedNote = true
            router.startDrill(.due, app: app, planRun: true)
        }
    }

    private func finishOnboarding(_ leadId: String?) {
        onboarding = false
        router.typedUsername = nil
        router.tab = .today
        Task {
            await app.refresh()
            if let leadId { router.startDrill(.due, app: app, planRun: true, lead: leadId) }
        }
    }
}

/// The paywall for whatever is on screen: every full-screen view carries its
/// own, because a sheet attached to the root can't open over a cover.
private struct PaywallSheet: ViewModifier {
    var active: Bool
    @Environment(AppRouter.self) private var router
    @Environment(AppModel.self) private var app
    @Environment(SupporterStore.self) private var store
    @Environment(AuthStore.self) private var auth

    func body(content: Content) -> some View {
        content.sheet(item: Binding(get: { active ? router.paywall : nil }, set: { router.paywall = $0 })) { reason in
            PaywallView(reason: reason)
                .environment(app)
                .environment(store)
                .environment(auth)
        }
    }
}

extension View {
    func paywallSheet(when active: Bool = true) -> some View { modifier(PaywallSheet(active: active)) }
}
