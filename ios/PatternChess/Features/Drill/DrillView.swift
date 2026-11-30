import SwiftUI

/// What a drill run trains (the web's `TrainingFocus`, trimmed).
enum DrillFocus: Hashable {
    case due                 // the main queue (no openings, like the Train step)
    case openings            // opening drills that are due
    case practiceAhead       // not-yet-due positions, soonest first
    case positions([String]) // specific ids (Vault, a game's mistakes)
    case motif(String)       // live tactic positions with this motif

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

    init(focus: DrillFocus, planRun: Bool = false) {
        _focus = State(initialValue: focus)
        _planRun = State(initialValue: planRun)
    }
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @State private var session: DrillSession?
    @State private var recorder: LiveDrillRecorder?
    @State private var loadError: String?
    @State private var showPaywall = false

    var body: some View {
        VStack(spacing: 0) {
            header
            if let session {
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
                PCEmptyState(title: "Couldn't load positions", message: loadError, systemImage: "wifi.exclamationmark")
            } else {
                Spacer()
                PCLoader()
                Spacer()
            }
        }
        .pcScreen()
        .toolbar(.hidden, for: .navigationBar)
        .task { await start() }
        .sheet(isPresented: $showPaywall) { PaywallView(reason: .dailyLimit(.positions)) }
    }

    private var header: some View {
        HStack(spacing: 12) {
            Button(action: close) {
                Image(systemName: "xmark")
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundStyle(PC.ink)
                    .frame(width: 36, height: 36)
            }
            .accessibilityLabel("Close")
            .accessibilityIdentifier("drill-close")
            Spacer()
            HStack(spacing: 6) {
                Image(systemName: focus == .openings ? "book.closed" : "target")
                Text(focus.title).font(PCFont.headingMD)
            }
            .foregroundStyle(PC.ink)
            Spacer()
            Text(session.map { $0.phase == .complete ? "" : $0.progressText } ?? "")
                .font(PCFont.mono(13, .semibold))
                .foregroundStyle(PC.ink)
                .frame(width: 44, alignment: .trailing)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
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
            if let target = DailyPlanner.playTarget(lichess: app.profile?.lichessUsername, chesscom: app.profile?.chesscomUsername),
               let url = URL(string: target.href) {
                openURL(url)
            }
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
            s.showAnswerOnMiss = app.profile?.showAnswerOnMiss ?? false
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
            loadError = (error as? APIError)?.message ?? error.localizedDescription
        }
    }

    private func loadItems() async throws -> [BlunderRow] {
        let quota = app.quota
        var items: [BlunderRow]
        switch focus {
        case .due:
            // The Train step leaves opening drills to Openings; endgame play-outs
            // aren't on iOS yet, so those stay for the web.
            items = try await API.dueBlunders().filter { $0.drillKind == .tactic }
        case .openings:
            items = try await API.drillsOfKind(.opening).filter { $0.isDue() }
            if items.isEmpty {
                // Nothing due: practice the soonest ones (never a dead end).
                items = try await API.upcomingBlunders(kind: .opening, limit: 10)
            }
        case .practiceAhead:
            items = try await API.upcomingBlunders(excludeKind: .opening, limit: 10).filter { $0.drillKind == .tactic }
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

/// Board + message card + action bar for the current position.
private struct DrillBody: View {
    @Bindable var session: DrillSession
    @State private var bursts = 0
    @State private var misses = 0

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                sideRow
                ChessBoardView(
                    fen: session.fen,
                    orientation: session.playerSide,
                    lastMove: session.lastMove,
                    movable: session.phase == .solving ? session.playerSide : nil,
                    arrows: session.arrows,
                    marks: session.marks,
                    onMove: { session.play($0) }
                )
                .overlay { BurstView(trigger: bursts) }
                .overlay(alignment: .top) { PlusOne(trigger: bursts) }
                .shake(misses)
                .accessibilityIdentifier("drill-board")
                #if DEBUG
                Text(session.debugAnswer)
                    .font(.system(size: 2))
                    .foregroundStyle(.clear)
                    .frame(height: 2)
                    .accessibilityIdentifier("debug-answer")
                #endif
                MessageCard(session: session)
                    .onChange(of: session.phase) { _, phase in
                        if phase == .correct { bursts += 1 }
                        if phase == .incorrect { misses += 1 }
                    }
                if let item = session.current, session.phase == .correct || session.phase == .incorrect {
                    PositionInfoCard(item: item, practiceNote: session.practiceNote)
                    if item.drillKind == .opening, session.phase == .correct, let solved = session.solvedMove {
                        AddToRepertoireButton(item: item, side: session.playerSide, uci: solved.uci, san: solved.san)
                            .id(item.id)
                    }
                }
            }
            .padding(.horizontal, 12)
            .padding(.bottom, 16)
        }
        .safeAreaInset(edge: .bottom) { actionBar }
    }

