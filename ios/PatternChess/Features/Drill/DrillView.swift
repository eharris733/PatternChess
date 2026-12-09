import SwiftUI

/// What a drill run trains (the web's `TrainingFocus`, trimmed).
enum DrillFocus: Hashable {
    case due                 // the main queue (no openings, like the Train step)
    case openings            // opening drills that are due
    case practiceAhead       // not-yet-due positions, soonest first
    case positions([String]) // specific ids (Vault, a game's mistakes)
    case motif(String)       // live tactic positions with this motif

    var icon: PCIcon {
        switch self {
        case .openings: .openings
        case .practiceAhead: .ahead
        default: .train
        }
    }

    var title: String {
        switch self {
        case .due: "Train"
        case .openings: "Openings"
        case .practiceAhead: "Practice ahead"
        case .positions: "Your positions"
        case .motif(let m): (Labels.motif[m] ?? m)
        }
    }
}

/// The drill screen, Chessigma's layout in our look: close + title, whose move,
/// a full-width board, the message card under it, and the action bar.
struct DrillView: View {
    @State private var focus: DrillFocus
    /// Part of a plan run: the run stops at the step's goal, then moves on.
    @State private var planRun: Bool
    /// A guest account's session (GuestTrainingRoot): no header (the guest top
    /// bar has it), new positions join while the first import runs, and the end
    /// of the session is the sign-up wall instead of the summary.
    private let guest: GuestHooks?
    /// Open on this position (the one the results screen showed).
    private let lead: String?

    struct GuestHooks {
        /// Positions tried / solved so far, for the top bar and the wall.
        var onProgress: (_ attempted: Int, _ solved: Int) -> Void
        /// The session capped out or ran out of positions for good.
        var onWall: () -> Void
    }

    init(focus: DrillFocus, planRun: Bool = false, lead: String? = nil, guest: GuestHooks? = nil) {
        _focus = State(initialValue: focus)
        _planRun = State(initialValue: planRun)
        self.lead = lead
        self.guest = guest
    }
    @Environment(SyncCoordinator.self) private var sync
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @State private var session: DrillSession?
    @State private var recorder: LiveDrillRecorder?
    @State private var loadError: Error?
    /// Positions drilled since this screen opened, so "Keep training" moves on.
    @State private var seen = Set<String>()

    var body: some View {
        VStack(spacing: 0) {
            if guest == nil { header }
            if let session, guest != nil, session.phase == .complete {
                GuestSessionEnd(waiting: !guestDone(session))
            } else if let session {
                if session.phase == .complete {
                    DrillCompleteView(
                        session: session,
                        focus: focus,
                        planRun: planRun,
                        onClose: close,
                        onRestart: restart,
                        onPlanStep: goToPlanStep
                    )
                } else {
                    DrillBody(session: session)
                }
            } else if let loadError {
                PCErrorState(title: "Couldn't load your positions", error: loadError) {
                    self.loadError = nil
                    Task { await start() }
                }
            } else {
                PCLoadingFill()
            }
        }
        .pcScreen()
        .toolbar(.hidden, for: .navigationBar)
        .task { await start() }
        .task(id: guest != nil) { await followImport() }
        .onChange(of: session.map { "\($0.phase)|\($0.goalAttempted)|\($0.goalCorrect)|\($0.cappedOut)" }) {
            guard let guest, let session else { return }
            guest.onProgress(guestUsedBefore + session.goalAttempted, session.goalCorrect)
            if session.phase == .complete, guestDone(session) { guest.onWall() }
        }
        .onChange(of: sync.running) { _, running in
            // The import ended with the session waiting for positions: that's all of them.
            guard let guest, let session, !running, session.phase == .complete else { return }
            guest.onWall()
        }
    }

    /// Positions the guest tried before this session (today's count when it
    /// started; the live count also includes this session's).
    @State private var guestUsedBefore = 0

    /// A guest's session is over for good: the free positions are used, or
    /// the import is over and nothing is left to drill.
    private func guestDone(_ session: DrillSession) -> Bool {
        session.cappedOut || !sync.running
            || guestUsedBefore + session.goalAttempted >= DailyLimit.guestFreePositions
    }

    /// A guest's first import is still analyzing: every 4 s, add the new
    /// positions to the running session in showcase order (the web's
    /// TrainingRoute refetch + `mergeQueue`).
    private func followImport() async {
        guard guest != nil else { return }
        while !Task.isCancelled {
            try? await Task.sleep(for: .seconds(4))
            guard sync.running || session?.phase == .complete else { continue }
            guard let session, let rows = try? await API.dueBlunders() else { continue }
            session.mergeQueue(rows.filter { $0.drillKind == .tactic }, rank: Showcase.order)
            if !sync.running, session.phase != .complete { return }
        }
    }

