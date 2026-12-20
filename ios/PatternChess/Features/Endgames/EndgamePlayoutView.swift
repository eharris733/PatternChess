import SwiftUI

// MARK: - Play-out screen

/// A play-out against the picked opponent (a win ends only at checkmate; a
/// draw holds by rule or when the engine accepts it), full-strength Stockfish
/// judging every move in the background. Everything fits without scrolling.
/// Plays one scenario, a "Due today" run, or a plan run. Each finished play-out
/// goes on the SR ladder (first attempt per visit only; one with a take back
/// is practice), keeps the streak and refreshes today's counts. Present it
/// full screen; it dismisses itself. `onResult` gets each played row, updated.
struct EndgamePlayoutView: View {
    private let scenarios: [EndgameScenarioRow]
    private let onResult: (EndgameScenarioRow) -> Void
    private let onClose: () -> Void
    private let rating: Int
    private let isLocked: @MainActor () -> Bool
    private let sharedVisit: EndgameVisit?
    private let planNeeded: Int?
    private let review: Bool
    private let defaultOpponent: EndgameOpponent?
    private let onPick: (String) -> Void

    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(\.dismiss) private var dismiss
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

    /// A run of scenarios. Pass the list screen's `visit` so replays on the
    /// same visit stay practice. `planNeeded`: a plan run that hands off to the
    /// next step after that many finished play-outs. `review`: "Due today"'s
    /// run (its pass button says "Next due"). `intro`: the first play-out's bubble.
    init(
        run: [EndgameScenarioRow],
        visit: EndgameVisit? = nil,
        planNeeded: Int? = nil,
        review: Bool = false,
        intro: Bool = false,
        rating: Int = EndgameOpponent.fallbackRating,
        opponent: EndgameOpponent? = nil,
        isLocked: @escaping @MainActor () -> Bool = { false },
        onPick: @escaping (String) -> Void = { _ in },
        onResult: @escaping (EndgameScenarioRow) -> Void = { _ in },
        onClose: @escaping () -> Void = {}
    ) {
        self.scenarios = run
        self.sharedVisit = visit
        self.planNeeded = planNeeded
        self.review = review
        self.rating = rating
        let fallback = EndgameOpponent.defaultFor(rating: rating)
        self.defaultOpponent = fallback
        self.isLocked = isLocked
        self.onPick = onPick
        self.onResult = onResult
        self.onClose = onClose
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
                    rating: rating, note: note, introShowing: $introShowing, slipView: $slipView,
                    onPick: pickOpponent
                )
                actionBar(session)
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

    /// "Endgames"; on a plan run "Today's endgames" with how many are left.
    private var header: some View {
        let left = planNeeded.map { max(0, $0 - planFinished) }
        return VStack(spacing: 0) {
            PCTopBar(title: left != nil ? "Today's endgames" : "Endgames", icon: .endgames, leading: .close,
                     leadingID: "endgame-close", onLeading: close) {
                if let left, !planHandoff {
                    Text("\(left) left").font(PCFont.mono(14, .bold)).foregroundStyle(PC.ink)
                        .accessibilityIdentifier("endgames-left")
                }
            }
            if let planNeeded, planNeeded > 0, !planHandoff {
                PCProgressBar(value: Double(planFinished) / Double(planNeeded), height: 10)
                    .padding(.horizontal, 12)
                    .padding(.top, 8)
            }
        }
    }

    // MARK: Flow

    private func pickOpponent(_ id: String) {
        opponent = EndgameOpponent.resolve(rating: rating, pick: id)
        session?.opponent = opponent?.mover()
        opponent?.preload()
        onPick(id)
    }

