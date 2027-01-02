import SwiftUI

/// Home (DashboardRoute.tsx, the "Rows" dashboard): the greeting with the
/// goal line, fresh blunders, today's workout, "Your game" in rows, what to
/// work on next once the workout is done, then Explore. "Change my plan" takes
/// the screen's place while it's open.
struct TodayView: View {
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(SyncCoordinator.self) private var sync
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var today = TodayModel()
    @State private var changing = false
    /// Change my plan's two tips (0 = none).
    @State private var planTip = 0
    @State private var achievements = AchievementsModel.shared
    /// The first visit's tour (0 = none).
    @State private var tour = 0

    /// The knight leads Today once the server has the journey.
    private var knight: Bool { app.gold.on && app.gold.journey != nil && !app.isGuestAccount }

    var body: some View {
        let plan = app.plan
        let done = plan.allDone && app.countsFailure == nil
        ScrollViewReader { proxy in
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                VStack(alignment: .leading, spacing: 4) {
                    TopBar(title: knight ? "Today" : greeting)
                    if !knight { GoalLineView(line: today.goalLine, loading: !today.goalLoaded) }
                }
                if knight, !changing {
                    KnightHero(greeting: greeting, goalLine: today.goalLine, goalLoaded: today.goalLoaded).tutorialTarget(when: tour == 1)
                }
                SyncPill()
                if let error = app.countsFailure {
                    PCErrorCard(title: "Couldn't load today's plan", error: error) { Task { await app.refresh() } }
                }
                if changing {
                    ChangePlanPanel(onClose: closePanel, tip: $planTip)
                } else {
                    if !knight { FreshBlundersCard() }
                    Group {
                    if done {
                        VStack(alignment: .leading, spacing: 10) {
                            PlanDoneSummary(
                                plan: plan,
                                items: NewToday.items(
                                    plan: plan, trained: app.totals?.positions,
                                    achievementsToday: today.achievementsToday, weekRank: today.weekRank
                                )
                            )
                            PlanLinks(plan: plan) { changing = true }
                        }
                    } else {
                        TodayPlanCard { changing = true }
                    }
                    }
                    .tutorialTarget(when: tour == 2)
                    .id("workout")
                    if knight {
                        TodayNotices()
                        FreshBlundersCard()
                    }
                    YourGame(facts: today.facts).id("your-game")
                    if done { Recommended(model: today).id("recommended") }
                    if knight { TrophyCase() }
                    Explore(model: today).tutorialTarget(when: tour == 3).id("explore")
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
            .id("top")
        }
        .onChange(of: changing) { proxy.scrollTo("top", anchor: .top) }
        .onChange(of: tour) { _, step in
            guard step > 0 else { return }
            withAnimation(reduceMotion ? nil : .default) { proxy.scrollTo(TodayTour.anchors[step - 1], anchor: step == 1 ? .top : .center) }
        }
        // Rows scroll under the status bar, never through the clock.
        .safeAreaInset(edge: .top, spacing: 0) { Color.clear.frame(height: 0).background(PC.paper, ignoresSafeAreaEdges: .top) }
        #if DEBUG
        .task(id: today.facts == nil) {
            guard today.facts != nil, let row = DebugLaunch.todayRow else { return }
            try? await Task.sleep(for: .seconds(1.5))
            proxy.scrollTo(["tournaments": "explore", "recommended": "recommended"][row] ?? "your-game", anchor: .top)
        }
        #endif
        }
        .tutorialOverlay(
            changing && planTip > 0
                ? TutorialTip(step: planTip, steps: ChangePlanCopy.tips.count, text: ChangePlanCopy.tips[planTip - 1], id: "plan-tips") : nil,
            onNext: { if planTip < ChangePlanCopy.tips.count { planTip += 1 } else { endTips() } },
            onSkip: endTips
        )
        .tutorialOverlay(
            tour > 0 && !covered ? TutorialTip(step: tour, steps: TodayTour.tips.count, text: TodayTour.tips[tour - 1], id: "dash-tour") : nil,
            onNext: { if tour < TodayTour.tips.count { tour += 1 } else { endTour() } },
            onSkip: endTour
        )
        .task(id: "\(knight)-\(covered)-\(app.gold.backpay == nil)-\(today.goalLoaded)") {
            guard knight, !covered, app.gold.backpay == nil, today.goalLoaded, tour == 0, TodayTour.pending(app.profile?.id), !DebugLaunch.skipsTours else { return }
            // After the rewards and the rank have had their turn.
            try? await Task.sleep(for: .seconds(1))
            guard !Task.isCancelled, RewardRevealModel.shared.queue.isEmpty else { return }
            tour = 1
        }
        .onChange(of: planTip + tour) { _, tip in router.tutorialShowing = tip > 0 }
        .onDisappear { if planTip + tour > 0 { router.tutorialShowing = false } }
        .refreshable {
            await app.refresh()
            await today.load(app)
        }
        .pcScreen()
        .toolbar(.hidden, for: .navigationBar)
        // Achievements earned since the last read are celebrated here (never mid-drill).
        .achievementCelebration()
        // So are new rewards; held while a drill or the endgames screen covers Today.
        .rewardReveal(active: router.drill == nil && !router.showEndgames && router.botGame == nil && !router.showAccount && !changing && tour == 0)
        .rankUp(active: !covered && tour == 0)
        .task(id: "\(app.profile?.id ?? "")-\(app.totals?.positions ?? -1)") {
            guard !app.isSignedOut else { return }
            await AchievementsModel.shared.load(app)
        }
        // Again after a sync or today's training: the rows read the same games and ladder.
        .task(id: "\(app.profile?.id ?? "")-\(sync.finishedRuns)-\(app.counts?.positionsToday ?? -1)-\(app.counts?.endgamePlayoutsToday ?? -1)-\(app.courses.loaded)") {
            await today.load(app)
        }
        .task(id: "\(done)-\(app.counts?.gamesPlayedToday ?? -1)") {
            guard done else { return }
            async let review: Void = today.loadReview()
            async let rank: Void = today.loadRank()
            _ = await (review, rank)
        }
        .onChange(of: "\(achievements.earnedCount)-\(achievements.ready)-\(plan.today)", initial: true) {
            today.updateAchievementsToday(app)
        }
        #if DEBUG
        .onAppear {
            guard let fixture = DebugLaunch.fixture else { return }
            today.fillFixture(done: app.plan.allDone)
            if fixture == "today-change" { changing = true }
        }
        #endif
    }

