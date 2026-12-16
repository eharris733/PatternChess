import SwiftUI

// MARK: - Copy (the web's en.json eg.* / egDrill.* / playout.* strings)

@MainActor
private enum EGCopy {
    static func headline(_ s: EndgameScenarioRow) -> String {
        if s.deservedResult == "win" { return s.actualResult == "draw" ? "Winning, only drew" : "Winning, lost" }
        return "Holdable, lost"
    }

    static func task(_ s: EndgameScenarioRow) -> String {
        s.deservedResult == "win" ? "Convert this win." : "Hold this draw."
    }

    static func inGame(_ s: EndgameScenarioRow) -> String {
        let how = s.actualResult == "draw" ? "In the game you only drew." : "In the game you lost."
        return s.deservedResult == "win"
            ? "\(how) Play it out against the engine: deliver checkmate to rescue the point."
            : "\(how) Play it out against the engine: hold until the engine gives up on winning to rescue the half point."
    }

    static func passed(_ s: EndgameScenarioRow, _ session: EndgamePlayoutSession) -> String {
        if session.terminal == .checkmateByUser { return "Checkmate. Point rescued." }
        if s.deservedResult == "win" { return "Win secured. Point rescued." }
        return session.terminal != nil ? "Draw held. Half point rescued." : "The engine accepts the draw. Half point rescued."
    }

    static func failed(_ s: EndgameScenarioRow, _ session: EndgamePlayoutSession) -> String {
        if session.ending == .resigned { return "Resigned." }
        switch session.terminal {
        case .checkmateByOpponent: return "Checkmated. The point slipped away again."
        case .stalemate: return "Stalemate. The win slipped away."
        case .drawRule: return "Drawn by rule. The win slipped away."
        default: return s.deservedResult == "win" ? "That move gives up the win." : "That move gives up the draw."
        }
    }

    static func kept(_ s: EndgameScenarioRow) -> String {
        s.deservedResult == "win"
            ? "In the game this ended in a draw or loss. This time you kept the full point."
            : "In the game this ended in a loss. This time you kept the half point."
    }

    /// An eval from the user's side on chess's universal scale (+ good for
    /// White, − for Black), like the web's `whiteEvalText`: "+1.4", "-0.6", "M3", "-M2".
    static func whiteEval(_ userCp: Int, userColor: BoardSide) -> String {
        let cp = userColor == .white ? userCp : -userCp
        if WinningChances.isMateScore(cp) {
            let n = 10000 - abs(cp)
            let sign = cp < 0 ? "-" : ""
            return n >= 1 ? "\(sign)M\(n)" : "\(sign)M"
        }
        let p = Double(cp) / 100
        return (p > 0 ? "+" : "") + String(format: "%.1f", p)
    }

    /// The one fail rule, said once under the task.
    static let failRule = "Keep the eval on your side: a move that turns it against you starts over."
}

// MARK: - List

/// The Endgames screen (EndgamesRoute's list): dropped-point endgames grouped
/// by endgame type, with mastery, a status filter and "Review N due", which
/// plays the due ones one after another. Reads `AppModel` from the environment.
struct EndgamesView: View {
    /// Opened as a plan-run step: start the play-outs today's step needs right away.
    private let planRun: Bool

    init(planRun: Bool = false) {
        self.planRun = planRun
    }

    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(SyncCoordinator.self) private var sync
    @State private var planStarted = false
    @State private var rows: [EndgameScenarioRow]?
    @State private var loadError: Error?
    @State private var filter: ListFilter = .all
    @State private var typeFilter: EndgameType?
    @State private var visit = EndgameVisit()
    @State private var run: PlayoutRun?
    @State private var showPaywall = false

    enum ListFilter: Hashable { case all, due, bucket(SrBucket) }

    struct TypeSection: Identifiable {
        let type: EndgameType
        let items: [EndgameScenarioRow]
        var id: EndgameType { type }
    }

    struct PlayoutRun: Identifiable {
        let id = UUID()
        var scenarios: [EndgameScenarioRow]
        /// Plan run: play-outs today's step still needs.
        var planNeeded: Int? = nil
    }