    private var header: some View {
        PCTopBar(title: focus.title, icon: focus.icon, leading: .close, leadingID: "drill-close", onLeading: close) {
            Text(session.map { $0.phase == .complete ? "" : $0.progressText } ?? "")
                .font(PCFont.mono(14, .semibold))
                .foregroundStyle(PC.ink)
                .lineLimit(1)
                .fixedSize()
        }
    }

    private func close() {
        Task { await recorder?.finish() }
        dismiss()
    }

    /// The plan run moves on: Train and Openings restart this screen in place,
    /// Endgames hands over to its own screen, Play and lessons link out.
    private func goToPlanStep(_ step: PlanStepId) {
        let plan = app.plan
        switch step {
        case .train: restart(plan.practiceNext ? .practiceAhead : .due, planRun: true)
        case .openings: restart(.openings, planRun: true)
        case .endgames:
            Task { await recorder?.finish() }
            router.handOffToEndgames()
        case .play:
            router.openPlanStep(.play, app: app)
        case .lesson:
            openURL(APIConfig.siteURL.appendingPathComponent("courses"))
        }
    }

    /// "Keep training" / "Practice ahead": a fresh run after the writes settle
    /// (the web remounts TrainingSession after flushTrainingWrites()). Keep
    /// training goes past the plan's ask, so it leaves the plan run.
    private func restart(_ next: DrillFocus) { restart(next, planRun: false) }

    private func restart(_ next: DrillFocus, planRun nextPlanRun: Bool) {
        Task {
            await recorder?.finish()
            seen.formUnion(session?.attemptedIds ?? [])
            planRun = nextPlanRun
            focus = next
            session = nil
            recorder = nil
            loadError = nil
            await start()
        }
    }

    private func start() async {
        guard session == nil else { return }
        do {
            let items = try await loadItems()
            let recorder = LiveDrillRecorder(app: app)
            let s = DrillSession(items: items, recorder: recorder)
            // Drill feedback prefs, same defaults as the web (useDrillFeedbackPrefs).
            s.showAnswerOnMiss = app.profile?.showAnswerOnMiss ?? false
            s.autoplayRefutation = app.profile?.autoplayRefutation ?? true
            s.revealBeforeSolve = app.profile?.revealBeforeSolve ?? false
            let repertoire = (try? await API.repertoire()) ?? []
            s.repertoire = { side, fen in
                let epd = ChessLogic.epd(fen)
                return repertoire.first { $0.color == side.rawValue && $0.epd == epd }
                    .map { DrillSession.RepertoireMove(uci: $0.uci, san: $0.san) }
            }
            // Free daily limits (src/lib/dailyLimit.ts): stop before a position
            // of a kind that's used up today.
            let quota = app.quota
            let startPositions = app.counts?.positionsToday ?? 0
            let startOpenings = app.counts?.openingReviewsToday ?? 0
            guestUsedBefore = startPositions
            s.moreMayCome = guest != nil
            s.shouldStopBeforeNext = { [weak s] next in
                guard !quota.unlimited, let s else { return false }
                if next.drillKind == .opening {
                    return startOpenings + (s.totalAttempted - s.goalAttempted) >= quota.openings.limit
                }
                return startPositions + s.goalAttempted >= quota.positions.limit
            }
            self.recorder = recorder
            self.session = s
        } catch {
            loadError = error
        }
    }

    /// The next positions due, skipping the ones just practiced (practice
    /// doesn't move a position's date, so they'd come straight back). Once all
    /// of them have been seen, around again.
    private func upcoming(kind: DrillKind? = nil, excludeKind: DrillKind? = nil) async throws -> [BlunderRow] {
        let rows = try await API.upcomingBlunders(kind: kind, excludeKind: excludeKind, limit: min(200, 10 + seen.count))
        let fresh = rows.filter { !seen.contains($0.id) }
        return Array((fresh.isEmpty ? rows : fresh).prefix(10))
    }