    /// Something else has the screen: no tour or rank-up under it.
    private var covered: Bool {
        router.tab != .today || router.drill != nil || router.showEndgames || router.botGame != nil || router.showAccount
            || router.courses != nil || router.openings != nil || router.journey != nil || router.explainGold || changing
    }

    private func endTour() {
        tour = 0
        if let uid = app.profile?.id { UserDefaults.standard.set(true, forKey: TodayTour.key(uid)) }
    }

    private func closePanel() {
        planTip = 0
        changing = false
    }

    private func endTips() {
        planTip = 0
        UserDefaults.standard.set(true, forKey: ChangePlanPanel.tipsKey)
    }

    /// `greeting` (DashboardRoute): the most-seen line carries the streak; a
    /// lapsed streak gets a welcome back.
    private var greeting: String {
        let name = app.profile?.displayName?.split(separator: " ").first.map(String.init) ?? "there"
        let streak = app.profile?.currentStreakDays ?? 0
        if streak > 0 {
            if !app.streakStatus.alive { return "Welcome back, \(name)." }
            if streak >= 2 { return "Day \(streak), \(name). Keep it going." }
        }
        return "Hey \(name)"
    }
}

/// Title on the left; streak and the account button on the right (Chessigma's
/// top strip).
struct TopBar: View {
    var title: String
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router