    var body: some View {
        Group {
            if let rows {
                list(rows)
            } else if let loadError {
                PCErrorState(title: "Couldn't load your endgames", error: loadError) {
                    self.loadError = nil
                    Task {
                        await load()
                        startPlanRun()
                    }
                }
            } else {
                ScrollView { SkeletonCards(count: 5, height: 90).padding(16) }
            }
        }
        .pcScreen()
        .task {
            if rows == nil { await load() }
            startPlanRun()
            await verifyStarts()
        }
        .fullScreenCover(item: $run) { run in
            EndgamePlayoutView(run: run.scenarios, visit: visit, planNeeded: run.planNeeded) { updated in
                merge(updated)
                Task { await load() }
            }
            .environment(app)
            .environment(router)
        }
        .sheet(isPresented: $showPaywall) { PaywallView(reason: .dailyLimit(.endgames)) }
    }

    /// Re-check new starts on the phone (the web's verifier) while this list is
    /// open and nothing else needs the engine, then refresh the list.
    private func verifyStarts() async {
        guard let all = try? await API.endgameScenarios(),
              all.contains(where: { $0.verifiedAt == nil && $0.retiredAt == nil }) else { return }
        let changed = await EndgameScenarioStore.shared.verify(all) {
            run != nil || sync.phase == .importing || sync.phase == .analyzing
        }
        if changed, run == nil {
            rows = EndgameScenarioStore.shared.trainable((try? await API.endgameScenarios()) ?? rows ?? [])
        }
    }

    private func load() async {
        do {
            let store = EndgameScenarioStore.shared
            rows = store.trainable(try await store.scanAndList())
            loadError = nil
        } catch {
            if rows == nil { loadError = error }
        }
    }

    private func merge(_ updated: [EndgameScenarioRow]) {
        guard var current = rows else { return }
        for u in updated {
            if let i = current.firstIndex(where: { $0.id == u.id }) { current[i] = u }
        }
        rows = current
    }

    // MARK: Derived

    private func bucket(_ s: EndgameScenarioRow) -> SrBucket {
        SpacedRepetition.srBucket(
            timesAttempted: s.timesAttempted ?? 0, lastDrillFailed: s.lastDrillFailed ?? false, cycleNumber: s.cycle
        )
    }

    private func endgameType(_ s: EndgameScenarioRow) -> EndgameType { EndgameType.classify(fen: s.startFen) }

    /// Review order: the ones you just failed first, then the most overdue.
    private func byReviewPriority(_ a: EndgameScenarioRow, _ z: EndgameScenarioRow) -> Bool {
        let af = a.lastDrillFailed ?? false, zf = z.lastDrillFailed ?? false
        if af != zf { return af }
        return (a.nextDrillDate ?? .distantPast) < (z.nextDrillDate ?? .distantPast)
    }

    private var locked: Bool { app.quota.endgames.locked }

    private func begin(_ scenarios: [EndgameScenarioRow]) {
        guard !scenarios.isEmpty else { return }
        if locked { showPaywall = true; return }
        run = PlayoutRun(scenarios: scenarios)
    }

    /// Plan run: due ones first, then the least recently played as replays
    /// (never played first), skipping any already played today.
    private func startPlanRun() {
        guard planRun, !planStarted, let all = rows else { return }
        planStarted = true
        let plan = app.plan
        let needed = max(0, plan.endgamesGoal - plan.playoutsToday)
        guard needed > 0 else { return }
        if locked { showPaywall = true; return }
        let today = LocalDate.localDate(tz: app.tz)
        let playedToday: (EndgameScenarioRow) -> Bool = { s in
            s.lastPlayedDate.map { LocalDate.localDate(tz: app.tz, date: $0) == today } ?? false
        }
        let due = all.filter { $0.isDue() }.sorted(by: byReviewPriority)
        let replays = all
            .filter { !$0.isDue() && !playedToday($0) }
            .sorted { ($0.lastPlayedDate ?? .distantPast) < ($1.lastPlayedDate ?? .distantPast) }
        let queue = due + replays
        guard !queue.isEmpty else { return }
        run = PlayoutRun(scenarios: queue, planNeeded: needed)
    }