    private func loadItems() async throws -> [BlunderRow] {
        let quota = app.quota
        var items: [BlunderRow]
        switch focus {
        case .due:
            // The Train step leaves opening drills to Openings; endgame play-outs
            // aren't on iOS yet, so those stay for the web.
            items = try await API.dueBlunders().filter { $0.drillKind == .tactic }
            // A new player's first positions lead with their biggest swings
            // (src/lib/showcase.ts): only until 30 first-attempt positions.
            if Showcase.inShowcase(positionsTrained: app.totals?.positions) {
                items = Showcase.order(items)
            }
            if let lead, seen.isEmpty { items = Showcase.leadWith(items, ids: [lead]) }
        case .openings:
            items = try await API.drillsOfKind(.opening).filter { $0.isDue() }
            if items.isEmpty {
                // Nothing due: practice the soonest ones (never a dead end).
                items = try await upcoming(kind: .opening)
            }
        case .practiceAhead:
            items = try await upcoming(excludeKind: .opening).filter { $0.drillKind == .tactic }
        case .positions(let ids):
            items = try await API.blundersByIds(ids).filter { $0.drillKind != .endgame }
        case .motif(let motif):
            items = try await API.allLiveBlunders().filter { $0.drillKind == .tactic && ($0.motifs ?? []).contains(motif) }
            items.sort { ($0.nextDrillDate ?? .distantPast) < ($1.nextDrillDate ?? .distantPast) }
            items = Array(items.prefix(20))
        }
        // Free limits, and in a plan run what the step still needs today.
        let plan = PlanRun.caps(openings: focus == .openings, plan: app.plan)
        let freePositions = quota.unlimited ? nil : max(0, quota.positions.limit - quota.positions.used)
        let freeOpenings = quota.unlimited ? nil : max(0, quota.openings.limit - quota.openings.used)
        let positionsCap = PlanRun.minCap(freePositions, planRun ? plan.positions : nil)
        let openingsCap = PlanRun.minCap(freeOpenings, planRun ? plan.openings : nil)
        if positionsCap != nil || openingsCap != nil {
            let left = positionsCap ?? .max
            let openingsLeft = openingsCap ?? .max
            var positions = 0, openings = 0
            items = items.filter { item in
                if item.drillKind == .opening {
                    openings += 1
                    return openings <= openingsLeft
                }
                positions += 1
                return positions <= left
            }
        }
        return items
    }
}

/// Board + feedback panel + action bar for the current position. Nothing
/// scrolls and the board never changes size: the panel below it has the same
/// room while solving and for the result, on every iPhone.
private struct DrillBody: View {
    @Bindable var session: DrillSession
    @State private var bursts = 0
    @State private var misses = 0
    /// The verdict on the piece that just moved, while it stands there.
    @State private var verdict: (fen: String, badge: BoardBadge)?

    /// Room the panel always has under the board.
    private static let panelReserve: CGFloat = 178
    private static let sideRowHeight: CGFloat = 30

