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
                FreshBlundersCard()
                if !app.isSupporter { UsageMeter() }
                PlanCard()
                ReviewBonusCard()
                StatsStrip()
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
        }
        .refreshable { await app.refresh() }
        .pcScreen()
        .toolbar(.hidden, for: .navigationBar)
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
                .font(PCFont.headingLG)
                .foregroundStyle(PC.ink)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
            Spacer()
            if app.isSignedOut {
                // Guest mode: the account button is the way to sign in.
                Button("Sign in") { router.askToSignIn() }
                    .buttonStyle(.pc(.ink, fullWidth: false))
                    .accessibilityIdentifier("guest-sign-in")
            } else {
                StreakBadge()
                Button { router.showAccount = true } label: {
                    AccountGlyph(name: app.profile?.displayName)
                }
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
    @State private var flicker = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let status = app.streakStatus
        let days = status.alive ? (app.profile?.currentStreakDays ?? 0) : 0
        HStack(spacing: 4) {
            Image(systemName: "flame.fill")
                .foregroundStyle(status.trainedToday ? PC.incorrect : PC.ink.opacity(0.35))
                .symbolEffect(.bounce, value: days)
                .scaleEffect(status.trainedToday && flicker ? 1.12 : 1, anchor: .bottom)
                .onAppear {
                    guard status.trainedToday, !reduceMotion else { return }
                    withAnimation(.easeInOut(duration: 0.6).repeatForever(autoreverses: true)) { flicker = true }
                }
            Text("\(days)")
                .font(PCFont.mono(15, .semibold))
                .foregroundStyle(PC.ink)
            if let freezes = app.profile?.streakFreezes, freezes > 0 {
                Image(systemName: "snowflake")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(PC.inaccuracy)
                if freezes > 1 { Text("\(freezes)").font(PCFont.mono(12)).foregroundStyle(PC.ink) }
            }
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 5)
        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: 1))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(days) day streak")
    }
}

/// Sync status (the web's SyncIndicator pill): live while importing or
/// analyzing, then "N new games synced" once, hidden when nothing happened.
private struct SyncPill: View {
    @Environment(SyncCoordinator.self) private var sync

    var body: some View {
        if sync.running || (sync.phase == .done && sync.newGames > 0) || sync.phase == .failed {
            HStack(spacing: 8) {
                if sync.running {
                    PCLoader(size: 16)
                } else {
                    Image(systemName: sync.phase == .failed ? "exclamationmark.triangle" : "checkmark.circle.fill")
                        .foregroundStyle(sync.phase == .failed ? PC.incorrect : PC.correct)
                }
                Text(sync.statusLine).font(PCFont.mono(12, .medium)).lineLimit(1)
                Spacer()
                if sync.blundersFound > 0 {
                    Text("+\(sync.blundersFound) positions").font(PCFont.mono(12, .semibold))
                }
            }
            .foregroundStyle(PC.ink)
            .padding(.horizontal, 10)
            .padding(.vertical, 7)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: 1))
            .accessibilityIdentifier("sync-pill")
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
                        Text("Unlocks in \(DailyLimit.formatCountdown(until: resets))").font(PCFont.mono(12))
                    }
                }
                Spacer()
                Button("Go unlimited") { router.paywall = .dailyLimit(.positions) }
                    .buttonStyle(.pc(.ink, fullWidth: false))
            } else {
                Text("Blunders today").font(PCFont.label)
                Spacer()
                Text("\(q.used)/\(q.limit)").font(PCFont.mono(14, .semibold))
            }
        }
        .foregroundStyle(PC.ink)
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .background(PC.surface3)
        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: 1))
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
                Text(plan.allDone ? "Plan done" : "\(plan.stepsDone)/\(plan.stepsTotal) done")
                    .font(PCFont.mono(13, .semibold))
            }
            .foregroundStyle(PC.ink)
            PCProgressBar(value: plan.stepsTotal > 0 ? Double(plan.stepsDone) / Double(plan.stepsTotal) : 0)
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

            if !plan.allDone, !plan.restPending, let next = plan.nextStep, next != .lesson {
                Button(plan.stepsDone == 0 ? "Start today's plan" : "Continue today's plan") {
                    router.openPlanStep(next, app: app)
                }
                .buttonStyle(.pcPrimary)
                .accessibilityIdentifier("plan-start")
            }

            if plan.allDone {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Plan done. Keep going?").font(PCFont.headingMD).foregroundStyle(PC.ink)
                    Button("Practice ahead") { router.startDrill(.practiceAhead, app: app) }
                        .buttonStyle(.pcSecondary)
                }
            }
        }
        .pcCard()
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