    // MARK: Layout

    @ViewBuilder private func list(_ all: [EndgameScenarioRow]) -> some View {
        let typed = all.filter { typeFilter == nil || endgameType($0) == typeFilter }
        let due = typed.filter { $0.isDue() }.sorted(by: byReviewPriority)
        let visible = typed.filter { s in
            switch filter {
            case .all: return true
            case .due: return s.isDue()
            case .bucket(let b): return bucket(s) == b
            }
        }
        let mastered = all.filter { bucket($0) == .mastered }.count
        let typeCounts = Dictionary(grouping: all, by: { endgameType($0) }).mapValues(\.count)

        ScrollView {
            LazyVStack(alignment: .leading, spacing: 16) {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Win back the points you dropped").font(PCFont.headingXL).foregroundStyle(PC.ink)
                        .fixedSize(horizontal: false, vertical: true)
                    Text("Endgames from your own games. Play each one out against the engine.")
                        .font(PCFont.body).foregroundStyle(PC.ink)
                        .fixedSize(horizontal: false, vertical: true)
                    if !all.isEmpty {
                        Text("\(mastered) of \(all.count) mastered")
                            .font(PCFont.mono(14, .semibold)).foregroundStyle(PC.ink)
                            .accessibilityIdentifier("endgame-stats")
                    }
                }

                if !due.isEmpty {
                    Button { begin(due) } label: {
                        HStack(spacing: 6) {
                            if locked { Glyph(.lock, size: 14) }
                            Text("Review \(due.count) due" + (typeFilter.map { " · \($0.label)" } ?? ""))
                        }
                    }
                    .buttonStyle(.pcPrimary)
                    .accessibilityIdentifier("review-due")
                }

                if locked { limitBanner }

                if all.isEmpty {
                    emptyCard
                } else {
                    if typeCounts.count > 1 {
                        chips {
                            chip("All types", count: all.count, on: typeFilter == nil) { typeFilter = nil }
                            ForEach(EndgameType.order.filter { typeCounts[$0] != nil }, id: \.self) { t in
                                chip(t.label, count: typeCounts[t] ?? 0, on: typeFilter == t) { typeFilter = t }
                            }
                        }
                    }
                    chips {
                        chip("All", count: typed.count, on: filter == .all) { filter = .all }
                        chip("Due", count: due.count, on: filter == .due) { filter = .due }
                        ForEach(SrBucket.allCases, id: \.self) { b in
                            chip(b.label, count: typed.filter { bucket($0) == b }.count, on: filter == .bucket(b)) {
                                filter = .bucket(b)
                            }
                        }
                    }

                    let sections = EndgameType.order.compactMap { t -> TypeSection? in
                        let items = visible.filter { endgameType($0) == t }
                        return items.isEmpty ? nil : TypeSection(type: t, items: items)
                    }
                    if sections.isEmpty {
                        PCEmptyState(title: "None here", icon: .endgames)
                    }
                    ForEach(sections) { section in
                        HStack(spacing: 4) {
                            Text(section.type.label).font(PCFont.headingMD)
                            Text("· \(section.items.count)").font(PCFont.mono(15))
                        }
                        .foregroundStyle(PC.ink)
                        .padding(.top, 4)
                        ForEach(section.items) { s in
                            ScenarioCard(scenario: s, bucket: bucket(s), locked: locked) { begin([s]) }
                        }
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
        }
        .refreshable { await load() }
    }

    private var emptyCard: some View {
        let noGames = (app.gameCount ?? 1) == 0
        return PCEmptyState(
            title: noGames ? "No games yet" : "No dropped endgames",
            message: noGames
                ? "Once your games are in, the endgames where you dropped points show up here."
                : "When a won or drawn endgame slips away, it shows up here.",
            icon: noGames ? .games : .clean
        )
    }

    private var limitBanner: some View {
        HStack(spacing: 12) {
            Icon(.lock, size: 40)
            VStack(alignment: .leading, spacing: 2) {
                Text("Today's endgames: done").font(PCFont.bodyStrong)
                if let resets = app.counts?.resetsAt { CountdownText(until: resets).font(PCFont.mono(13)) }
            }
            Spacer(minLength: 0)
            Button("Go unlimited") { showPaywall = true }
                .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
        }
        .foregroundStyle(PC.ink)
        .pcCard(padding: 12)
    }

    private func chips<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) { content() }.padding(.vertical, 2).padding(.horizontal, 16)
        }
        .padding(.horizontal, -16)
    }

    private func chip(_ label: String, count: Int, on: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text("\(label) · \(count)")
                .font(PCFont.pill)
                .foregroundStyle(on ? PC.paper : PC.ink)
                .padding(.horizontal, 12)
                .frame(minHeight: PC.tap)
                .background(on ? PC.ink : PC.surface)
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.hairline))
        }
        .buttonStyle(PCRowButtonStyle())
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

