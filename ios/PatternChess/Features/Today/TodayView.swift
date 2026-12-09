import SwiftUI

/// Home: greeting, streak, the free-plan meter and today's plan (the web's
/// DashboardRoute → DailyHabitCard), in the order lesson → Train → Openings →
/// Endgames → Play.
struct TodayView: View {
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                TopBar(title: greeting)
                SyncPill()
                if let error = app.countsFailure {
                    PCErrorCard(title: "Couldn't load today's plan", error: error) { Task { await app.refresh() } }
                }
                PlanCard()
                FreshBlundersCard()
                if !app.isSupporter { UsageMeter() }
                ReviewBonusCard()
                StatsStrip()
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
        }
        .refreshable { await app.refresh() }
        .pcScreen()
        .toolbar(.hidden, for: .navigationBar)
        // Achievements earned since the last read are celebrated here (never mid-drill).
        .achievementCelebration()
        .task(id: "\(app.profile?.id ?? "")-\(app.totals?.positions ?? -1)") {
            guard !app.isSignedOut else { return }
            await AchievementsModel.shared.load(app)
        }
    }

    private var greeting: String {
        let name = app.profile?.displayName?.split(separator: " ").first.map(String.init)
        let hour = Calendar.current.component(.hour, from: Date())
        let part = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"
        return name.map { "\(part), \($0)" } ?? part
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

/// Free players: "Blunders today N/M", then "Today's blunders: done" with a
/// countdown and "Go unlimited" (the sidebar DailyUsageMeter).
private struct UsageMeter: View {
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router

    var body: some View {
        let q = app.quota.positions
        HStack(spacing: 12) {
            if q.locked {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Today's blunders: done").font(PCFont.label)
                    if let resets = app.counts?.resetsAt {
                        CountdownText(until: resets).font(PCFont.mono(13))
                    }
                }
                Spacer()
                Button("Go unlimited") { router.paywall = .dailyLimit(.positions) }
                    .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
            } else {
                Text("Blunders today").font(PCFont.label)
                PCProgressBar(value: q.limit > 0 ? Double(q.used) / Double(q.limit) : 0, height: 12)
                Text("\(q.used)/\(q.limit)").font(PCFont.mono(14, .semibold))
            }
        }
        .foregroundStyle(PC.ink)
        .pcCard(padding: 12)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("usage-meter")
    }
}

private struct PlanCard: View {
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(\.openURL) private var openURL
    @State private var confetti = 0

    var body: some View {
        let plan = app.plan
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Text("Today's plan").font(PCFont.headingLG)
                Spacer()
                // Nothing until the counts are in: never a made-up "2/4".
                if let progress = plan.progressText, app.countsFailure == nil {
                    Text(progress).font(PCFont.mono(14, .semibold))
                }
            }
            .foregroundStyle(PC.ink)
            PCProgressBar(value: plan.stepsTotal > 0 && app.countsFailure == nil ? Double(plan.stepsDone) / Double(plan.stepsTotal) : 0)
                .animation(.spring(duration: 0.5), value: plan.stepsDone)

            VStack(spacing: 0) {
                ForEach(Array(plan.rows.enumerated()), id: \.element.id) { i, row in
                    PlanStepView(
                        row: row,
                        isCurrent: row.id == plan.nextStep,
                        isFirst: i == 0,
                        isLast: i == plan.rows.count - 1,
                        nextDone: i + 1 < plan.rows.count && plan.rows[i + 1].state == .done
                    ) { act(on: row, plan: plan) }
                }
            }

            if !plan.allDone, !plan.restPending, app.countsFailure == nil, let next = plan.nextStep, next != .lesson {
                Button(plan.stepsDone == 0 ? "Start today's plan" : "Continue today's plan") {
                    router.openPlanStep(next, app: app)
                }
                .buttonStyle(.pcPrimary)
                .accessibilityIdentifier("plan-start")
            }

            if plan.allDone {
                VStack(alignment: .leading, spacing: 8) {
                    Text(PlanCopy.allDone).font(PCFont.headingMD).foregroundStyle(PC.ink)
                    Button(plan.keepGoingAction) { router.startDrill(plan.practiceNext ? .practiceAhead : .due, app: app) }
                        .buttonStyle(.pcSecondary)
                }
            }
        }
        .pcCard(shadow: true)
        .overlay { ConfettiView(trigger: confetti) }
        .onChange(of: plan.allDone) { was, done in
            if done && !was {
                confetti += 1
                Haptics.unlock()
                Sounds.play(.achievement)
            }
        }
        .accessibilityIdentifier("plan-card")
    }

    private func act(on row: PlanStepRow, plan: DailyPlan) {
        if row.limitLocked {
            router.paywall = .dailyLimit(row.id == .openings ? .openings : row.id == .endgames ? .endgames : .positions)
            return
        }
        switch row.id {
        // An open step starts a plan run (it stops at the goal and moves on);
        // a finished one means "train more".
        case .train, .openings, .endgames:
            if row.state == .done {
                switch row.id {
                case .train: router.startDrill(plan.practiceNext ? .practiceAhead : .due, app: app)
                case .openings: router.startDrill(.openings, app: app)
                default: router.openEndgames()
                }
            } else {
                router.openPlanStep(row.id, app: app)
            }
        case .play:
            router.tab = .play
        case .lesson:
            openURL(APIConfig.siteURL.appendingPathComponent("courses"))
        }
    }
}