    var body: some View {
        GeometryReader { geo in
            let gaps: CGFloat = 8 + 8 + 12
            let side = max(180, min(geo.size.width - 24, geo.size.height - Self.sideRowHeight - Self.panelReserve - gaps))
            VStack(spacing: 8) {
                sideRow.frame(height: Self.sideRowHeight)
                ChessBoardView(
                    fen: session.fen,
                    orientation: session.playerSide,
                    lastMove: session.lastMove,
                    movable: session.phase == .solving ? session.playerSide : nil,
                    arrows: session.arrows,
                    marks: session.marks,
                    badge: verdict.flatMap { $0.fen == session.fen ? $0.badge : nil },
                    onMove: { session.play($0) }
                )
                .overlay { BurstView(trigger: bursts) }
                .overlay {
                    // While the refutation plays, a tap on the board skips to its end.
                    if session.autoplaying {
                        Color.clear
                            .contentShape(Rectangle())
                            .onTapGesture { session.skipAutoplay() }
                            .accessibilityLabel("Skip the line")
                            .accessibilityAddTraits(.isButton)
                            .accessibilityIdentifier("drill-skip-autoplay")
                    }
                }
                .shake(misses)
                .frame(width: side, height: side)
                .accessibilityIdentifier("drill-board")
                MessageCard(session: session)
                    .padding(.top, 4)
                    .frame(maxHeight: .infinity, alignment: .top)
            }
            .padding(.horizontal, 12)
            .padding(.top, 8)
            .frame(width: geo.size.width, height: geo.size.height, alignment: .top)
            #if DEBUG
            Text(session.debugAnswer)
                .font(.system(size: 2))
                .foregroundStyle(.clear)
                .frame(height: 2)
                .accessibilityIdentifier("debug-answer")
            #endif
        }
        .onChange(of: session.phase) { _, phase in
            switch phase {
            case .correct:
                bursts += 1
                verdict = session.lastMove.map { (session.fen, BoardBadge(square: $0.to, icon: .correct)) }
            case .incorrect:
                misses += 1
                verdict = session.lastMove.map {
                    (session.fen, BoardBadge(square: $0.to, icon: session.feedback?.tone == .success ? .correct : .wrong))
                }
            default:
                verdict = nil
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) { actionBar }
    }

    private var sideRow: some View {
        HStack(spacing: 8) {
            Rectangle()
                .fill(session.playerSide == .white ? Color.white : Color.black)
                .frame(width: 18, height: 18)
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.hairline))
            Text("\(session.playerSide.label) to move")
                .font(PCFont.bodyStrong)
                .foregroundStyle(PC.ink)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
            Spacer(minLength: 4)
            if let item = session.current {
                // Tactic/endgame items hide their kind until the first move
                // (you don't know what kind of position you're in during a
                // game), unless the player shows the extra info while solving.
                if item.drillKind == .opening || session.phase != .solving || session.revealBeforeSolve {
                    Pill(text: item.drillKind.label)
                }
                MasteryDots(filled: min(item.cycle, SpacedRepetition.ladderLength), failed: item.failedLast)
            }
        }
    }

    @ViewBuilder private var actionBar: some View {
        HStack(spacing: 10) {
            switch session.phase {
            case .introducing:
                Button("Skip") { session.skipIntro() }
                    .buttonStyle(.pc(.secondary))
                    .accessibilityIdentifier("drill-skip-intro")
            case .solving, .stepCorrect, .checking:
                Button {
                    session.hint()
                } label: {
                    GlyphLabel(session.hintLevel == 0 ? "Hint" : session.hintLevel == 1 ? "Show move" : "Hint used", .bulb)
                }
                .buttonStyle(.pc(.secondary))
                .disabled(session.phase != .solving || session.hintLevel >= 2)
                .accessibilityIdentifier("drill-hint")
            case .incorrect:
                Button("Try again") { session.retry() }
                    .buttonStyle(.pc(.secondary))
                    .accessibilityIdentifier("drill-retry")
                // "Next" also ends the refutation (and a tap on the board skips
                // it), so no separate "Skip" beside it.
                if !session.autoplaying && session.solutionText == nil {
                    Button("Solution") { session.revealSolution() }
                        .buttonStyle(.pc(.secondary))
                        .accessibilityIdentifier("drill-solution")
                }
                Button(session.isLast && !session.moreMayCome ? "Finish" : "Next") { session.next() }
                    .buttonStyle(.pcPrimary)
                    .accessibilityIdentifier("drill-next")
            case .correct:
                Button(session.isLast && !session.moreMayCome ? "Finish" : "Next") { session.next() }
                    .buttonStyle(.pcPrimary)
                    .accessibilityIdentifier("drill-next")
            case .complete:
                EmptyView()
            }
        }
        .padding(.horizontal, 12)
        .padding(.top, 10)
        .padding(.bottom, 6)
        .background(PC.bg.ignoresSafeArea(edges: .bottom))
        .overlay(alignment: .top) { Rectangle().fill(PC.ink).frame(height: PC.border) }
    }
}

/// The coach under the board: the prompt while solving, then the verdict, the
/// line, where the position came from and Add to repertoire. Scrolls inside
/// its own space only when very large text needs it.
private struct MessageCard: View {
    let session: DrillSession

    private var isResult: Bool { session.phase == .correct || session.phase == .incorrect }

    private var tone: CoachCard<AnyView>.Tone {
        switch session.phase {
        case .correct, .stepCorrect: .correct
        case .incorrect: session.feedback?.tone == .success ? .good : .wrong
        default: .neutral
        }
    }

    var body: some View {
        ViewThatFits(in: .vertical) {
            card
            ScrollView { card }.scrollBounceBehavior(.basedOnSize)
        }
        .animation(.spring(duration: 0.25), value: isResult)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(isResult ? "drill-result" : "drill-message")
    }

    private var card: some View {
        CoachCard(tone: tone) {
            AnyView(VStack(alignment: .leading, spacing: 6) {
                Text(headline)
                    .font(PCFont.headingMD)
                    .foregroundStyle(color)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("drill-feedback")
                if let detail {
                    Text(detail).font(PCFont.small).fixedSize(horizontal: false, vertical: true)
                }
                if let line = session.solutionText {
                    Text(line)
                        .font(PCFont.mono(14, .medium))
                        .lineLimit(2)
                        .minimumScaleFactor(0.85)
                        .accessibilityIdentifier("drill-solution-line")
                }
                if let item = session.current, isResult || (session.revealBeforeSolve && session.phase == .solving && item.drillKind != .opening) {
                    GameLine(item: item)
                }
                if let item = session.current, item.drillKind == .opening, session.phase == .correct, let solved = session.solvedMove {
                    AddToRepertoireButton(item: item, side: session.playerSide, uci: solved.uci, san: solved.san)
                        .id(item.id)
                }
            })
        }
    }