/// One scenario in the list: start position, headline, SR state, Play.
private struct ScenarioCard: View {
    let scenario: EndgameScenarioRow
    let bucket: SrBucket
    let locked: Bool
    let onPlay: () -> Void

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            ChessBoardView(
                fen: scenario.startFen,
                orientation: scenario.userColor == "black" ? .black : .white,
                showCoordinates: false,
                sounds: false
            )
            .frame(width: 120, height: 120)
            .allowsHitTesting(false)

            VStack(alignment: .leading, spacing: 8) {
                Text(EGCopy.headline(scenario)).font(PCFont.headingMD).foregroundStyle(PC.ink)
                FlowRow(spacing: 6) {
                    Pill(text: bucket.label)
                    if scenario.isDue() { Pill(text: "Due", fill: PC.action, fg: PC.onAction) }
                    if EndgameType.isOppositeColoredBishops(fen: scenario.startFen) {
                        Pill(text: "Opposite-coloured bishops", fill: PC.surface)
                    }
                }
                HStack(spacing: 8) {
                    MasteryDots(filled: min(scenario.cycle, SpacedRepetition.ladderLength), failed: scenario.lastDrillFailed ?? false)
                    if let n = scenario.attempts, n > 0 {
                        Text(n == 1 ? "1 attempt" : "\(n) attempts").font(PCFont.mono(13)).foregroundStyle(PC.ink)
                    }
                }
                Button(action: onPlay) {
                    HStack(spacing: 6) {
                        if locked { Glyph(.lock, size: 14) }
                        Text("Play")
                    }
                }
                .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                .accessibilityIdentifier("endgame-play")
            }
            Spacer(minLength: 0)
        }
        .pcCard(padding: 12)
    }
}

// MARK: - Play-out screen

/// A play-out against full-strength Stockfish (FINISH_RULES: deliver mate to
/// rescue a win; hold until a draw by rule or the engine accepts it), in the
/// drill screen's layout. Plays one scenario, or a "Review N due" run one
/// after another. Each finished play-out goes on the SR ladder (first attempt
/// per visit only), keeps the streak and refreshes today's counts.
/// Present it full screen (or push it); it dismisses itself. `onFinish`
/// gets the played rows, updated, when it closes.
struct EndgamePlayoutView: View {
    private let scenarios: [EndgameScenarioRow]
    private let onFinish: ([EndgameScenarioRow]) -> Void
    private let sharedVisit: EndgameVisit?

    private let planNeeded: Int?

    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    /// Plan run: play-outs finished on this run (first attempts), and the hand-off.
    @State private var planFinished = 0
    @State private var planHandoff = false
    @State private var index = 0
    @State private var session: EndgamePlayoutSession?
    @State private var updated: [String: EndgameScenarioRow] = [:]
    @State private var practiceDueAt: Date?
    @State private var ownVisit = EndgameVisit()
    @State private var confirmResign = false
    @State private var confetti = 0
    @State private var showPaywall = false
    @State private var blocked = false