/// One stop on the plan path: the step's icon (a check once done), joined to
/// the next by a line that fills once both are done. The current one sits on gold.
private struct PlanStepView: View {
    let row: PlanStepRow
    var isCurrent = false
    var isFirst = false
    var isLast = false
    var nextDone = false
    let action: () -> Void
    @State private var pulse = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var done: Bool { row.state == .done }

    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            Icon(done ? .correct : row.id.icon, size: 40)
                .frame(width: 52, height: 52)
                .background(isCurrent ? PC.action.opacity(0.35) : PC.surface)
                .overlay { if isCurrent { Rectangle().strokeBorder(PC.ink, lineWidth: PC.border) } }
            .scaleEffect(isCurrent && pulse ? 1.06 : 1)
            .padding(.vertical, 5)
            .background(alignment: .center) {
                // The path: a segment above (from the previous node) and below (to the next).
                VStack(spacing: 0) {
                    Rectangle().fill(isFirst ? Color.clear : (done ? PC.correct : PC.ink.opacity(0.25)))
                    Color.clear.frame(height: 52)
                    Rectangle().fill(isLast ? Color.clear : (done && nextDone ? PC.correct : PC.ink.opacity(0.25)))
                }
                .frame(width: 4)
            }
            .onAppear {
                guard isCurrent, !reduceMotion else { return }
                withAnimation(.easeInOut(duration: 0.9).repeatForever(autoreverses: true)) { pulse = true }
            }

            VStack(alignment: .leading, spacing: 3) {
                Text(row.title)
                    .font(PCFont.headingMD)
                    .foregroundStyle(PC.ink)
                    .strikethrough(row.state == .done, color: PC.ink.opacity(0.5))
                HStack(spacing: 8) {
                    if let count = row.count { Text(count).font(PCFont.mono(13, .semibold)) }
                    if let detail = row.detail { Text(detail).font(PCFont.small).lineLimit(2) }
                }
                .foregroundStyle(PC.ink)
            }
            // Only shows at large text sizes, where the words outgrow the icon.
            .padding(.vertical, 6)
            Spacer(minLength: 4)
            trailing
        }
        .saturation(row.state == .locked || row.state == .idle ? 0.2 : 1)
        .redacted(reason: row.state == .loading ? .placeholder : [])
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("plan-step-\(row.id.rawValue)")
    }

    @ViewBuilder private var trailing: some View {
        switch row.state {
        case .locked:
            Glyph(.lock, size: 18).foregroundStyle(PC.ink).frame(width: 40)
        case .loading:
            EmptyView()
        default:
            if !row.action.isEmpty, row.state != .idle {
                Button(action: action) {
                    HStack(spacing: 4) {
                        if row.limitLocked { Glyph(.lock, size: 12) }
                        Text(row.actionShort ?? row.action)
                    }
                }
                .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                .accessibilityIdentifier("plan-action-\(row.id.rawValue)")
            }
        }
    }
}

/// Lifetime numbers; hidden until something is earned (no row of zeros).
private struct StatsStrip: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        if let totals = app.totals, totals.positions > 0 {
            HStack(spacing: 10) {
                StatTile(icon: .train, value: totals.positions.formatted(), label: "Positions trained")
                StatTile(icon: .today, value: totals.activeDays.formatted(), label: "Active days")
                StatTile(icon: .streak, value: (app.profile?.longestStreakDays ?? 0).formatted(), label: "Best streak")
            }
            .fixedSize(horizontal: false, vertical: true)
        }
    }
}

/// Bonus, never counted toward the plan: review a game from the last two
/// days (reviews.candidate), like the web plan card's extra line.
private struct ReviewBonusCard: View {
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @State private var candidate: ReviewCandidate?
    @State private var open: String?

    var body: some View {
        Group {
            if let candidate {
                HStack(spacing: 12) {
                    Icon(.review, size: 40)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Bonus: review a game").font(PCFont.bodyStrong)
                        Text("Your game vs \(candidate.opponent)").font(PCFont.small).lineLimit(1)
                    }
                    .foregroundStyle(PC.ink)
                    Spacer()
                    Button("Review") { open = candidate.gameId }
                        .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                        .accessibilityIdentifier("plan-review")
                }
                .pcCard(padding: 12)
            }
        }
        .task(id: app.counts?.gamesPlayedToday) { candidate = try? await API.reviewCandidate() }
        .fullScreenCover(item: Binding(get: { open.map(QuizTarget.init) }, set: { open = $0?.id })) { t in
            GameQuizView(gameId: t.id)
                .environment(app)
                .environment(router)
                .onDisappear { Task { candidate = try? await API.reviewCandidate() } }
        }
    }
}

private struct QuizTarget: Identifiable { let id: String }
