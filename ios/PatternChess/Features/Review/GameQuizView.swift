import ChessKit
import SwiftUI

/// The question-led review on the phone (the web's /review/:gameId): the
/// engine scores the game in the background, you call five key moves
/// ("Brilliant or blunder?") and, for your own mistakes, play what you'd play
/// instead; then the verdicts and the full review (accuracy, eval graph,
/// every move, drill the game's mistakes).
struct GameQuizView: View {
    let gameId: String
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(\.dismiss) private var dismiss

    enum Stage: Equatable { case preparing, question, better, reveal, summary }

    /// Per-position budget for the review's engine pass.
    static let searchMs = 150

    /// One review search: depth 12 or 150 ms. Under load a search now and then
    /// never reports back, so retry on a short timeout; a position that still
    /// fails borrows its neighbour's eval instead of sinking the review.
    static func reviewEval(_ fen: String, fallback: EngineEval?) async -> EngineEval {
        for _ in 0..<3 {
            if let e = try? await StockfishEngine.shared.evaluate(fen: fen, depth: GameAnalyzer.initialDepth, movetimeMs: searchMs, timeout: 4) {
                return e
            }
        }
        // The neighbour's eval is from the other side's view: flip it.
        return EngineEval(scoreCp: -(fallback?.scoreCp ?? 0), bestMove: nil, pv: [], depth: 0)
    }