    init(scenario: EndgameScenarioRow, onFinish: @escaping ([EndgameScenarioRow]) -> Void = { _ in }) {
        self.init(run: [scenario], visit: nil, onFinish: onFinish)
    }

    /// A run of scenarios ("Review N due"). Pass the list screen's `visit` so
    /// replays on the same visit stay practice. `planNeeded`: a plan run that
    /// hands off to the next step after that many finished play-outs.
    init(
        run: [EndgameScenarioRow],
        visit: EndgameVisit? = nil,
        planNeeded: Int? = nil,
        onFinish: @escaping ([EndgameScenarioRow]) -> Void = { _ in }
    ) {
        self.scenarios = run
        self.sharedVisit = visit
        self.planNeeded = planNeeded
        self.onFinish = onFinish
    }

    private var planGoalMet: Bool { planNeeded.map { planFinished >= $0 } ?? false }

    private var visit: EndgameVisit { sharedVisit ?? ownVisit }
    private var scenario: EndgameScenarioRow? {
        guard index < scenarios.count else { return nil }
        let s = scenarios[index]
        return updated[s.id] ?? s
    }
    private var remaining: Int { max(0, scenarios.count - index - 1) }

    var body: some View {
        VStack(spacing: 0) {
            header
            if planHandoff {
                planHandoffView
            } else if let scenario, let session {
                PlayoutBody(scenario: scenario, session: session, practiceDueAt: practiceDueAt)
                    .safeAreaInset(edge: .bottom) { actionBar(session) }
            } else if blocked {
                PCEmptyState(title: "Today's endgames: done", icon: .lock, actionTitle: "Go unlimited") { showPaywall = true }
            } else {
                PCLoadingFill()
            }
        }
        .pcScreen()
        .toolbar(.hidden, for: .navigationBar)
        .onAppear { if session == nil && !blocked { begin(at: 0) } }
        .onDisappear { session?.cancel() }
        .pcConfirm(
            isPresented: $confirmResign, title: "Resign this endgame?", message: "It counts as a miss.",
            confirm: "Resign", cancel: "Keep playing"
        ) { session?.resign() }
        .overlay { ConfettiView(trigger: confetti) }
        .sheet(isPresented: $showPaywall) { PaywallView(reason: .dailyLimit(.endgames)) }
    }

    private var header: some View {
        PCTopBar(title: "Endgame", icon: .endgames, leading: .close, leadingID: "endgame-close", onLeading: close) {
            Text(scenarios.count > 1 && !planHandoff ? "\(min(index + 1, total))/\(total)" : "")
                .font(PCFont.mono(14, .semibold))
                .foregroundStyle(PC.ink)
                .fixedSize()
        }
    }

    /// A plan run counts what today's step needs; a review counts the run.
    private var total: Int { planNeeded.map { max(index + 1, min($0, scenarios.count)) } ?? scenarios.count }

    // MARK: Flow

    private func begin(at i: Int) {
        guard i < scenarios.count else { close(); return }
        // Free players: playoutsPerDay(level) a day (retrying the current one is free).
        if app.quota.endgames.locked {
            blocked = session == nil
            showPaywall = true
            return
        }
        session?.cancel()
        index = i
        practiceDueAt = nil
        let row = updated[scenarios[i].id] ?? scenarios[i]
        let s = EndgamePlayoutSession(scenario: row)
        s.onFinish = { result in
            let first = visit.claimFirstAttempt(row.id)
            Task { @MainActor in
                if first { planFinished += 1 }
                let base = updated[row.id] ?? row
                let r = await EndgameResultRecorder.record(
                    row: base, success: result.success, isFirstAttempt: first, app: app
                )
                updated[row.id] = r.row
                if r.outcome.practice, result.success { practiceDueAt = base.nextDrillDate }
                // A pass that completes the plan step hands off after a beat
                // (the result stays readable); a miss waits for "Next".
                if result.success, planGoalMet {
                    try? await Task.sleep(for: .milliseconds(1500))
                    planHandoff = true
                }
            }
        }
        session = s
        s.start()
    }

    private func next() {
        if planGoalMet { planHandoff = true; return }
        begin(at: index + 1)
    }

