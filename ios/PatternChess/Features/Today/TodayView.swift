import SwiftUI

/// Home (the web's DashboardRoute, 2026-12-16 review item 4): the greeting
/// with the streak, the goal line, fresh blunders and today's plan as one
/// checklist with one Start button. A finished plan folds into "Today's plan
/// is done" with Explore tiles and "Change my plan". The insight cards and
/// lifetime numbers live on the Insights tab ("Your stats").
struct TodayView: View {
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @State private var today = TodayModel()
    @State private var changing = false
    @State private var achievements = AchievementsModel.shared

    var body: some View {
        let plan = app.plan
        let done = plan.allDone && app.countsFailure == nil
        ScrollViewReader { proxy in
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                TopBar(title: greeting)
                SyncPill()
                if let error = app.countsFailure {
                    PCErrorCard(title: "Couldn't load today's plan", error: error) { Task { await app.refresh() } }
                }
                GoalLineView(line: today.goalLine, loading: !today.goalLoaded)
                FreshBlundersCard()
                if done {
                    PlanDoneSummary(
                        plan: plan,
                        items: NewToday.items(
                            plan: plan, trained: app.totals?.positions,
                            achievementsToday: today.achievementsToday, weekRank: today.weekRank
                        )
                    )
                    ExploreTiles(plan: plan, review: today.reviewCandidate)
                    if changing {
                        ChangePlanPanel(goalLine: today.goalLine) { changing = false }
                            .id("change-plan")
                    } else {
                        Button(ChangePlanCopy.open) { changing = true }
                            .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                            .accessibilityIdentifier("change-plan-open")
                    }
                } else {
                    TodayPlanCard()
                }
                if (app.gameCount ?? 0) > 0 || app.totals?.positions ?? 0 > 0 {
                    Button {
                        router.tab = .insights
                    } label: {
                        Text(PlanCopy.yourStats).underline()
                    }
                    .font(PCFont.small)
                    .foregroundStyle(PC.ink)
                    .frame(minHeight: PC.tap)
                    .accessibilityIdentifier("your-stats")
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
        }
        // The panel opens below Explore: bring it into view.
        .onChange(of: changing) { _, open in
            guard open else { return }
            Task { @MainActor in
                try? await Task.sleep(for: .milliseconds(50))
                withAnimation(.snappy) { proxy.scrollTo("change-plan", anchor: .top) }
            }
        }
        }
        .refreshable {
            await app.refresh()
            await today.loadGoal(app)
        }
        .pcScreen()
        .toolbar(.hidden, for: .navigationBar)
        // Achievements earned since the last read are celebrated here (never mid-drill).
        .achievementCelebration()
        // So are new rewards; held while a drill or the endgames screen covers Today.
        .rewardReveal(active: router.drill == nil && !router.showEndgames && router.botGame == nil && !router.showAccount)
        .task(id: "\(app.profile?.id ?? "")-\(app.totals?.positions ?? -1)") {
            guard !app.isSignedOut else { return }
            await AchievementsModel.shared.load(app)
        }
        .task(id: app.profile?.id) { await today.loadGoal(app) }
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
        HStack(alignment: .center, spacing: 12) {
            Text(title)
                .font(PCFont.headingXL)
                .foregroundStyle(PC.ink)
                .lineLimit(2)
                .minimumScaleFactor(0.75)
                .accessibilityAddTraits(.isHeader)
            Spacer(minLength: 4)
            if app.isSignedOut {
                // Guest mode: the account button is the way to sign in.
                Button("Sign in") { router.askToSignIn() }
                    .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                    .accessibilityIdentifier("guest-sign-in")
            } else {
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
