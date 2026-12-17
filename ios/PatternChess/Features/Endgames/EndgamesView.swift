import SwiftUI

// MARK: - Copy (the web's en.json eg.* / egDrill.* strings, verbatim)

@MainActor
enum EGCopy {
    static let pageTitle = "Endgames you let slip"
    static let noGames = "No games yet. Once your chess.com or Lichess games are synced and analyzed, this tab finds the endgames where you dropped points so you can replay them."
    static let noneDropped = "No dropped endgames found. You converted your winning endgames, and the endgame slips we found came in games you weren't winning. Nice."
    static let introBody = "These are endgames from your games where you dropped points. Play them out against a bot rated about 200 above you."

    /// `eg.typeOne.*`: one scenario's type ("Rook endgame").
    static func typeOne(_ t: EndgameType) -> String {
        switch t {
        case .pawn: "Pawn endgame"
        case .rook: "Rook endgame"
        case .minor: "Minor-piece endgame"
        case .queen: "Queen endgame"
        case .rookMinor: "Rook + minor piece"
        case .queenMinor: "Queen + minor piece"
        case .mixed: "Mixed"
        }
    }

    /// `eg.pill.*` / `eg.goal.*`.
    static func goal(_ target: Adjudication.Target, prefixed: Bool) -> String {
        switch (target, prefixed) {
        case (.win, false): "Win it"
        case (.draw, false): "Hold the draw"
        case (.win, true): "Goal: win it"
        case (.draw, true): "Goal: hold the draw"
        }
    }

    /// `eg.goal.mateBot` / `eg.goal.drawBot` without the name.
    static func goalVerb(_ target: Adjudication.Target) -> String {
        target == .win ? "Checkmate" : "Draw against"
    }

    /// `eg.opponentOption` / `eg.opponentDefault`.
    static func opponentOption(_ bot: Bot, isDefault: Bool) -> String {
        isDefault ? "\(bot.name) (\(bot.elo)) · you + 200" : "\(bot.name) (\(bot.elo))"
    }

    /// `eg.result.*` under a pass.
    static func passedDetail(_ s: EndgamePlayoutSession, botName: String) -> String {
        let moves = max(1, s.history.count)
        if s.terminal == .checkmateByUser { return moves == 1 ? "checkmate in 1 move" : "checkmate in \(moves) moves" }
        if s.terminal != nil { return moves == 1 ? "a draw in 1 move" : "a draw in \(moves) moves" }
        if s.adjudication == .resigned { return "\(botName) resigned" }
        return "\(botName) accepted the draw"
    }

    /// The failed play-out with no slip to name (`failedMessage`).
    static func failedMessage(_ s: EndgamePlayoutSession) -> String {
        switch s.terminal {
        case .checkmateByOpponent: "Checkmated — the point slipped away again."
        case .stalemate: "Stalemate — the win slipped away."
        case .drawRule: "Drawn by rule — the win slipped away."
        default: s.target == .win ? "That move gives up the win." : "That move gives up the draw."
        }
    }

    /// `LOST_AFTER_SLIP_CP`: a dropped win the engine scores below this (user's view) reads "Lost", not "Draw".
    static let lostAfterSlipCp = 150

    /// `eg.result.won/held/draw/lost`.
    static func verdict(_ s: EndgamePlayoutSession) -> String {
        if s.phase == .passed { return s.target == .win ? "Won" : "Held" }
        let after = s.slip?.evalAfterSlip
        let failedWinIsDraw = s.target == .win && s.terminal != .checkmateByOpponent
            && (s.terminal == .stalemate || s.terminal == .drawRule || after == nil || -(after ?? 0) > -lostAfterSlipCp)
        return failedWinIsDraw ? "Draw" : "Lost"
    }

    static func comesBack(days: Int) -> String {
        days == 1 ? "It comes back tomorrow." : "It comes back in \(days) days."
    }

    static func shortDate(_ d: Date) -> String {
        d.formatted(.dateTime.month(.abbreviated).day())
    }
}

/// "Win it" / "Hold the draw": green for a dropped win, gold for a dropped draw.
struct EndgameGoalPill: View {
    let target: Adjudication.Target
    var prefixed = false

    var body: some View {
        let color = target == .win ? PC.correctText : PC.mistakeText
        Text(EGCopy.goal(target, prefixed: prefixed))
            .font(PCFont.pill)
            .foregroundStyle(color)
            .lineLimit(1)
            .fixedSize()
            .padding(.horizontal, 8)
            .padding(.vertical, 4)
            .overlay(Rectangle().strokeBorder(color, lineWidth: PC.border))
            .accessibilityIdentifier("endgame-goal-pill")
    }
}