    /// Endgames done: on to the next step (Play links out), or the plan is done.
    @ViewBuilder private var planHandoffView: some View {
        let plan = app.plan
        if let step = PlanRun.nextStep(after: .endgames, plan: plan) {
            let copy = PlanRun.copy(step, plan: plan)
            PlanInterstitialView(
                doneLine: PlanRun.doneLine(.endgames, plan: plan),
                nextTitle: copy.title,
                icon: step.icon,
                action: copy.action,
                auto: step != .lesson,
                onGo: {
                    switch step {
                    case .lesson:
                        openURL(APIConfig.siteURL.appendingPathComponent("courses"))
                        close()
                    default:
                        close()
                        router.showEndgames = false
                        Task { @MainActor in
                            try? await Task.sleep(for: .milliseconds(450))
                            router.openPlanStep(step, app: app)
                        }
                    }
                },
                onStop: close
            )
        } else {
            VStack(spacing: 16) {
                Spacer()
                Icon(.medal, size: 120)
                Text("Today's plan: done")
                    .font(PCFont.display)
                    .foregroundStyle(PC.ink)
                    .multilineTextAlignment(.center)
                    .accessibilityIdentifier("plan-run-done")
                Spacer()
                Button("Done") {
                    close()
                    router.showEndgames = false
                }
                .buttonStyle(.pcPrimary)
            }
            .padding(16)
            .frame(maxWidth: .infinity)
            .onAppear {
                confetti += 1
                Haptics.unlock()
                Sounds.play(.achievement)
            }
        }
    }

    private func close() {
        session?.cancel()
        onFinish(scenarios.compactMap { updated[$0.id] })
        dismiss()
    }

    // MARK: Action bar

    /// A plan run has its own count in the top bar.
    private var nextTitle: String {
        if planNeeded != nil { return remaining > 0 || planGoalMet ? "Next" : "Done" }
        return remaining > 0 ? "Next (\(remaining) left)" : "Done"
    }

    @ViewBuilder private func actionBar(_ session: EndgamePlayoutSession) -> some View {
        VStack(spacing: 10) {
            switch session.phase {
            case .idle, .solving, .judging, .thinking:
                HStack(spacing: 10) {
                    Button(session.hintLevel == 0 ? "Hint" : session.hintLevel == 1 ? "Show move" : "Hint used") {
                        session.hint()
                    }
                    .buttonStyle(.pc(.secondary))
                    .disabled(!session.canHint)
                    .accessibilityIdentifier("endgame-hint")
                    Button("Take back") { session.takeBack() }
                    .buttonStyle(.pc(.secondary))
                    .disabled(!session.canTakeBack)
                    .accessibilityIdentifier("endgame-takeback")
                    Button("Resign") { confirmResign = true }
                    .buttonStyle(.pc(.secondary))
                    .disabled(!session.isPlaying)
                    .accessibilityIdentifier("endgame-resign")
                }
            case .passed:
                Button(nextTitle) {
                    remaining > 0 || planGoalMet ? next() : close()
                }
                .buttonStyle(.pcPrimary)
                .accessibilityIdentifier("endgame-next")
            case .failed:
                if session.slip != nil {
                    Button("Retry from the mistake") { practiceDueAt = nil; session.retry(from: .slip) }
                        .buttonStyle(.pcPrimary)
                        .accessibilityIdentifier("endgame-retry-slip")
                }
                HStack(spacing: 10) {
                    Button("Restart") { practiceDueAt = nil; session.retry(from: .start) }
                        .buttonStyle(.pc(session.slip == nil ? .primary : .secondary))
                        .accessibilityIdentifier("endgame-restart")
                    Button(nextTitle) {
                        remaining > 0 || planGoalMet ? next() : close()
                    }
                    .buttonStyle(.pc(.secondary))
                    .accessibilityIdentifier("endgame-next")
                }
            }
        }
        .padding(.horizontal, 12)
        .padding(.top, 10)
        .padding(.bottom, 6)
        .background(PC.bg.ignoresSafeArea(edges: .bottom))
        .overlay(alignment: .top) { Rectangle().fill(PC.ink).frame(height: PC.border) }
    }
}