/// One stop on the plan path: a node (done = green check, current = gold and
/// pulsing) joined to the next by a line that fills once both are done.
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
            ZStack {
                Rectangle().fill(done ? PC.correct : isCurrent ? PC.accentLight : PC.surface3)
                Image(systemName: done ? "checkmark" : icon)
                    .font(.system(size: 16, weight: .bold))
                    .foregroundStyle(done ? Color.white : PC.ink)
            }
            .frame(width: 42, height: 42)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
            .background(Rectangle().fill(PC.ink).offset(x: isCurrent ? 2 : 0, y: isCurrent ? 2 : 0))
            .scaleEffect(isCurrent && pulse ? 1.06 : 1)
            .padding(.vertical, 8)
            .background(alignment: .center) {
                // The path: a segment above (from the previous node) and below (to the next).
                VStack(spacing: 0) {
                    Rectangle().fill(isFirst ? Color.clear : (done ? PC.correct : PC.ink.opacity(0.25)))
                    Color.clear.frame(height: 42)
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
                    if let count = row.count { Text(count).font(PCFont.mono(12, .semibold)) }
                    if let detail = row.detail { Text(detail).font(PCFont.small).lineLimit(2) }
                }
                .foregroundStyle(PC.ink)
            }
            Spacer(minLength: 4)
            trailing
        }
        .opacity(row.state == .locked || row.state == .idle ? 0.6 : 1)
        .redacted(reason: row.state == .loading ? .placeholder : [])
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("plan-step-\(row.id.rawValue)")
    }

    @ViewBuilder private var trailing: some View {
        switch row.state {
        case .locked:
            Image(systemName: "lock.fill").foregroundStyle(PC.ink)
        case .loading:
            EmptyView()
        default:
            if !row.action.isEmpty, row.state != .idle {
                Button(action: action) {
                    HStack(spacing: 4) {
                        if row.limitLocked { Image(systemName: "lock.fill").font(.system(size: 10)) }
                        Text(row.actionShort ?? row.action)
                    }
                }
                .buttonStyle(.pc(row.state == .done ? .secondary : .primary, fullWidth: false))
                .accessibilityIdentifier("plan-action-\(row.id.rawValue)")
            }
        }
    }

    private var icon: String {
        switch row.id {
        case .lesson: "play.rectangle"
        case .train: "target"
        case .openings: "book.closed"
        case .endgames: "crown"
        case .play: "figure.play"
        }
    }
}

/// Lifetime numbers; hidden until something is earned (no row of zeros).
private struct StatsStrip: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        if let totals = app.totals, totals.positions > 0 {
            // Equal-height tiles, top-aligned, when one label wraps.
            HStack(alignment: .top, spacing: 10) {
                stat(totals.positions, "positions trained")
                stat(totals.activeDays, "active days")
                stat(app.profile?.longestStreakDays ?? 0, "best streak")
            }
            .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func stat(_ value: Int, _ label: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            CountUp(value: value, font: PCFont.mono(20, .semibold))
            Text(label).font(PCFont.small)
        }
        .foregroundStyle(PC.ink)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .pcCard(padding: 12, shadow: false)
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
                    Image(systemName: "questionmark.circle")
                        .font(.system(size: 18, weight: .semibold))
                        .foregroundStyle(PC.ink)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Bonus: review a game").font(PCFont.label)
                        Text("Your game vs \(candidate.opponent)").font(PCFont.small).lineLimit(1)
                    }
                    .foregroundStyle(PC.ink)
                    Spacer()
                    Button("Review") { open = candidate.gameId }
                        .buttonStyle(.pc(.secondary, fullWidth: false))
                        .accessibilityIdentifier("plan-review")
                }
                .padding(12)
                .overlay(Rectangle().strokeBorder(PC.ink.opacity(0.4), style: StrokeStyle(lineWidth: 1.5, dash: [5, 4])))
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