    @State private var stage: Stage = .preparing
    @State private var plies: [ReviewPly] = []
    @State private var keys: [ReviewLogic.KeyMove] = []
    @State private var userColor: BoardSide = .white
    @State private var progress = (done: 0, total: 0)
    @State private var qi = 0
    @State private var answers: [ReviewAnswerRow] = []
    @State private var saved: SavedReview?
    @State private var betterFen: String?
    @State private var judging = false
    @State private var cursor: Int?
    @State private var mistakeIds: [String] = []
    @State private var loadError: String?
    @State private var confetti = 0
    @State private var shakes = 0

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: "Review", systemImage: "questionmark.circle", leading: .close) { dismiss() }
            switch stage {
            case .preparing: preparing
            case .summary: summary
            default: question
            }
        }
        .pcScreen()
        .overlay { ConfettiView(trigger: confetti) }
        .task { await load() }
    }

    // MARK: Data

    private func load() async {
        do {
            let game = try await API.game(id: gameId)
            userColor = game.userColor == "black" ? .black : .white
            saved = try? await API.review(gameId: gameId)
            let positions = GameAnalyzer.positions(pgn: game.pgn ?? "")
            progress = (0, positions.count)
            var evals: [EngineEval] = []
            // Depth 12 or 150 ms, whichever comes first: the phone's engine is
            // shared with background analysis, and 10%+ swings show early.
            for p in positions {
                evals.append(await Self.reviewEval(p.fen, fallback: evals.last))
                progress.done += 1
            }
            var out: [ReviewPly] = []
            for i in 0..<max(0, positions.count - 1) {
                let p = positions[i]
                guard let uci = p.uciMove else { continue }
                out.append(ReviewPly(
                    index: i, fenBefore: p.fen, fenAfter: positions[i + 1].fen,
                    san: ChessLogic.san(uci, in: p.fen), uci: uci, mover: p.sideToMove,
                    evalBefore: evals[i].scoreCp, evalAfter: evals[i + 1].scoreCp, bestMove: evals[i].bestMove
                ))
            }
            plies = out
            keys = ReviewLogic.pickKeyMoves(out, userColor: userColor)
            stage = saved != nil || keys.isEmpty ? .summary : .question
        } catch {
            loadError = (error as? APIError)?.message ?? "Couldn't analyse this game."
        }
    }

    // MARK: Preparing

    private var preparing: some View {
        VStack(spacing: 18) {
            Spacer()
            if let loadError {
                PCEmptyState(title: "Couldn't load the review", message: loadError, systemImage: "wifi.exclamationmark")
            } else {
                PCLoader(size: 44)
                Text("Getting your review ready").font(PCFont.headingLG).foregroundStyle(PC.ink)
                Text("Five moves from this game, and your call on each before the engine says a word.")
                    .font(PCFont.body).foregroundStyle(PC.ink).multilineTextAlignment(.center)
                PCProgressBar(value: progress.total > 0 ? Double(progress.done) / Double(progress.total) : 0)
                Text("\(progress.done)/\(progress.total) positions").font(PCFont.mono(12)).foregroundStyle(PC.ink)
            }
            Spacer()
        }
        .padding(24)
        .accessibilityIdentifier("review-preparing")
    }

    // MARK: Questions

    private var key: ReviewLogic.KeyMove? { qi < keys.count ? keys[qi] : nil }

    @ViewBuilder private var question: some View {
        if let key {
            let p = key.ply
            let answer = answers.first { $0.ply == p.index }
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    HStack(spacing: 5) {
                        ForEach(0..<keys.count, id: \.self) { i in
                            Rectangle()
                                .fill(i < qi ? PC.goldDark : i == qi ? PC.goldLight : PC.surface3)
                                .frame(height: 8)
                                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: 1))
                        }
                    }
                    Text("\(p.mover == userColor ? "You played" : "Your opponent played") \(moveLabel(p))")
                        .font(PCFont.label).foregroundStyle(PC.ink)
                    ChessBoardView(
                        fen: stage == .better ? (betterFen ?? p.fenBefore) : stage == .reveal ? p.fenBefore : p.fenAfter,
                        orientation: userColor,
                        lastMove: stage == .question ? UCIMove(p.uci) : nil,
                        movable: stage == .better && !judging ? p.mover : nil,
                        arrows: arrows(for: key),
                        onMove: { move in Task { await tryBetter(move, key) } }
                    )
                    .shake(shakes)
                    .accessibilityIdentifier("review-board")
                    switch stage {
                    case .question:
                        Text("Brilliant or blunder?").font(PCFont.headingLG).foregroundStyle(PC.ink)
                            .accessibilityIdentifier("review-prompt")
                        VStack(spacing: 8) {
                            ForEach(ReviewClass.allCases, id: \.self) { c in
                                Button(c.label) { pick(c, key) }
                                    .buttonStyle(.pcSecondary)
                                    .accessibilityIdentifier("answer-\(c.rawValue)")
                            }
                        }
                    case .better:
                        Text("What would you play instead?").font(PCFont.headingLG).foregroundStyle(PC.ink)
                            .accessibilityIdentifier("review-better")
                        if judging { PCLoader(size: 20, label: "Checking") }
                        Button("Skip") { stage = .reveal }.buttonStyle(.pcSecondary).disabled(judging)
                    default:
                        if let answer { reveal(key, answer) }
                    }
                }
                .padding(12)
            }
        }
    }

    private func reveal(_ key: ReviewLogic.KeyMove, _ answer: ReviewAnswerRow) -> some View {
        let p = key.ply
        let lost = ReviewLogic.loss(p)
        return VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                Text(key.verdict.label)
                    .font(PCFont.mono(14, .semibold))
                    .foregroundStyle(Color.white)
                    .padding(.horizontal, 8).padding(.vertical, 4)
                    .background(color(key.verdict))
                    .accessibilityIdentifier("review-verdict")
                if answer.answer == key.verdict {
                    Label("You called it", systemImage: "checkmark").font(PCFont.headingMD).foregroundStyle(PC.correct)
                } else {
                    Text("You said \(answer.answer.label)").font(PCFont.body).foregroundStyle(PC.ink)
                }
            }
            Text(revealLine(p, lost, key.verdict)).font(PCFont.body).foregroundStyle(PC.ink)
            if let b = answer.better {
                Text(b.ok ? "Your move holds: within 5% of the best." : "Your move doesn't hold it either.")
                    .font(PCFont.small).foregroundStyle(PC.ink)
            }
            Button(qi + 1 < keys.count ? "Next move" : "See the full review") { next() }
                .buttonStyle(.pcPrimary)
                .accessibilityIdentifier("review-next")
        }
        .pcCard()
    }

    private func revealLine(_ p: ReviewPly, _ lost: Double, _ verdict: ReviewClass) -> String {
        var s = lost >= 10 ? "It gave up \(Int(lost.rounded()))% winning chances." :
            verdict == .brilliant ? "A real sacrifice, and the engine agrees." : "It kept the position."
        if let best = p.bestMove, best != p.uci, lost >= 5 {
            s += " The engine's move: \(ChessLogic.san(best, in: p.fenBefore))."
        }
        return s
    }

    private func arrows(for key: ReviewLogic.KeyMove) -> [BoardArrow] {
        let p = key.ply
        guard let played = UCIMove(p.uci) else { return [] }
        switch stage {
        case .question:
            return [BoardArrow(from: played.from, to: played.to, color: PC.inaccuracy.opacity(0.8))]
        case .reveal:
            let good = key.verdict == .good || key.verdict == .brilliant
            var out = [BoardArrow(from: played.from, to: played.to, color: (good ? PC.correct : PC.incorrect).opacity(0.8))]
            if let best = p.bestMove, best != p.uci, let b = UCIMove(best) { out.append(BoardArrow(from: b.from, to: b.to)) }
            return out
        default:
            return []
        }
    }

    private func pick(_ c: ReviewClass, _ key: ReviewLogic.KeyMove) {
        let points = ReviewLogic.scoreAnswer(c, verdict: key.verdict)
        if points == 2 { Haptics.success(); Sounds.play(.correct) } else if points == 0 { Haptics.error(); Sounds.play(.incorrect); shakes += 1 } else { Haptics.tap() }
        answers.removeAll { $0.ply == key.ply.index }
        answers.append(ReviewAnswerRow(ply: key.ply.index, answer: c, verdict: key.verdict, better: nil))
        betterFen = nil
        stage = key.askBetter ? .better : .reveal
    }

    private func tryBetter(_ move: UCIMove, _ key: ReviewLogic.KeyMove) async {
        guard stage == .better, !judging, let applied = ChessLogic.apply(move, to: key.ply.fenBefore) else { return }
        betterFen = applied.fen
        judging = true
        defer { judging = false; stage = .reveal }
        guard let ev = try? await StockfishEngine.shared.evaluate(fen: applied.fen, depth: 16) else { return }
        let lost = WinningChances.winningChancesLost(evalBefore: Double(key.ply.evalBefore), evalAfter: Double(ev.scoreCp))
        let ok = lost <= 5
        if ok { Haptics.success(); Sounds.play(.correct) } else { Haptics.error(); Sounds.play(.incorrect) }
        if let i = answers.firstIndex(where: { $0.ply == key.ply.index }) {
            answers[i].better = .init(uci: move.uci, ok: ok)
        }
    }

    private func next() {
        if qi + 1 < keys.count {
            qi += 1
            stage = .question
        } else {
            stage = .summary
            confetti += 1
            Sounds.play(.achievement)
            let score = answers.reduce(0) { $0 + ReviewLogic.scoreAnswer($1.answer, verdict: $1.verdict) }
            Task { try? await API.saveReview(gameId: gameId, answers: answers, score: score, maxScore: keys.count * 2) }
        }
    }

    // MARK: Summary

    private var summary: some View {
        let done = saved?.answers ?? answers
        let exact = done.filter { $0.answer == $0.verdict }.count
        let score = saved?.score ?? done.reduce(0) { $0 + ReviewLogic.scoreAnswer($1.answer, verdict: $1.verdict) }
        let shown = cursor.flatMap { $0 < plies.count ? plies[$0] : nil }
        return ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if !keys.isEmpty {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Your reads").font(PCFont.label)
                        Text("You read \(exact) of \(keys.count) moves right").font(PCFont.headingLG)
                            .accessibilityIdentifier("review-score")
                        Text(verbatim: "\(score)/\(saved?.maxScore ?? keys.count * 2) points").font(PCFont.mono(13))
                    }
                    .foregroundStyle(PC.ink)
                    .pcCard()
                }
                ChessBoardView(
                    fen: shown?.fenAfter ?? plies.last?.fenAfter ?? Position.standard.fen,
                    orientation: userColor,
                    lastMove: shown.flatMap { UCIMove($0.uci) },
                    arrows: shown.flatMap { s in
                        ReviewLogic.loss(s) >= 10 ? s.bestMove.flatMap(UCIMove.init).map { [BoardArrow(from: $0.from, to: $0.to)] } : nil
                    } ?? [],
                    sounds: false
                )
                EvalGraph(series: ReviewLogic.evalSeries(plies), cursor: cursor) { cursor = $0 }
                    .frame(height: 90)
                HStack(spacing: 10) {
                    accuracyTile("White accuracy", ReviewLogic.gameAccuracy(plies, side: .white))
                    accuracyTile("Black accuracy", ReviewLogic.gameAccuracy(plies, side: .black))
                }
                VStack(alignment: .leading, spacing: 8) {
                    Text("Every move").font(PCFont.label).foregroundStyle(PC.ink)
                    FlowMoves(plies: plies, cursor: cursor, color: color) { cursor = $0 }
                }
                .pcCard(shadow: false)
                if !mistakeIds.isEmpty {
                    Button("Drill this game's \(mistakeIds.count) mistake\(mistakeIds.count == 1 ? "" : "s")") {
                        let ids = mistakeIds
                        dismiss()
                        router.startDrill(.positions(ids), app: app)
                    }
                    .buttonStyle(.pcPrimary)
                }
            }
            .padding(12)
        }
        .accessibilityIdentifier("review-summary")
        .task {
            mistakeIds = ((try? await API.blundersForGames([gameId])) ?? []).filter { $0.drillKind != .opening }.map(\.id)
        }
    }

    private func accuracyTile(_ label: String, _ value: Double?) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label).font(PCFont.label)
            if let value { CountUp(value: Int(value.rounded()), font: PCFont.mono(26, .semibold), suffix: "%") } else { Text("–") }
        }
        .foregroundStyle(PC.ink)
        .frame(maxWidth: .infinity, alignment: .leading)
        .pcCard(padding: 12, shadow: false)
    }

    private func moveLabel(_ p: ReviewPly) -> String {
        let n = p.index / 2 + 1
        return p.mover == .white ? "\(n). \(p.san)" : "\(n)… \(p.san)"
    }

    private func color(_ c: ReviewClass) -> Color {
        switch c {
        case .brilliant: PC.inaccuracy
        case .good: PC.correct
        case .inaccuracy: PC.ink.opacity(0.55)
        case .mistake: PC.mistake
        case .blunder: PC.incorrect
        }
    }
}