/// Whose move, the board, the message card and the details under it.
private struct PlayoutBody: View {
    let scenario: EndgameScenarioRow
    let session: EndgamePlayoutSession
    let practiceDueAt: Date?

    private var side: BoardSide { session.userColor }

    var body: some View {
        GeometryReader { geo in
            ScrollView {
                VStack(alignment: .leading, spacing: 10) {
                    sideRow
                    ChessBoardView(
                        fen: session.fen,
                        orientation: side,
                        lastMove: session.lastMove,
                        movable: session.acceptsInput ? side : nil,
                        arrows: arrows,
                        marks: marks,
                        onMove: { session.play($0) },
                        premove: session.premove,
                        onPremove: { session.queuePremove($0) }
                    )
                    // The message always shows under it without scrolling.
                    .frame(width: min(geo.size.width - 24, max(200, geo.size.height - 170)))
                    .frame(maxWidth: .infinity)
                    .accessibilityIdentifier("endgame-board")
                    messageCard
                    if session.phase == .failed, let slip = session.slip {
                        SlipCard(slip: slip, session: session)
                    }
                    if session.isPlaying { detailsCard }
                }
                .padding(.horizontal, 12)
                .padding(.top, 8)
                .padding(.bottom, 16)
            }
            .scrollBounceBehavior(.basedOnSize)
        }
    }

    private var sideRow: some View {
        HStack(spacing: 8) {
            Rectangle()
                .fill(side == .white ? Color.white : Color.black)
                .frame(width: 18, height: 18)
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.hairline))
            Text("You play \(side.label)" + (session.isPlaying ? (session.phase == .thinking ? ", opponent to move" : ", your move") : ""))
                .font(PCFont.bodyStrong)
                .foregroundStyle(PC.ink)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
                .accessibilityIdentifier("endgame-side")
            Spacer()
            Pill(text: scenario.deservedResult == "win" ? "Win" : "Draw")
        }
    }

    private var arrows: [BoardArrow] {
        guard session.hintLevel >= 2, let m = session.hintMove else { return [] }
        return [BoardArrow(from: m.from, to: m.to, color: PC.inaccuracy.opacity(0.8))]
    }

    private var marks: [BoardMark] {
        guard session.hintLevel == 1, let m = session.hintMove else { return [] }
        return [BoardMark(square: m.from, color: PC.inaccuracy.opacity(0.45))]
    }

    private var messageCard: some View {
        CoachCard(tone: session.phase == .passed ? .correct : session.phase == .failed ? .wrong : .neutral) {
            VStack(alignment: .leading, spacing: 4) {
                Text(headline)
                    .font(PCFont.headingMD)
                    .foregroundStyle(color)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("endgame-feedback")
                if let detail {
                    Text(detail).font(PCFont.small).fixedSize(horizontal: false, vertical: true)
                }
            }
            .frame(maxWidth: .infinity, minHeight: 46, alignment: .topLeading)
        }
        .animation(.easeOut(duration: 0.15), value: session.phase)
    }

    private var headline: String {
        switch session.phase {
        case .idle: return "Loading position…"
        case .solving: return session.settingUp ? "Setting up the position…" : EGCopy.task(scenario)
        case .judging: return "Checking your move…"
        case .thinking: return "The engine is thinking…"
        case .passed: return EGCopy.passed(scenario, session)
        case .failed: return EGCopy.failed(scenario, session)
        }
    }

    private var detail: String? {
        switch session.phase {
        case .solving:
            if session.engineError != nil { return "The engine stumbled. Keep playing." }
            if session.hintLevel == 1 { return "The highlighted piece makes the move." }
            if session.hintLevel == 2 { return "Hint shown." }
            return session.history.isEmpty ? EGCopy.inGame(scenario) + " " + EGCopy.failRule : nil
        case .passed:
            if let due = practiceDueAt {
                return "Practice. Mastery moves when it's due on \(due.formatted(date: .abbreviated, time: .omitted))."
            }
            return EGCopy.kept(scenario)
        default:
            return nil
        }
    }

    private var color: Color {
        switch session.phase {
        case .passed: PC.correctText
        case .failed: PC.incorrectText
        default: PC.ink
        }
    }

    /// What's left to do, and how the position stands.
    private var detailsCard: some View {
        HStack(alignment: .top, spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                Text(progressLine).font(PCFont.label).fixedSize(horizontal: false, vertical: true)
                Text(EndgameType.classify(fen: scenario.startFen).label).font(PCFont.small)
            }
            Spacer(minLength: 4)
            if let evalText { Text(evalText).font(PCFont.mono(18, .semibold)).accessibilityLabel("Evaluation \(evalText)") }
        }
        .foregroundStyle(PC.ink)
        .pcCard(padding: 12)
    }

    private var evalText: String? {
        session.refEval.map { "Eval " + EGCopy.whiteEval($0.scoreCp, userColor: session.userColor) }
    }

    private var progressLine: String {
        if session.target == .win { return "Deliver checkmate to win the point back." }
        let total = Adjudication.drawAcceptQuietPlies / 2
        let done = min(FenMaterial.halfmoveClock(session.fen) / 2, total)
        return "\(done) of \(total) quiet moves until the engine takes a draw."
    }
}