    private var headline: String {
        switch session.phase {
        case .solving: session.stepFeedback ?? session.prompt
        case .checking: "Checking your move…"
        case .introducing: "Your game, up to the moment you left theory"
        case .stepCorrect: session.stepFeedback ?? "Correct. Keep going."
        case .correct, .incorrect: session.feedback?.message ?? ""
        case .complete: ""
        }
    }

    private var detail: String? {
        switch session.phase {
        case .solving:
            if session.ply > 0 { return "Your opponent replied. Find the follow-up." }
            return session.hintLevel == 1 ? "The highlighted piece makes the move." : nil
        case .incorrect:
            if session.autoplaying { return "Watch why it fails." }
            return session.feedback?.tone == .success ? "Try again from the same position." : "Try again, or see the solution."
        case .correct:
            if let note = session.practiceNote, let due = note.practiceDueAt {
                return "Practice. Mastery moves when it's due on \(due.formatted(date: .abbreviated, time: .omitted))."
            }
            return nil
        default:
            return nil
        }
    }

    private var color: Color {
        switch session.phase {
        case .correct, .stepCorrect: PC.correctText
        case .incorrect: session.feedback?.tone == .success ? PC.ink : PC.incorrectText
        default: PC.ink
        }
    }
}

/// One line on where the position came from: the move played in the game,
/// then the phase and motifs (whatever fits).
private struct GameLine: View {
    let item: BlunderRow

    var body: some View {
        let played = ChessLogic.san(item.playedMove, in: item.fen)
        let pills: [String] = item.drillKind == .opening
            ? [item.drillData?.openingName ?? item.drillData?.openingFamily].compactMap { $0 }
            : [item.phase.map { Labels.phase[$0] ?? $0 }].compactMap { $0 } + (item.motifs ?? []).map { Labels.motif[$0] ?? $0 }
        ViewThatFits(in: .horizontal) {
            row(played: played, pills: pills)
            row(played: played, pills: Array(pills.prefix(1)))
            row(played: played, pills: [])
        }
        .accessibilityIdentifier("drill-game-line")
    }

    private func row(played: String, pills: [String]) -> some View {
        HStack(spacing: 6) {
            Text("In your game: \(played)")
                .font(PCFont.label)
                .foregroundStyle(PC.ink)
                .lineLimit(1)
                .fixedSize()
            ForEach(pills, id: \.self) { Pill(text: $0).fixedSize() }
        }
    }
}

/// Wraps pills onto new lines.
struct FlowRow: Layout {
    var spacing: CGFloat = 6

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        var x: CGFloat = 0, y: CGFloat = 0, rowHeight: CGFloat = 0, maxX: CGFloat = 0
        for s in subviews {
            let size = s.sizeThatFits(.unspecified)
            if x > 0 && x + size.width > width + 0.5 { x = 0; y += rowHeight + spacing; rowHeight = 0 }
            x += size.width + spacing
            maxX = max(maxX, x - spacing)
            rowHeight = max(rowHeight, size.height)
        }
        return CGSize(width: maxX, height: y + rowHeight)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, rowHeight: CGFloat = 0
        for s in subviews {
            let size = s.sizeThatFits(.unspecified)
            if x > bounds.minX && x + size.width > bounds.maxX + 0.5 { x = bounds.minX; y += rowHeight + spacing; rowHeight = 0 }
            s.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(size))
            x += size.width + spacing
            rowHeight = max(rowHeight, size.height)
        }
    }
}

/// A guest's session ended: waiting for more positions from the import, or
/// the sign-up wall is up (GuestTrainingRoot shows it over this).
private struct GuestSessionEnd: View {
    var waiting: Bool

    var body: some View {
        VStack(spacing: 14) {
            Spacer()
            if waiting {
                PCLoader()
                Text("Finding more of your positions…")
                    .font(PCFont.headingMD)
                    .foregroundStyle(PC.ink)
                    .accessibilityIdentifier("guest-waiting")
            } else {
                BrandMark(size: 44)
                Text("Save your progress to keep going")
                    .font(PCFont.headingMD)
                    .foregroundStyle(PC.ink)
            }
            Spacer()
        }
        .frame(maxWidth: .infinity)
        .padding(24)
    }
}