extension API {
    /// Opponent names for the scenario cards (`games.byIds`, the caller's own games).
    static func gameOpponents(ids: [String]) async throws -> [String: String] {
        struct Row: Decodable { var id: String; var opponent: String? }
        var out: [String: String] = [:]
        for start in stride(from: 0, to: ids.count, by: 100) {
            let chunk = Array(ids[start..<min(start + 100, ids.count)])
            let rows = try await RPCClient.shared.call(
                "games.byIds", ["ids": .array(chunk.map { .string($0) })], as: [Row].self
            )
            for r in rows { if let o = r.opponent, !o.isEmpty { out[r.id] = o } }
        }
        return out
    }
}

// MARK: - List

/// The Endgames screen (EndgamesRoute's list): "Endgames you let slip", one
/// endgame-type filter, a "Due today" row and a "Win it" / "Hold the draw"
/// card per scenario. Play-outs are against a Play bot at your rating + 200;
/// the first visit starts the one with the fewest pieces under a one-time
/// bubble. Reads `AppModel` from the environment.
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
    @State private var introChecked = false
    @State private var rows: [EndgameScenarioRow]?
    @State private var opponents: [String: String] = [:]
    @State private var rating: Int?
    @State private var pick: String?
    @State private var pickLoaded = false
    @State private var loadError: Error?
    @State private var typeFilter: EndgameType?
    @State private var shown = Self.page
    @State private var visit = EndgameVisit()
    @State private var run: PlayoutRun?
    @State private var showPaywall = false

    /// Cards rendered before "Show more".
    static let page = 24

    struct PlayoutRun: Identifiable {
        let id = UUID()
        var scenarios: [EndgameScenarioRow]
        /// Plan run: play-outs today's step still needs.
        var planNeeded: Int? = nil
        /// "Start" on Due today: Next due walks the run.
        var review = false
        /// First visit: the bubble over the first board.
        var intro = false
    }

    private var userId: String? {
        #if DEBUG
        if EndgamesFixture.active { return EndgamesFixture.userId }
        #endif
        return app.profile?.id
    }

    private var playerRating: Int { rating ?? EndgameOpponent.fallbackRating }
    private var defaultOpponent: EndgameOpponent? { EndgameOpponent.defaultFor(rating: playerRating) }
    private var opponent: EndgameOpponent? { EndgameOpponent.resolve(rating: playerRating, pick: pick) }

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
                        startIntro()
                    }
                }
            } else {
                ScrollView { SkeletonCards(count: 5, height: 90).padding(16) }
            }
        }
        .pcScreen()
        .task {
            if !pickLoaded {
                pick = EndgameOpponent.savedPick(userId: userId)
                pickLoaded = true
            }
            if rows == nil { await load() }
            startPlanRun()
            startIntro()
            await verifyStarts()
        }
        .fullScreenCover(item: $run) { run in
            EndgamePlayoutView(
                run: run.scenarios, visit: visit, planNeeded: run.planNeeded, review: run.review, intro: run.intro,
                opponent: opponent, defaultOpponent: defaultOpponent,
                onPick: { id in
                    let next = id == defaultOpponent?.bot.id ? nil : id
                    EndgameOpponent.savePick(next, userId: userId)
                    pick = next
                }
            ) { updated in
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
        #if DEBUG
        if EndgamesFixture.active { return }
        #endif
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
        #if DEBUG
        if EndgamesFixture.active {
            if rows == nil { rows = EndgamesFixture.rows }
            opponents = EndgamesFixture.opponents
            rating = EndgamesFixture.rating
            return
        }
        #endif
        do {
            let store = EndgameScenarioStore.shared
            let loaded = store.trainable(try await store.scanAndList())
            rows = loaded
            loadError = nil
            let missing = Array(Set(loaded.map(\.gameId)).subtracting(opponents.keys))
            if !missing.isEmpty, let names = try? await API.gameOpponents(ids: missing) {
                opponents.merge(names) { _, new in new }
            }
        } catch {
            if rows == nil { loadError = error }
        }
        if rating == nil { rating = await EndgameOpponentRating.load() }
    }

    private func merge(_ updated: [EndgameScenarioRow]) {
        guard var current = rows else { return }
        for u in updated {
            if let i = current.firstIndex(where: { $0.id == u.id }) { current[i] = u }
        }
        rows = current
    }

    // MARK: Derived

    private func endgameType(_ s: EndgameScenarioRow) -> EndgameType { EndgameType.classify(fen: s.startFen) }

    private func target(_ s: EndgameScenarioRow) -> Adjudication.Target { s.deservedResult == "draw" ? .draw : .win }

    private func playable(_ s: EndgameScenarioRow) -> Bool {
        Adjudication.playoutStartProblem(fen: s.startFen, userColor: s.userColor == "black" ? .black : .white) == nil
    }

    /// "Rook endgame vs temp17".
    private func describe(_ s: EndgameScenarioRow) -> String {
        let type = EGCopy.typeOne(endgameType(s))
        return opponents[s.gameId].map { "\(type) vs \($0)" } ?? type
    }

    /// Review order: the ones you just failed first, then the most overdue.
    private func byReviewPriority(_ a: EndgameScenarioRow, _ z: EndgameScenarioRow) -> Bool {
        let af = a.lastDrillFailed ?? false, zf = z.lastDrillFailed ?? false
        if af != zf { return af }
        return (a.nextDrillDate ?? .distantPast) < (z.nextDrillDate ?? .distantPast)
    }

    private var locked: Bool { app.quota.endgames.locked }

    private func begin(_ scenarios: [EndgameScenarioRow], review: Bool = false) {
        guard !scenarios.isEmpty else { return }
        if locked { showPaywall = true; return }
        run = PlayoutRun(scenarios: scenarios, review: review)
    }

    /// Plan run: due ones first, then the least recently played as replays
    /// (never played first), skipping any already played today. On the first
    /// visit the one with the fewest pieces goes first, under the bubble.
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
        let candidates = all.filter(playable)
        let due = candidates.filter { $0.isDue() }.sorted(by: byReviewPriority)
        let replays = candidates
            .filter { !$0.isDue() && !playedToday($0) }
            .sorted { ($0.lastPlayedDate ?? .distantPast) < ($1.lastPlayedDate ?? .distantPast) }
        var queue = due + replays
        guard !queue.isEmpty else { return }
        var intro = false
        if EndgamesIntro.pending(userId: userId),
           let easiest = EndgamesIntro.fewestPieces(Array(queue.prefix(needed)), fen: \.startFen),
           let i = queue.firstIndex(of: easiest) {
            queue.remove(at: i)
            queue.insert(easiest, at: 0)
            EndgamesIntro.finish(userId: userId)
            intro = true
        }
        introChecked = true
        run = PlayoutRun(scenarios: queue, planNeeded: needed, intro: intro)
    }

    /// First visit outside a plan run: start the easiest play-out by itself.
    private func startIntro() {
        guard !introChecked, !planRun, run == nil, let all = rows else { return }
        introChecked = true
        guard EndgamesIntro.pending(userId: userId), !locked,
              let easiest = EndgamesIntro.fewestPieces(all.filter(playable), fen: \.startFen) else { return }
        EndgamesIntro.finish(userId: userId)
        run = PlayoutRun(scenarios: [easiest], intro: true)
    }

    // MARK: Layout

    @ViewBuilder private func list(_ all: [EndgameScenarioRow]) -> some View {
        let typeCounts = Dictionary(grouping: all, by: { endgameType($0) }).mapValues(\.count)
        let typed = all.filter { typeFilter == nil || endgameType($0) == typeFilter }
        let due = typed.filter { $0.isDue() }.sorted(by: byReviewPriority)
        let soonest = due.isEmpty
            ? typed.min { ($0.nextDrillDate ?? .distantPast) < ($1.nextDrillDate ?? .distantPast) }
            : nil
        let order = EndgameType.order
        let cards = typed.sorted { a, z in
            let ai = order.firstIndex(of: endgameType(a)) ?? 0, zi = order.firstIndex(of: endgameType(z)) ?? 0
            if ai != zi { return ai < zi }
            return (a.createdAt ?? "") > (z.createdAt ?? "")
        }

        ScrollView {
            LazyVStack(alignment: .leading, spacing: 16) {
                Text(EGCopy.pageTitle)
                    .font(PCFont.headingXL)
                    .foregroundStyle(PC.ink)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("endgames-title")

                // The type filter only when there is more than one type to pick.
                if typeCounts.count > 1 || typeFilter != nil {
                    typeMenu(typeCounts, total: all.count)
                }

                if locked { limitBanner }

                if !typed.isEmpty {
                    dueRow(due: due, soonest: soonest)
                }

                if all.isEmpty {
                    emptyCard
                } else {
                    ForEach(cards.prefix(shown)) { s in
                        ScenarioCard(
                            scenario: s, type: EGCopy.typeOne(endgameType(s)), target: target(s),
                            opponent: opponents[s.gameId], locked: locked
                        ) { begin([s]) }
                    }
                    if cards.count > shown {
                        Button("Show more (\(cards.count - shown) left)") { shown += Self.page }
                            .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                            .frame(maxWidth: .infinity)
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
        }
        .refreshable { await load() }
        .onChange(of: typeFilter) { shown = Self.page }
    }

    private func typeMenu(_ counts: [EndgameType: Int], total: Int) -> some View {
        Menu {
            Button("All types (\(total))") { typeFilter = nil }
            ForEach(EndgameType.order.filter { counts[$0] != nil }, id: \.self) { t in
                Button("\(t.label) (\(counts[t] ?? 0))") { typeFilter = t }
            }
        } label: {
            HStack(spacing: 6) {
                Text(typeFilter.map { "\($0.label) (\(counts[$0] ?? 0))" } ?? "All types (\(total))")
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                Spacer(minLength: 4)
                Glyph(.down, size: 11)
            }
            .font(PCFont.mono(14, .bold))
            .foregroundStyle(PC.ink)
            .padding(.horizontal, 12)
            .frame(maxWidth: .infinity, minHeight: PC.tap)
            .background(PC.surface)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
        }
        .accessibilityLabel("Filter by endgame type")
        .accessibilityIdentifier("endgame-type-filter")
    }

    @ViewBuilder private func dueRow(due: [EndgameScenarioRow], soonest: EndgameScenarioRow?) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Due today: \(due.count)").font(PCFont.headingMD)
                if let first = due.first {
                    Text(opponent.map { "\(describe(first)) · against \($0.bot.name) (\($0.bot.elo))" } ?? describe(first))
                        .font(PCFont.small)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("endgames-due-next")
                } else if let soonest, let date = soonest.nextDrillDate {
                    Text("Next: \(describe(soonest)) · back on \(EGCopy.shortDate(date))")
                        .font(PCFont.small)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("endgames-due-next")
                }
            }
            .foregroundStyle(PC.ink)
            if !due.isEmpty {
                Button { begin(due, review: true) } label: {
                    HStack(spacing: 6) {
                        if locked { Glyph(.lock, size: 14) }
                        Text("Start")
                    }
                }
                .buttonStyle(.pcPrimary)
                .accessibilityIdentifier("review-due")
            } else if let soonest {
                Button { begin([soonest]) } label: {
                    HStack(spacing: 6) {
                        if locked { Glyph(.lock, size: 14) }
                        Text("Practice")
                    }
                }
                .buttonStyle(.pc(.secondary))
                .accessibilityIdentifier("practice-next")
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .pcCard(padding: 14)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("endgames-due")
    }

    @ViewBuilder private var emptyCard: some View {
        if (app.gameCount ?? 1) == 0 {
            PCEmptyState(title: "No games yet", message: EGCopy.noGames, icon: .games, actionTitle: "Connect an account") {
                router.showEndgames = false
                Task { @MainActor in
                    try? await Task.sleep(for: .milliseconds(450))
                    router.showAccount = true
                }
            }
        } else {
            Text(EGCopy.noneDropped)
                .font(PCFont.body)
                .foregroundStyle(PC.ink)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .pcCard(padding: 14)
        }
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
}

/// One scenario: the start position, the goal, its type, the game it came from, Play.
private struct ScenarioCard: View {
    let scenario: EndgameScenarioRow
    let type: String
    let target: Adjudication.Target
    let opponent: String?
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
            .frame(width: 104, height: 104)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
            .allowsHitTesting(false)

            VStack(alignment: .leading, spacing: 6) {
                EndgameGoalPill(target: target)
                Text(type).font(PCFont.bodyStrong).foregroundStyle(PC.ink)
                Text(opponent.map { "from your game vs \($0)" } ?? "Unknown game")
                    .font(PCFont.small)
                    .foregroundStyle(PC.ink)
                    .lineLimit(2)
                    .fixedSize(horizontal: false, vertical: true)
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
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("endgame-card")
    }
}

// MARK: - Play-out screen

/// A play-out against a Play bot at your rating + 200 (FINISH_RULES: a win
/// ends only at checkmate; a draw holds by rule or when the engine accepts
/// it), full-strength Stockfish judging every move in the background. Plays
/// one scenario, a "Due today" run, or a plan run. Each finished play-out
/// goes on the SR ladder (first attempt per visit only; one with a take back
/// is practice), keeps the streak and refreshes today's counts. Present it
/// full screen; it dismisses itself. `onFinish` gets the played rows, updated.
struct EndgamePlayoutView: View {
    private let scenarios: [EndgameScenarioRow]
    private let onFinish: ([EndgameScenarioRow]) -> Void
    private let sharedVisit: EndgameVisit?
    private let planNeeded: Int?
    private let review: Bool
    private let defaultOpponent: EndgameOpponent?
    private let onPick: (String) -> Void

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
    @State private var note: ResultNote?
    @State private var ownVisit = EndgameVisit()
    @State private var confetti = 0
    @State private var showPaywall = false
    @State private var blocked = false
    @State private var opponent: EndgameOpponent?
    @State private var introShowing: Bool
    /// Which move of the slip sentence is on the board (nil = the play-out's own board).
    @State private var slipView: SlipView?

    /// What the finished play-out means for the ladder, shown under the result.
    enum ResultNote: Equatable { case tookBack, practice(Date), comesBack(Int) }

    init(scenario: EndgameScenarioRow, onFinish: @escaping ([EndgameScenarioRow]) -> Void = { _ in }) {
        self.init(run: [scenario], onFinish: onFinish)
    }

    /// A run of scenarios. Pass the list screen's `visit` so replays on the
    /// same visit stay practice. `planNeeded`: a plan run that hands off to the
    /// next step after that many finished play-outs. `review`: "Due today"'s
    /// run (its pass button says "Next due"). `intro`: the first visit's bubble.
    init(
        run: [EndgameScenarioRow],
        visit: EndgameVisit? = nil,
        planNeeded: Int? = nil,
        review: Bool = false,
        intro: Bool = false,
        opponent: EndgameOpponent? = nil,
        defaultOpponent: EndgameOpponent? = nil,
        onPick: @escaping (String) -> Void = { _ in },
        onFinish: @escaping ([EndgameScenarioRow]) -> Void = { _ in }
    ) {
        self.scenarios = run
        self.sharedVisit = visit
        self.planNeeded = planNeeded
        self.review = review
        let fallback = defaultOpponent ?? EndgameOpponent.defaultFor(rating: EndgameOpponent.fallbackRating)
        self.defaultOpponent = fallback
        self.onPick = onPick
        self.onFinish = onFinish
        _opponent = State(initialValue: opponent ?? fallback)
        _introShowing = State(initialValue: intro)
    }

    private var planGoalMet: Bool { planNeeded.map { planFinished >= $0 } ?? false }

    private var visit: EndgameVisit { sharedVisit ?? ownVisit }
    private var scenario: EndgameScenarioRow? {
        guard index < scenarios.count else { return nil }
        let s = scenarios[index]
        return updated[s.id] ?? s
    }
    private var remaining: Int { max(0, scenarios.count - index - 1) }
    private var botName: String { opponent?.bot.name ?? "The bot" }

    var body: some View {
        VStack(spacing: 0) {
            header
            if planHandoff {
                planHandoffView
            } else if let scenario, let session {
                PlayoutBody(
                    scenario: scenario, session: session, opponent: opponent, defaultOpponent: defaultOpponent,
                    note: note, introShowing: $introShowing, slipView: $slipView,
                    onPick: pickOpponent
                )
                .safeAreaInset(edge: .bottom) { actionBar(session) }
            } else if blocked {
                PCEmptyState(title: "Today's endgames: done", icon: .lock, actionTitle: "Go unlimited") { showPaywall = true }
            } else {
                PCLoadingFill()
            }
        }
        .pcScreen()
        .toolbar(.hidden, for: .navigationBar)
        .onAppear {
            opponent?.preload()
            if session == nil && !blocked { begin(at: 0) }
        }
        .onDisappear { session?.cancel() }
        .onChange(of: session?.phase) { slipView = nil }
        .onChange(of: session?.history.count) { if (session?.history.count ?? 0) > 0 { introShowing = false } }
        .overlay { ConfettiView(trigger: confetti) }
        .sheet(isPresented: $showPaywall) { PaywallView(reason: .dailyLimit(.endgames)) }
    }

    /// "Endgames", or "Endgames · 1 of 3" on a plan run.
    private var header: some View {
        let title: String
        if let planNeeded, !planHandoff {
            title = "Endgames · \(index + 1) of \(max(index + 1, min(planNeeded, scenarios.count)))"
        } else {
            title = "Endgames"
        }
        return PCTopBar(title: title, icon: .endgames, leading: .close, leadingID: "endgame-close", onLeading: close)
    }

    // MARK: Flow

    private func pickOpponent(_ bot: Bot) {
        let isDefault = bot.id == defaultOpponent?.bot.id
        opponent = isDefault ? defaultOpponent : EndgameOpponent(bot: bot, elo: bot.elo, isDefault: false)
        session?.opponent = opponent?.mover()
        opponent?.preload()
        onPick(bot.id)
    }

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
        note = nil
        slipView = nil
        let row = updated[scenarios[i].id] ?? scenarios[i]
        let s = EndgamePlayoutSession(scenario: row, opponent: opponent?.mover())
        s.onFinish = { result in
            let first = visit.claimFirstAttempt(row.id)
            Task { @MainActor in
                if first { planFinished += 1 }
                let base = updated[row.id] ?? row
                let r = await EndgameResultRecorder.record(
                    row: base, success: result.success, isFirstAttempt: first, tookBack: result.tookBack, app: app
                )
                updated[row.id] = r.row
                if result.tookBack && result.success {
                    note = .tookBack
                } else if r.outcome.practice, let due = base.nextDrillDate {
                    note = .practice(due)
                } else {
                    let days = Int(((r.row.nextDrillDate ?? Date()).timeIntervalSinceNow / 86_400).rounded())
                    note = .comesBack(max(1, days))
                }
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

    /// The next play-out of the run, the plan's next step, or back to the list.
    private func next() {
        if planGoalMet { planHandoff = true; return }
        if remaining > 0 { begin(at: index + 1) } else { close() }
    }

    private func retry(_ session: EndgamePlayoutSession) {
        note = nil
        slipView = nil
        session.retry(from: session.slip != nil ? .slip : .start)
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

    /// After a pass: the plan's next step, the next due play-out, or the list.
    private var passTitle: String {
        if planNeeded != nil { return remaining > 0 || planGoalMet ? "Next" : "Return to list" }
        if review && remaining > 0 { return "Next due (\(remaining) left)" }
        return remaining > 0 ? "Next" : "Return to list"
    }

    @ViewBuilder private func actionBar(_ session: EndgamePlayoutSession) -> some View {
        Group {
            switch session.phase {
            case .idle, .solving, .judging, .thinking:
                HStack(spacing: 10) {
                    Button { session.hint() } label: {
                        GlyphLabel(session.hintLevel == 0 ? "Hint" : session.hintLevel == 1 ? "Show move" : "Hint used", .bulb)
                    }
                    .buttonStyle(.pc(.secondary))
                    .disabled(!session.canHint)
                    .accessibilityIdentifier("endgame-hint")
                    Button {
                        slipView = nil
                        session.takeBack()
                    } label: {
                        GlyphLabel("Take back", .undo)
                    }
                    .buttonStyle(.pc(.secondary))
                    .disabled(!session.canTakeBack)
                    .accessibilityIdentifier("endgame-takeback")
                }
            case .unplayable:
                Button(passTitle) { next() }
                    .buttonStyle(.pcPrimary)
                    .accessibilityIdentifier("endgame-next")
            case .passed:
                Button(passTitle) { next() }
                    .buttonStyle(.pcPrimary)
                    .accessibilityIdentifier("endgame-next")
            case .failed:
                let retryTitle = session.slip != nil ? "Retry from the mistake" : "Restart play-out"
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 10) {
                        retryButton(retryTitle, session).fixedSize(horizontal: true, vertical: false)
                        nextButton
                    }
                    VStack(spacing: 10) {
                        retryButton(retryTitle, session)
                        nextButton
                    }
                }
            }
        }
        .padding(.horizontal, 12)
        .padding(.top, 10)
        .padding(.bottom, 6)
        .frame(maxWidth: .infinity)
        .background(PC.bg.ignoresSafeArea(edges: .bottom))
        .overlay(alignment: .top) { Rectangle().fill(PC.ink).frame(height: PC.border) }
    }

    private func retryButton(_ title: String, _ session: EndgamePlayoutSession) -> some View {
        Button(title) { retry(session) }
            .buttonStyle(.pcPrimary)
            .accessibilityIdentifier("endgame-retry")
    }

    private var nextButton: some View {
        Button("Next") { next() }
            .buttonStyle(.pc(.secondary))
            .accessibilityIdentifier("endgame-next")
    }
}

/// Which move of the slip sentence is on the board.
enum SlipView: Equatable { case played, best }

/// The goal, the bot, the board and the result under it.
private struct PlayoutBody: View {
    let scenario: EndgameScenarioRow
    let session: EndgamePlayoutSession
    let opponent: EndgameOpponent?
    let defaultOpponent: EndgameOpponent?
    let note: EndgamePlayoutView.ResultNote?
    @Binding var introShowing: Bool
    @Binding var slipView: SlipView?
    let onPick: (Bot) -> Void

    private var side: BoardSide { session.userColor }
    private var botName: String { opponent?.bot.name ?? "The bot" }

    var body: some View {
        GeometryReader { geo in
            ScrollView {
                VStack(alignment: .leading, spacing: 10) {
                    goalRow
                    board
                        .frame(width: min(geo.size.width - 24, max(220, geo.size.height - 210)))
                        .frame(maxWidth: .infinity)
                    if session.phase == .passed || session.phase == .failed {
                        resultPanel
                    } else if session.phase == .unplayable {
                        Text("This position can't be played out.")
                            .font(PCFont.bodyStrong)
                            .foregroundStyle(PC.ink)
                            .accessibilityIdentifier("playout-unplayable")
                    } else if session.engineError != nil {
                        Text("Engine hiccup — keep playing").font(PCFont.small).foregroundStyle(PC.ink)
                    }
                }
                .padding(.horizontal, 12)
                .padding(.top, 10)
                .padding(.bottom, 16)
            }
            .scrollBounceBehavior(.basedOnSize)
        }
    }

    // MARK: Goal + opponent

    /// "Goal: win it · Your move", then "Checkmate <bot>": the bot is a menu
    /// until the first move, then plain text (the row keeps its height).
    private var goalRow: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 8) {
                EndgameGoalPill(target: session.target, prefixed: true)
                Spacer(minLength: 4)
                if session.isPlaying {
                    Text(session.phase == .solving ? "Your move" : "\(botName) is thinking…")
                        .font(PCFont.bodyStrong)
                        .foregroundStyle(PC.ink)
                        .lineLimit(1)
                        .minimumScaleFactor(0.75)
                        .accessibilityIdentifier("playout-status")
                }
            }
            HStack(spacing: 6) {
                Text(EGCopy.goalVerb(session.target)).font(PCFont.body).foregroundStyle(PC.ink).fixedSize()
                if session.isPlaying && session.history.isEmpty {
                    opponentMenu
                } else {
                    Text(botName).font(PCFont.bodyStrong).foregroundStyle(PC.ink).lineLimit(1).minimumScaleFactor(0.8)
                }
                Spacer(minLength: 0)
            }
            .frame(minHeight: 38)
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("endgame-goal")
        }
    }

    private var opponentMenu: some View {
        Menu {
            ForEach(BotRoster.shared.bots) { b in
                Button(EGCopy.opponentOption(b, isDefault: b.id == defaultOpponent?.bot.id)) { onPick(b) }
            }
        } label: {
            HStack(spacing: 6) {
                Text(opponent.map { EGCopy.opponentOption($0.bot, isDefault: $0.bot.id == defaultOpponent?.bot.id) } ?? "Opponent")
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                Spacer(minLength: 2)
                Glyph(.down, size: 11)
            }
            .font(PCFont.mono(13, .bold))
            .foregroundStyle(PC.ink)
            .padding(.horizontal, 10)
            .frame(maxWidth: .infinity, minHeight: 38)
            .background(PC.surface)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.hairline))
        }
        .accessibilityLabel("Opponent")
        .accessibilityIdentifier("endgame-opponent")
    }

    // MARK: Board

    private var preview: (fen: String, lastMove: UCIMove?, arrows: [BoardArrow])? {
        guard let view = slipView, let slip = session.slip, session.phase == .failed else { return nil }
        return SlipPreview.make(slip, view)
    }

    private var board: some View {
        let p = preview
        return ChessBoardView(
            fen: p?.fen ?? session.fen,
            orientation: side,
            lastMove: p != nil ? p?.lastMove : session.lastMove,
            movable: session.acceptsInput && !introShowing ? side : nil,
            arrows: p?.arrows ?? hintArrows,
            marks: p == nil ? hintMarks : [],
            onMove: { session.play($0) },
            premove: session.premove,
            onPremove: { session.queuePremove($0) }
        )
        .aspectRatio(1, contentMode: .fit)
        .accessibilityIdentifier("endgame-board")
        .overlay {
            if introShowing && session.isPlaying && session.history.isEmpty {
                IntroBubble { introShowing = false }
            }
        }
    }

    private var hintArrows: [BoardArrow] {
        guard session.hintLevel >= 2, let m = session.hintMove else { return [] }
        return [BoardArrow(from: m.from, to: m.to, color: PC.inaccuracy.opacity(0.8))]
    }

    private var hintMarks: [BoardMark] {
        guard session.hintLevel == 1, let m = session.hintMove else { return [] }
        return [BoardMark(square: m.from, color: PC.inaccuracy.opacity(0.45))]
    }

    // MARK: Result

    private var resultPanel: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(EGCopy.verdict(session))
                .font(PCFont.headingLG)
                .foregroundStyle(session.phase == .passed ? PC.correctText : PC.incorrectText)
                .accessibilityIdentifier("playout-verdict")
            if session.phase == .failed, let slip = session.slip {
                SlipSentence(slip: slip, target: session.target, view: $slipView)
            } else {
                Text(session.phase == .passed ? EGCopy.passedDetail(session, botName: botName) : EGCopy.failedMessage(session))
                    .font(PCFont.body)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("playout-detail")
            }
            switch note {
            case .tookBack:
                Text("You took back a move, so this one counts as practice.")
                    .font(PCFont.small).fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("playout-tookback")
            case .practice(let date):
                Text("Practice. Mastery moves when it's due on \(EGCopy.shortDate(date)).")
                    .font(PCFont.small).fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("sr-practice")
            case .comesBack(let days):
                Text(EGCopy.comesBack(days: days))
                    .font(PCFont.small).fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("playout-comes-back")
            case nil:
                EmptyView()
            }
        }
        .foregroundStyle(PC.ink)
        .frame(maxWidth: .infinity, alignment: .leading)
        .pcCard(padding: 12)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("playout-result")
    }
}