    private func begin(at i: Int) {
        guard i < scenarios.count else { close(); return }
        // Free players have a daily limit (retrying the current one is free).
        if isLocked() {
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
                onResult(r.row)
                if result.tookBack && result.success {
                    note = .tookBack
                } else if let due = base.nextDrillDate, r.outcome.practice || r.row.nextDrillDate == due {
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
                        close()
                        router.openPlanStep(.lesson, app: app)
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
        onClose()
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

/// The goal and whose turn it is, the board, and under it who you play or how
/// it went. The panel keeps its height through the play-out, so the board
/// never moves; only very large text sizes scroll inside the panel.
private struct PlayoutBody: View {
    let scenario: EndgameScenarioRow
    let session: EndgamePlayoutSession
    let opponent: EndgameOpponent?
    let defaultOpponent: EndgameOpponent?
    let rating: Int
    let note: EndgamePlayoutView.ResultNote?
    @Binding var introShowing: Bool
    @Binding var slipView: SlipView?
    let onPick: (String) -> Void

    /// Room the result needs under the board.
    private static let panelHeight: CGFloat = 138

    private var side: BoardSide { session.userColor }
    private var botName: String { opponent?.bot.name ?? "The bot" }
    private var finished: Bool { session.phase == .passed || session.phase == .failed }

    var body: some View {
        GeometryReader { geo in
            let boardSide = max(200, min(geo.size.width - 24, geo.size.height - Self.panelHeight - 62))
            VStack(spacing: 10) {
                goalRow
                board.frame(width: boardSide, height: boardSide)
                ViewThatFits(in: .vertical) {
                    panel
                    ScrollView { panel }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            }
            .padding(.horizontal, 12)
            .padding(.top, 8)
            .padding(.bottom, 8)
        }
    }

    @ViewBuilder private var panel: some View {
        if finished {
            resultPanel
        } else if session.phase == .unplayable {
            Text("This position can't be played out.")
                .font(PCFont.bodyStrong)
                .foregroundStyle(PC.ink)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityIdentifier("playout-unplayable")
        } else {
            VStack(alignment: .leading, spacing: 10) {
                if session.history.isEmpty, let opponent {
                    OpponentPicker(opponent: opponent, defaultOpponent: defaultOpponent, rating: rating, compact: true, onPick: onPick)
                } else {
                    Text("\(EGCopy.goalVerb(session.target)) \(botName)")
                        .font(PCFont.bodyStrong)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("endgame-goal")
                }
                EndgameMasteryLine(scenario: scenario, note: nil)
                if session.engineError != nil {
                    Text("Engine hiccup — keep playing").font(PCFont.small)
                }
            }
            .foregroundStyle(PC.ink)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    // MARK: Goal

    /// "Goal: win it" and "Your move".
    private var goalRow: some View {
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
        .frame(height: 28)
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
            EndgameMasteryLine(scenario: scenario, note: note)
        }
        .foregroundStyle(PC.ink)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("playout-result")
    }
}

/// The four mastery boxes with "1/4 mastery", and once it's over when the
/// ending comes back or that it was practice.
private struct EndgameMasteryLine: View {
    let scenario: EndgameScenarioRow
    let note: EndgamePlayoutView.ResultNote?

    private var total: Int { SpacedRepetition.ladderLength }

    private var tail: (text: String, id: String)? {
        switch note {
        case .tookBack: ("You took back a move, so this one counts as practice.", "playout-tookback")
        case .practice(let date): ("Practice. Mastery moves when it's due on \(EGCopy.shortDate(date)).", "sr-practice")
        case .comesBack(let days): (EGCopy.comesBack(days: days), "playout-comes-back")
        case nil: nil
        }
    }

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            MasteryDots(filled: scenario.cycle, total: total)
                .alignmentGuide(.firstTextBaseline) { $0[.bottom] }
            (Text("\(min(total, max(0, scenario.cycle)))/\(total) mastery").font(PCFont.label)
                + Text(tail.map { " · \($0.text)" } ?? "").font(PCFont.small))
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier(tail?.id ?? "endgame-mastery")
        }
        .foregroundStyle(PC.ink)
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
                            .fixedSize()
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
