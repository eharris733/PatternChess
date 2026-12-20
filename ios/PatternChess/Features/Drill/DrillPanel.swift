import SwiftUI

/// Whose move it is and the tries, the board, the panel under it and the
/// action bar, for the position on the board. Nothing scrolls and the board
/// never changes size: the panel below it has the same room in every phase.
/// After a miss a tap on the board slides it back at once; once the position
/// is over a tap is Next.
struct DrillBody: View {
    @Bindable var session: DrillSession
    var context: DrillContext
    /// Drawn on top of the session's own arrows (the walkthrough's red one).
    var extraArrows: [BoardArrow] = []
    /// The walkthrough tip on screen: it spotlights the board, the tries or the boxes.
    var tip: DrillWalkthrough.Tip?
    /// `profiles.show_engine_evals`.
    var showEvals = false
    /// "Openings work like blunders…" over the player's first opening drill.
    var openingTip = false
    var onCloseOpeningTip: () -> Void = {}
    /// When the position was over: the tap that ended it isn't also Next.
    @State private var overSince: Date?
    @State private var bursts = 0
    @State private var misses = 0
    /// The verdict on the piece that just moved, while it stands there.
    @State private var verdict: (fen: String, badge: BoardBadge)?

    /// Room the panel always has under the board.
    private static let panelReserve: CGFloat = 176
    private static let sideRowHeight: CGFloat = 28