/// The board for a clicked move of the slip sentence (the web's `slipPreview`):
/// the played move with the engine's reply as a red arrow, or the position
/// before it with the move that kept the result as a green arrow.
enum SlipPreview {
    static func make(_ slip: EndgamePlayoutSession.Slip, _ view: SlipView) -> (fen: String, lastMove: UCIMove?, arrows: [BoardArrow])? {
        switch view {
        case .best:
            guard let m = UCIMove(slip.bestUci) else { return nil }
            return (slip.fenBefore, nil, [BoardArrow(from: m.from, to: m.to, color: PC.correct.opacity(0.85))])
        case .played:
            guard let m = UCIMove(slip.playedUci), let after = ChessLogic.apply(m, to: slip.fenBefore) else { return nil }
            var arrows: [BoardArrow] = []
            // Only a reply that is legal here (a stale PV draws nothing).
            if let r = slip.refutationPv.first.flatMap(UCIMove.init), ChessLogic.apply(r, to: after.fen) != nil {
                arrows.append(BoardArrow(from: r.from, to: r.to, color: PC.incorrect.opacity(0.85)))
            }
            return (after.fen, m, arrows)
        }
    }
}

/// The failed play-out in one sentence: "Rgg8 gives up the draw. Rb5 holds."
/// Each move is a toggle that shows it on the board; a second tap returns to
/// the play-out's board. Words wrap one by one, so it never overflows.
private struct SlipSentence: View {
    let slip: EndgamePlayoutSession.Slip
    let target: Adjudication.Target
    @Binding var view: SlipView?