/// White's winning chances after each move (top = White); tap to jump there.
private struct EvalGraph: View {
    let series: [Double]
    let cursor: Int?
    let onPick: (Int) -> Void

    var body: some View {
        GeometryReader { geo in
            let w = geo.size.width, h = geo.size.height
            let n = max(series.count - 1, 1)
            let pt = { (i: Int) in CGPoint(x: CGFloat(i) / CGFloat(n) * w, y: h - CGFloat(series[i] / 100) * h) }
            ZStack {
                Rectangle().fill(PC.surface3)
                if series.count > 1 {
                    Path { p in
                        p.move(to: CGPoint(x: 0, y: h))
                        for i in series.indices { p.addLine(to: pt(i)) }
                        p.addLine(to: CGPoint(x: w, y: h))
                        p.closeSubpath()
                    }
                    .fill(PC.surface)
                    Path { p in
                        p.move(to: pt(0))
                        for i in series.indices.dropFirst() { p.addLine(to: pt(i)) }
                    }
                    .stroke(PC.ink, lineWidth: 2)
                }
                Path { p in
                    p.move(to: CGPoint(x: 0, y: h / 2))
                    p.addLine(to: CGPoint(x: w, y: h / 2))
                }
                .stroke(PC.ink.opacity(0.25), style: StrokeStyle(lineWidth: 1, dash: [4, 4]))
                if let cursor, cursor < series.count {
                    Rectangle().fill(PC.goldDark).frame(width: 2).position(x: pt(cursor).x, y: h / 2)
                }
            }
            .contentShape(Rectangle())
            .gesture(DragGesture(minimumDistance: 0).onChanged { v in
                onPick(max(0, min(series.count - 1, Int((v.location.x / w * CGFloat(n)).rounded()))))
            })
        }
        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
        .accessibilityLabel("Evaluation graph")
    }
}

/// Every move as a wrapped list of chips, coloured by verdict.
private struct FlowMoves: View {
    let plies: [ReviewPly]
    let cursor: Int?
    let color: (ReviewClass) -> Color
    let onPick: (Int) -> Void

    var body: some View {
        let columns = [GridItem(.adaptive(minimum: 74), spacing: 6)]
        LazyVGrid(columns: columns, alignment: .leading, spacing: 6) {
            ForEach(Array(plies.enumerated()), id: \.offset) { i, p in
                let c = ReviewLogic.classify(p)
                Button {
                    onPick(i)
                } label: {
                    Text(verbatim: p.mover == .white ? "\(p.index / 2 + 1). \(p.san)" : "\(p.index / 2 + 1)… \(p.san)")
                        .font(PCFont.mono(11))
                        .foregroundStyle(c == .good ? PC.ink : Color.white)
                        .padding(.horizontal, 6).padding(.vertical, 4)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(c == .good ? PC.surface : color(c))
                        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: cursor == i ? 2 : 0.5))
                }
                .buttonStyle(.plain)
            }
        }
    }
}