    var body: some View {
        GeometryReader { geo in
            let gaps: CGFloat = 8 + 8 + 10
            let side = max(180, min(geo.size.width - 24, geo.size.height - Self.sideRowHeight - Self.panelReserve - gaps))
            VStack(spacing: 8) {
                sideRow.frame(height: Self.sideRowHeight)
                ChessBoardView(
                    fen: session.fen,
                    orientation: session.playerSide,
                    lastMove: session.lastMove,
                    movable: session.acceptsMove ? session.playerSide : nil,
                    arrows: session.arrows + extraArrows,
                    marks: session.marks,
                    badge: verdict.flatMap { $0.fen == session.fen ? $0.badge : nil },
                    onMove: { session.play($0) }
                )
                .overlay { BurstView(trigger: bursts) }
                .overlay {
                    // A miss stands for a beat; a tap slides the board back at once.
                    if session.phase == .incorrect {
                        Color.clear
                            .contentShape(Rectangle())
                            .onTapGesture { session.retry() }
                            .accessibilityLabel("Try again now")
                            .accessibilityAddTraits(.isButton)
                            .accessibilityIdentifier("drill-slide-back")
                    } else if session.canAdvance {
                        Color.clear
                            .contentShape(Rectangle())
                            .onTapGesture {
                                if let overSince, Date().timeIntervalSince(overSince) > 0.35 { session.next() }
                            }
                            .accessibilityHidden(true)
                    }
                }
                .shake(misses + session.rejectedAnswers)
                .frame(width: side, height: side)
                .tutorialTarget(when: tip != .tries && tip != .mastery)
                .accessibilityIdentifier("drill-board")
                DrillPanel(session: session, context: context, tip: tip, showEvals: showEvals,
                           openingTip: openingTip, onCloseOpeningTip: onCloseOpeningTip)
                    .padding(.top, 2)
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
        .onChange(of: session.canAdvance, initial: true) { _, over in overSince = over ? Date() : nil }
        .onChange(of: session.phase) { _, phase in
            switch phase {
            case .correct:
                bursts += 1
                verdict = session.lastMove.map { (session.fen, BoardBadge(square: $0.to, icon: .correct)) }
            case .incorrect:
                if session.miss?.nudge == false { misses += 1 }
                verdict = session.lastMove.map {
                    (session.fen, BoardBadge(square: $0.to, icon: session.miss?.nudge == true ? .correct : .wrong))
                }
            default:
                verdict = nil
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) { actionBar }
    }

    private var sideRow: some View {
        HStack(spacing: 8) {
            Circle()
                .fill(session.playerSide == .white ? Color.white : Color.black)
                .frame(width: 14, height: 14)
                .overlay(Circle().strokeBorder(PC.ink, lineWidth: PC.border))
            Text(DrillCopy.sideToPlay(session.playerSide))
                .font(PCFont.bodyStrong)
                .foregroundStyle(PC.ink)
                .lineLimit(1)
                .accessibilityIdentifier("drill-prompt")
            if session.movesRequired > 1, session.phase != .introducing {
                Text(DrillCopy.moveOf(at: session.ply / 2 + 1, total: session.movesRequired))
                    .font(PCFont.mono(13, .semibold))
                    .foregroundStyle(PC.ink)
                    .monospacedDigit()
                    .lineLimit(1)
            }
            Spacer(minLength: 4)
            if session.phase != .introducing { TriesDots(used: session.triesUsed).tutorialTarget(when: tip == .tries) }
        }
    }

    @ViewBuilder private var actionBar: some View {
        HStack(spacing: 10) {
            if session.phase == .introducing {
                Button("Skip to the position") { session.skipIntro() }
                    .buttonStyle(.pc(.secondary))
                    .accessibilityIdentifier("drill-skip-intro")
            } else if session.canAdvance {
                Button("Next") { session.next() }
                    .buttonStyle(.pcPrimary)
                    .accessibilityIdentifier("drill-next")
            } else if session.phase != .complete && session.phase != .revealed {
                // A revealed answer is played on the board; no hint to offer.
                Button {
                    session.hint()
                } label: {
                    GlyphLabel(session.hintLevel == 0 ? "Hint" : session.hintLevel == 1 ? "Show move" : "Hint used", .bulb)
                }
                .buttonStyle(.pc(.secondary))
                .disabled(session.phase != .solving || session.hintLevel >= 2)
                .accessibilityIdentifier("drill-hint")
            }
        }
        .padding(.horizontal, 12)
        .padding(.top, 10)
        .padding(.bottom, 6)
        .background(PC.bg.ignoresSafeArea(edges: .bottom))
        .overlay(alignment: .top) { Rectangle().fill(PC.ink).frame(height: PC.border) }
    }
}

/// Three tries on a position: one dot fills per miss (`TriesDots`).
struct TriesDots: View {
    var used: Int

    var body: some View {
        HStack(spacing: 5) {
            ForEach(0..<DrillCopy.tries, id: \.self) { i in
                Circle()
                    .fill(i < used ? PC.incorrect : Color.clear)
                    .frame(width: 11, height: 11)
                    .overlay(Circle().strokeBorder(i < used ? PC.incorrect : PC.ink.opacity(0.4), lineWidth: PC.border))
            }
        }
        .accessibilityElement()
        .accessibilityLabel("\(used) of \(DrillCopy.tries) tries used")
        .accessibilityIdentifier("drill-tries")
    }
}

/// The panel under the board (the web's DrillPanel): the mastery boxes, whose
/// game it is and a miss's label while solving, the answer to play after the
/// last try, and after a solve the verdict, the engine's swing and the two
/// lines. It tightens until it fits the room the board leaves.
struct DrillPanel: View {
    let session: DrillSession
    let context: DrillContext
    var tip: DrillWalkthrough.Tip?
    var showEvals = false
    var openingTip = false
    var onCloseOpeningTip: () -> Void = {}

    private enum Density: Int { case roomy, tight, tightest }

    private var tone: CoachCard<AnyView>.Tone {
        switch session.phase {
        case .correct, .stepCorrect: .correct
        case .incorrect: session.miss?.nudge == true ? .good : .wrong
        case .revealed: .good
        default: .neutral
        }
    }

    var body: some View {
        ViewThatFits(in: .vertical) {
            card(.roomy)
            card(.tight)
            card(.tightest)
            ScrollView { card(.tightest) }.scrollBounceBehavior(.basedOnSize)
        }
        .animation(.spring(duration: 0.25), value: session.phase)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(session.canAdvance ? "drill-result" : "drill-message")
    }

    private func card(_ density: Density) -> some View {
        CoachCard(tone: tone, inset: density == .roomy ? 12 : density == .tight ? 9 : 7) {
            AnyView(content(density))
        }
    }

    @ViewBuilder private func content(_ density: Density) -> some View {
        VStack(alignment: .leading, spacing: density == .roomy ? 8 : density == .tight ? 6 : 4) {
            if let item = session.current, item.drillKind == .opening {
                if let name = item.drillData?.openingName ?? item.drillData?.openingFamily {
                    Text(name).font(PCFont.bodyStrong).lineLimit(1).minimumScaleFactor(0.8)
                        .accessibilityIdentifier("opening-drill-name")
                }
            } else {
                masteryRow
            }
            switch session.phase {
            case .introducing:
                Text("Your game, up to the move you missed.").font(PCFont.body)
                if openingTip { openingTipRow }
            case .solving, .checking, .stepCorrect, .incorrect:
                solving
                if openingTip { openingTipRow }
            case .revealed:
                revealed(density)
            case .correct:
                solved(density)
            case .complete:
                EmptyView()
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// `MasteryRow`: the position's four boxes, and when it comes back once it's over.
    @ViewBuilder private var masteryRow: some View {
        if let sr = session.currentSr {
            HStack(spacing: 8) {
                MasteryDots(filled: sr.cycleNumber, failed: sr.lastDrillFailed)
                    .popIn(id: session.earnedBox ? "\(session.index)" : "")
                    .tutorialTarget(when: tip == .mastery)
                Text(masteryText(sr))
                    .font(PCFont.inter(13, .medium, relativeTo: .footnote))
                    .lineLimit(session.practiceNote == nil ? 1 : 2)
                    .minimumScaleFactor(0.8)
            }
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("drill-mastery")
        }
    }

    private func masteryText(_ sr: SrState) -> String {
        guard session.canAdvance else { return DrillCopy.mastery(sr.cycleNumber) }
        if let due = session.practiceNote?.practiceDueAt { return DrillCopy.practiced(due) }
        return DrillCopy.mastery(sr.cycleNumber) + " · " + DrillCopy.comesBack(sr.nextDrillAt)
    }

    private var openingTipRow: some View {
        HStack(spacing: 10) {
            Text(OpeningDrillTip.text).font(PCFont.small).fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
            Button("Got it", action: onCloseOpeningTip)
                .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                .accessibilityIdentifier("opening-drill-tip-ok")
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("opening-drill-tip")
    }

    @ViewBuilder private var solving: some View {
        if let source = session.current.flatMap({ context.source(for: $0) }), !session.revealGameMove, !session.isOpening {
            Text(source)
                .font(PCFont.body)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("drill-source")
        }
        if !session.prompt.isEmpty {
            Text(session.prompt)
                .font(PCFont.body)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("drill-your-game")
        }
        if session.phase == .checking {
            Text("Analyzing your move…").font(PCFont.small)
        }
        if let step = session.stepFeedback {
            Text(step).font(PCFont.bodyStrong).foregroundStyle(PC.correctText)
        }
        if session.phase == .incorrect, let miss = session.miss {
            Text(miss.label)
                .font(PCFont.headingMD)
                .foregroundStyle(miss.nudge ? PC.ink : PC.incorrectText)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("drill-miss")
        }
        if session.phase == .solving, session.hintLevel > 0 {
            Text(session.hintLevel == 1 ? "Piece highlighted. Find the move for full credit." : "Move shown. No credit for this attempt.")
                .font(PCFont.small)
        }
    }

    @ViewBuilder private func revealed(_ density: Density) -> some View {
        if session.answerPlayed, let item = session.current, let v = session.openingVerdict {
            openingVerdict(item, v, density, revealed: true)
        } else {
            if let answer = session.answer {
                moveLine(san: answer.san, label: DrillCopy.answer, color: PC.ink)
                    .accessibilityIdentifier("drill-answer")
            }
            if !session.answerPlayed {
                Text(DrillCopy.playIt).font(PCFont.body).accessibilityIdentifier("drill-play-answer")
            } else if let line = session.bestLine {
                LineBlock(title: DrillCopy.lineBest, line: line, inline: density != .roomy)
            }
        }
    }

    @ViewBuilder private func solved(_ density: Density) -> some View {
        if let item = session.current {
            if let v = session.openingVerdict {
                openingVerdict(item, v, density, revealed: false)
            } else {
                moveLine(san: session.solvedSan ?? "", label: session.solvedBest ? DrillCopy.best : DrillCopy.good, color: PC.correctText)
                    .accessibilityIdentifier("drill-verdict")
                if let swing = session.swing {
                    EngineSwing(model: SwingModel(swing, mover: session.playerSide), showEvals: showEvals)
                }
                LineBlock(title: DrillCopy.lineBest, line: session.bestLine ?? DrillCopy.calculating, inline: density != .roomy)
                LineBlock(title: DrillCopy.lineGame, line: session.gameLine ?? DrillCopy.calculating, inline: density != .roomy)
            }
        }
    }

    private func openingVerdict(_ item: BlunderRow, _ v: OpeningVerdict, _ density: Density, revealed: Bool) -> some View {
        OpeningVerdictView(item: item, verdict: v, played: session.openingPlayedLine, revealed: revealed,
                           gamesShown: density == .roomy ? 3 : density == .tight ? 1 : 0, context: context)
    }

    /// "gxh5 · Best move".
    private func moveLine(san: String, label: String, color: Color) -> some View {
        (Text(san).font(PCFont.mono(18, .bold)).foregroundColor(PC.ink)
            + Text(san.isEmpty ? "" : " · ").font(PCFont.headingMD).foregroundColor(PC.ink)
            + Text(label).font(PCFont.headingMD).foregroundColor(color))
            .fixedSize(horizontal: false, vertical: true)
    }
}

/// "Best line" / "Your game" with the moves in mono; on one row when room is short.
private struct LineBlock: View {
    var title: String
    var line: String
    var inline = false

    var body: some View {
        Group {
            if inline {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(title).font(PCFont.label).fixedSize()
                    Text(line).font(PCFont.mono(13, .medium)).lineLimit(1).minimumScaleFactor(0.8)
                }
            } else {
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(PCFont.label)
                    Text(line)
                        .font(PCFont.mono(14, .medium))
                        .lineLimit(2)
                        .minimumScaleFactor(0.85)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .accessibilityElement(children: .combine)
    }
}

/// An answered opening drill (OpeningVerdictPanel.tsx): "e6 · Book move",
/// what was played in the game, what strong players play here as share bars,
/// and the player's own games from this position. `revealed`: the answer after
/// three misses, so the headline isn't a success colour.
struct OpeningVerdictView: View {
    let item: BlunderRow
    let verdict: OpeningVerdict
    /// "In 3 games you played 4…h6 here."
    var played: String?
    var revealed = false
    /// As many of them as there is room for.
    var gamesShown = 3
    let context: DrillContext

    var body: some View {
        VStack(alignment: .leading, spacing: gamesShown > 1 ? 10 : 5) {
            (Text(verdict.san).font(PCFont.mono(18, .bold)).foregroundColor(PC.ink)
                + Text(" · ").font(PCFont.headingMD).foregroundColor(PC.ink)
                + Text(verdict.label).font(PCFont.headingMD)
                    .foregroundColor(revealed || verdict.kind == .sound ? PC.ink : PC.correctText))
                .accessibilityIdentifier("drill-verdict")
            if let played {
                Text(played).font(PCFont.body).lineLimit(1).minimumScaleFactor(0.8)
                    .accessibilityIdentifier("drill-opening-played")
            }
            let book = (item.drillData?.theoryMoves ?? []).filter { ($0.games ?? 0) > 0 }.prefix(3)
            if !book.isEmpty {
                VStack(alignment: .leading, spacing: gamesShown > 1 ? 5 : 3) {
                    Text(BookCopy.playersHeading(tier: book.first?.tier)).font(PCFont.label).lineLimit(1)
                    ForEach(Array(book), id: \.uci) { m in
                        BookBar(move: m, mine: DrillLine.sameUci(m.uci, verdict.uci))
                    }
                }
                .accessibilityIdentifier("theory-moves-line")
            }
            if gamesShown > 0 { games }
        }
        .task {
            await context.loadDeviations()
            await context.loadGames()
        }
    }

    @ViewBuilder private var games: some View {
        let list = context.positionGames(for: item)
        if !list.isEmpty {
            VStack(alignment: .leading, spacing: 5) {
                Text("Your games").font(PCFont.label)
                VStack(spacing: 0) {
                    ForEach(list.prefix(gamesShown), id: \.id) { g in
                        HStack(spacing: 8) {
                            ResultMark(outcome: GameOutcome.of(g))
                            Text("vs \(g.opponent ?? "?")").font(PCFont.small).lineLimit(1)
                            Spacer(minLength: 4)
                            Text(meta(g)).font(PCFont.mono(12)).monospacedDigit().lineLimit(1)
                        }
                        .padding(.horizontal, 8)
                        .padding(.vertical, 6)
                        .overlay(alignment: .bottom) { Rectangle().fill(PC.ink.opacity(0.15)).frame(height: 1) }
                    }
                }
                .overlay(Rectangle().strokeBorder(PC.ink.opacity(0.15), lineWidth: PC.border))
                if list.count > gamesShown {
                    Text("+\(list.count - gamesShown) more").font(PCFont.mono(12))
                }
            }
            .accessibilityIdentifier("opening-position-games")
        }
    }

    private func meta(_ g: GameRow) -> String {
        [g.playedDate.map { DrillCopy.gameDate($0) }, TimeControlBucket.of(g.timeControl)?.label].compactMap { $0 }.joined(separator: " · ")
    }
}

/// One book move: SAN, a share bar (green for the player's move), the percentage.
struct BookBar: View {
    var move: TheoryMove
    var mine: Bool

    var body: some View {
        let pct = (move.games ?? 0) > 0 ? Int((move.share ?? 0).rounded()) : nil
        HStack(spacing: 8) {
            Text(move.san)
                .font(PCFont.mono(14, .semibold))
                .foregroundStyle(mine ? PC.correctText : PC.ink)
                .frame(width: 52, alignment: .leading)
            GeometryReader { geo in
                Rectangle()
                    .fill(mine ? PC.correct : PC.goldDark)
                    .frame(width: geo.size.width * CGFloat(max(pct ?? 0, 2)) / 100)
            }
            .frame(height: 12)
            .background(PC.ink.opacity(0.05))
            .overlay(Rectangle().strokeBorder(PC.ink.opacity(0.4), lineWidth: 1))
            Text(pct.map { "\($0)%" } ?? "—")
                .font(PCFont.mono(12))
                .monospacedDigit()
                .frame(width: 40, alignment: .trailing)
        }
    }
}

/// W / L / D from the player's side.
private struct ResultMark: View {
    var outcome: String?

    var body: some View {
        let (letter, fill): (String, Color) = switch outcome {
        case "win": ("W", PC.correct)
        case "loss": ("L", PC.incorrect)
        case "draw": ("D", PC.ink.opacity(0.5))
        default: ("?", PC.ink.opacity(0.3))
        }
        Text(letter)
            .font(PCFont.mono(12, .bold))
            .foregroundStyle(.white)
            .frame(width: 20, height: 20)
            .background(fill)
    }
}