    private enum Token: Hashable { case word(String), move(SlipView) }

    /// `eg.slip.win/draw/winOnly/drawOnly`.
    private var template: String {
        switch (target, slip.bestSan != nil) {
        case (.win, true): "{played} gives up the win. {best} wins."
        case (.draw, true): "{played} gives up the draw. {best} holds."
        case (.win, false): "{played} gives up the win."
        case (.draw, false): "{played} gives up the draw."
        }
    }

    private var tokens: [Token] {
        template.split(separator: " ").map { w in
            switch w {
            case "{played}": .move(.played)
            case "{best}": .move(.best)
            default: .word(String(w))
            }
        }
    }

    var body: some View {
        FlowRow(spacing: 5) {
            ForEach(Array(tokens.enumerated()), id: \.offset) { _, token in
                switch token {
                case .word(let w):
                    Text(w).font(PCFont.body).foregroundStyle(PC.ink)
                case .move(let kind):
                    moveButton(kind)
                }
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("slip-sentence")
    }

    private func moveButton(_ kind: SlipView) -> some View {
        let san = kind == .played ? slip.playedSan : (slip.bestSan ?? "")
        let color = kind == .played ? PC.incorrectText : PC.correctText
        let on = view == kind
        return Button {
            view = on ? nil : kind
        } label: {
            Text(san)
                .font(PCFont.mono(16, .bold))
                .underline(true, color: color)
                .foregroundStyle(color)
                .padding(.horizontal, 3)
                .background(on ? PC.ink.opacity(0.12) : Color.clear)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(kind == .played ? "Show \(san) on the board" : "Show \(san) on the board")
        .accessibilityAddTraits(on ? .isSelected : [])
        .accessibilityIdentifier(kind == .played ? "slip-played" : "slip-best")
    }
}

/// The first visit's bubble over the board, until "Play it out" or a move.
private struct IntroBubble: View {
    let onDismiss: () -> Void

    var body: some View {
        ZStack {
            PC.inkFixed.opacity(0.12)
            VStack(alignment: .leading, spacing: 12) {
                Text(EGCopy.introBody)
                    .font(PCFont.body)
                    .foregroundStyle(PC.bg)
                    .fixedSize(horizontal: false, vertical: true)
                HStack(spacing: 12) {
                    Text("First time only").font(PCFont.mono(12, .semibold)).foregroundStyle(PC.bg)
                    Spacer(minLength: 4)
                    Button(action: onDismiss) {
                        Text("Play it out")
                            .font(PCFont.mono(14, .bold))
                            .foregroundStyle(PC.bg)
                            .padding(.horizontal, 12)
                            .frame(minHeight: PC.tap)
                            .overlay(Rectangle().strokeBorder(PC.bg, lineWidth: PC.border))
                    }
                    .buttonStyle(PCRowButtonStyle())
                    .accessibilityIdentifier("endgames-intro-go")
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 14)
            .background(PC.ink)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
            .background(PC.action.offset(x: 4, y: 4))
            .padding(16)
            .accessibilityElement(children: .contain)
            .accessibilityLabel("Endgames")
            .accessibilityIdentifier("endgames-intro")
        }
    }
}