/// What went wrong: the move, the better one, what it cost, and the engine's
/// line after it. "Add to training queue" logs it as an endgame drill.
private struct SlipCard: View {
    let slip: EndgamePlayoutSession.Slip
    let session: EndgamePlayoutSession

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            (Text("You played ") + Text(slip.playedSan).font(PCFont.mono(15, .semibold))
                + Text(slip.bestSan == nil ? "." : ". Better was ")
                + Text(slip.bestSan ?? "").font(PCFont.mono(15, .semibold))
                + Text(slip.bestSan == nil ? "" : "."))
                .font(PCFont.body)
                .foregroundStyle(PC.ink)
            if let before = slip.refEvalAtSlip?.scoreCp, let after = slip.evalAfterSlip {
                VStack(alignment: .leading, spacing: 2) {
                    Text(session.target == .win
                         ? "This move gave up the win."
                         : "This move let the advantage slip: the position turned against you.")
                        .font(PCFont.body)
                        .fixedSize(horizontal: false, vertical: true)
                    Text("Eval \(EGCopy.whiteEval(before, userColor: session.userColor)) → \(EGCopy.whiteEval(-after, userColor: session.userColor))")
                        .font(PCFont.mono(14, .semibold))
                        .accessibilityIdentifier("slip-eval")
                }
                .foregroundStyle(PC.ink)
            }
            if let line = refutation {
                Text(session.target == .win ? "Why the win is gone" : "Why the draw is gone")
                    .font(PCFont.label).foregroundStyle(PC.ink)
                Text(line).font(PCFont.mono(13)).foregroundStyle(PC.ink)
                    .fixedSize(horizontal: false, vertical: true)
            }
            logButton
        }
        .pcCard(padding: 14)
    }

    private var refutation: String? {
        guard !slip.refutationPv.isEmpty,
              let m = UCIMove(slip.playedUci), let after = ChessLogic.apply(m, to: slip.fenBefore) else { return nil }
        let sans = ChessLogic.playLine(Array(slip.refutationPv.prefix(8)), from: after.fen).map(\.san)
        return sans.isEmpty ? nil : ChessLogic.numbered(sans, from: after.fen)
    }

    @ViewBuilder private var logButton: some View {
        switch session.slipLog {
        case .unavailable:
            EmptyView()
        case .saved:
            Text("Added to your training queue.").font(PCFont.label).foregroundStyle(PC.correctText)
        case .idle, .saving, .error:
            Button(session.slipLog == .saving ? "Adding…" : session.slipLog == .error ? "Couldn't save. Try again" : "Add to training queue") {
                Task { await session.logSlip() }
            }
            .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
            .disabled(session.slipLog == .saving)
            .accessibilityIdentifier("endgame-log-slip")
        }
    }
}