    var body: some View {
        HStack(alignment: .center, spacing: app.gold.on ? 8 : 12) {
            Text(title)
                .font(PCFont.headingXL)
                .foregroundStyle(PC.ink)
                .lineLimit(2)
                .minimumScaleFactor(0.6)
                .accessibilityAddTraits(.isHeader)
            Spacer(minLength: 4)
            if app.isSignedOut {
                // Guest mode: the account button is the way to sign in.
                Button("Sign in") { router.askToSignIn() }
                    .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                    .accessibilityIdentifier("guest-sign-in")
            } else {
                GoldChip()
                StreakBadge()
                Button { router.showAccount = true } label: {
                    MyAvatar(size: 40, bordered: true)
                        .frame(width: PC.tap, height: PC.tap)
                }
                .buttonStyle(PCRowButtonStyle())
                .accessibilityLabel("Account")
                .accessibilityIdentifier("account-button")
            }
        }
        .padding(.top, 8)
    }
}

struct AccountGlyph: View {
    var name: String?
    var size: CGFloat = 34
    var body: some View {
        Text(String((name ?? "P").prefix(1)).uppercased())
            .font(PCFont.mono(size * 0.45, .semibold))
            .foregroundStyle(PC.paper)
            .frame(width: size, height: size)
            .background(PC.ink)
            .overlay(alignment: .bottomTrailing) {
                Rectangle().fill(PC.goldLight).frame(width: size * 0.28, height: size * 0.28)
            }
    }
}

struct StreakBadge: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        let status = app.streakStatus
        let days = status.alive ? (app.profile?.currentStreakDays ?? 0) : 0
        let freezes = app.profile?.streakFreezes ?? 0
        HStack(spacing: 4) {
            // Lit once you've trained today.
            Icon(status.trainedToday ? .streak : .streakOff, size: 26)
            Text("\(days)")
                .font(PCFont.mono(18, .semibold))
                .foregroundStyle(PC.ink)
            if freezes > 0 {
                Icon(.freeze, size: 22)
                if freezes > 1 { Text("\(freezes)").font(PCFont.mono(14, .semibold)).foregroundStyle(PC.ink) }
            }
        }
        .fixedSize()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(days) day streak" + (freezes > 0 ? ", \(freezes) streak freeze\(freezes == 1 ? "" : "s")" : ""))
    }
}

/// Sync status (the web's SyncIndicator pill): live while importing or
/// analyzing, then "N new games synced" once, hidden when nothing happened.
private struct SyncPill: View {
    @Environment(SyncCoordinator.self) private var sync
    @Environment(AppModel.self) private var app

    var body: some View {
        if sync.running || (sync.phase == .done && sync.newGames > 0) || sync.phase == .failed {
            HStack(spacing: 10) {
                if sync.running {
                    PCLoader(size: 20)
                } else {
                    Icon(sync.phase == .failed ? .offline : .correct, size: 24)
                }
                Text(sync.statusLine).font(PCFont.label).lineLimit(2)
                Spacer(minLength: 4)
                if sync.phase == .failed {
                    Button("Retry") { sync.start(app: app, analyzeLimit: 20) }
                        .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                        .accessibilityIdentifier("sync-retry")
                } else if sync.blundersFound > 0 {
                    Text("+\(sync.blundersFound) position\(sync.blundersFound == 1 ? "" : "s")").font(PCFont.mono(13, .semibold))
                }
            }
            .foregroundStyle(PC.ink)
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .background(PC.surface3)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.hairline))
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("sync-pill")
        }
    }
}

/// "Unlocks in 4h 12m", counting down while it's on screen.
struct CountdownText: View {
    var until: Date
    var prefix = "Unlocks in "

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { _ in
            Text(prefix + DailyLimit.formatCountdown(until: until)).monospacedDigit()
        }
    }
}

struct QuizTarget: Identifiable { let id: String }