    private var sideRow: some View {
        HStack(spacing: 8) {
            Rectangle()
                .fill(session.playerSide == .white ? Color.white : Color.black)
                .frame(width: 14, height: 14)
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: 1))
            Text("\(session.playerSide.label) to move")
                .font(PCFont.label)
                .foregroundStyle(PC.ink)
            Spacer()
            if let item = session.current {
                // Tactic/endgame items hide their kind until the first move
                // (you don't know what kind of position you're in during a game).
                if item.drillKind == .opening || session.phase != .solving {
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
                    Label(session.hintLevel == 0 ? "Hint" : session.hintLevel == 1 ? "Show move" : "Hint used", systemImage: "lightbulb")
                }
                .buttonStyle(.pc(.secondary))
                .disabled(session.phase != .solving || session.hintLevel >= 2)
                .accessibilityIdentifier("drill-hint")
            case .incorrect:
                Button("Try again") { session.retry() }
                    .buttonStyle(.pc(.secondary))
                    .accessibilityIdentifier("drill-retry")
                if session.solutionText == nil {
                    Button("Solution") { session.revealSolution() }
                        .buttonStyle(.pc(.secondary))
                }
                Button(session.isLast ? "Finish" : "Next") { session.next() }
                    .buttonStyle(.pcPrimary)
                    .accessibilityIdentifier("drill-next")
            case .correct:
                Button(session.isLast ? "Finish" : "Next") { session.next() }
                    .buttonStyle(.pcPrimary)
                    .accessibilityIdentifier("drill-next")
            case .complete:
                EmptyView()
            }
        }
        .padding(.horizontal, 12)
        .padding(.top, 10)
        .padding(.bottom, 6)
        .background(PC.bg)
        .overlay(alignment: .top) { Rectangle().fill(PC.ink).frame(height: 1) }
    }
}

/// The speech card under the board (Chessigma's coach bubble, with our mark).
private struct MessageCard: View {
    let session: DrillSession

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            BrandMark(size: 30)
            VStack(alignment: .leading, spacing: 6) {
                Text(headline)
                    .font(PCFont.headingMD)
                    .foregroundStyle(color)
                    .accessibilityIdentifier("drill-feedback")
                if let detail {
                    Text(detail)
                        .font(PCFont.body)
                        .foregroundStyle(PC.ink)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if let line = session.solutionText {
                    Text(line)
                        .font(PCFont.mono(14, .medium))
                        .foregroundStyle(PC.ink)
                        .padding(.top, 2)
                }
            }
            Spacer(minLength: 0)
        }
        .pcCard(padding: 14)
        .animation(.easeOut(duration: 0.15), value: session.phase)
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
        case .correct, .stepCorrect: PC.correct
        case .incorrect: session.feedback?.tone == .success ? PC.accent : PC.incorrect
        default: PC.ink
        }
    }
}

/// After an attempt: where the position came from and what it trains.
private struct PositionInfoCard: View {
    let item: BlunderRow
    let practiceNote: DrillRecordNote?

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("In your game you played \(ChessLogic.san(item.playedMove, in: item.fen))")
                    .font(PCFont.label)
                    .foregroundStyle(PC.ink)
                Spacer()
            }
            let motifs = item.motifs ?? []
            if !motifs.isEmpty || item.phase != nil {
                FlowRow(spacing: 6) {
                    if let phase = item.phase { Pill(text: (Labels.phase[phase] ?? phase)) }
                    ForEach(motifs, id: \.self) { Pill(text: (Labels.motif[$0] ?? $0), fill: PC.surface) }
                }
            }
            if let family = item.drillData?.openingName ?? item.drillData?.openingFamily {
                Text(family).font(PCFont.small).foregroundStyle(PC.ink)
            }
        }
        .pcCard(padding: 14, shadow: false)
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

/// "+1" floating up off the board on a solve.
private struct PlusOne: View {
    var trigger: Int
    @State private var rise: CGFloat = 1
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        Text("+1")
            .font(PCFont.mono(26, .semibold))
            .foregroundStyle(PC.paper)
            .padding(.horizontal, 10)
            .padding(.vertical, 4)
            .background(PC.correct)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
            .offset(y: 120 - rise * 90)
            .opacity(rise >= 1 ? 0 : 1)
            .allowsHitTesting(false)
            .onChange(of: trigger) {
                guard !reduceMotion else { return }
                rise = 0
                withAnimation(.easeOut(duration: 0.9)) { rise = 1 }
            }
    }
}
