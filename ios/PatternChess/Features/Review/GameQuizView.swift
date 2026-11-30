import ChessKit
import SwiftUI

/// The question-led review on the phone (the web's /review/:gameId): the
/// engine scores the game in the background, you call five key moves
/// ("Brilliant or blunder?") and, when you call your own move bad, play what
/// you'd play instead. Each verdict pops up over the board, which turns into
/// an analysis board (play any move to branch a line, step through, engine on
/// demand). Then the full review: accuracy, eval graph, every move and line,
/// saving positions to training, drilling the game's mistakes.
struct GameQuizView: View {
    let gameId: String
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(\.dismiss) private var dismiss

    enum Stage: Equatable { case preparing, question, better, reveal, summary }

    /// Per-position budget for the review's engine pass.
    static let searchMs = 150
    /// The analysis board's engine (the web's EXPLORE_DEPTH), capped in time.
    static let exploreDepth = 14
    static let exploreMs = 1500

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
    @State private var verdicts: [ReviewClass?] = []
    @State private var keys: [ReviewLogic.KeyMove] = []
    @State private var userColor: BoardSide = .white
    @State private var progress = (done: 0, total: 0)
    @State private var qi = 0
    @State private var answers: [ReviewAnswerRow] = []
    @State private var saved: SavedReview?
    @State private var betterFen: String?
    @State private var betterResult: (text: String, ok: Bool, uci: String)?
    @State private var judging = false
    @State private var tree: MoveTree?
    @State private var cursor = MoveTree.rootId
    @State private var engineOn = false
    @State private var nodeEvals: [String: EngineEval] = [:]
    @State private var sheetCollapsed = false
    @State private var inTraining: Set<String> = []
    @State private var savingFen: String?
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
        .task(id: engineKey) { await runEngine() }
    }

    // MARK: Data

    private func load() async {
        do {
            let game = try await API.game(id: gameId)
            userColor = game.userColor == "black" ? .black : .white
            let botGame = game.externalGameId?.hasPrefix("bot:") ?? false
            saved = try? await API.review(gameId: gameId)
            let positions = GameAnalyzer.positions(pgn: game.pgn ?? "")
            progress = (0, positions.count + positions.count / 3)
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
                var ply = ReviewPly(
                    index: i, fenBefore: p.fen, fenAfter: positions[i + 1].fen,
                    san: ChessLogic.san(uci, in: p.fen), uci: uci, mover: p.sideToMove,
                    evalBefore: evals[i].scoreCp, evalAfter: evals[i + 1].scoreCp, bestMove: evals[i].bestMove,
                    pv: evals[i].pv, replyPv: evals[i + 1].pv
                )
                if let prev = out.last, prev.index == i - 1 {
                    ply.recapture = ReviewLogic.isRecapture(prev: (prev.fenBefore, prev.uci), (ply.fenBefore, ply.uci))
                }
                out.append(ply)
            }
            // Great needs the next-best move: `go searchmoves` without the best one.
            let second = out.indices.filter { ReviewLogic.needsSecondBest(out[$0]) }
            progress = (positions.count, positions.count + second.count)
            for i in second {
                let others = ChessLogic.legalMoves(out[i].fenBefore).filter { $0 != out[i].uci }
                if let e = try? await StockfishEngine.shared.evaluate(
                    fen: out[i].fenBefore, depth: GameAnalyzer.initialDepth, movetimeMs: Self.searchMs, searchMoves: others, timeout: 4
                ) {
                    out[i].secondBestEval = e.scoreCp
                }
                progress.done += 1
            }
            plies = out
            verdicts = out.map { $0.book ? nil : ReviewLogic.classify($0) }
            if let first = out.first {
                tree = MoveTree(startFen: first.fenBefore, moves: out.map { .init(uci: $0.uci, san: $0.san, fen: $0.fenAfter) })
                cursor = MoveTree.mainNodeId(out.count)
            }
            keys = ReviewLogic.pickKeyMoves(out, userColor: userColor, onlyMine: botGame)
            await refreshTraining()
            stage = saved != nil || keys.isEmpty ? .summary : .question
        } catch {
            loadError = (error as? APIError)?.message ?? "Couldn't analyse this game."
        }
    }

    private func refreshTraining() async {
        let rows = (try? await API.blundersForGames([gameId])) ?? []
        inTraining.formUnion(rows.map(\.fen))
        mistakeIds = rows.filter { $0.drillKind != .opening }.map(\.id)
    }

    // MARK: Engine on demand

    private var currentFen: String? { tree?[cursor]?.fen }
    private var engineKey: String { engineOn ? "on|\(currentFen ?? "")" : "off" }

    private func runEngine() async {
        guard engineOn, let fen = currentFen, nodeEvals[fen] == nil else { return }
        // Stepping through moves quickly searches only where you stop.
        try? await Task.sleep(nanoseconds: 200_000_000)
        guard !Task.isCancelled else { return }
        if let e = try? await StockfishEngine.shared.evaluate(fen: fen, depth: Self.exploreDepth, movetimeMs: Self.exploreMs, timeout: 6) {
            nodeEvals[fen] = e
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
            ZStack(alignment: .bottom) {
                VStack(alignment: .leading, spacing: 10) {
                    HStack(spacing: 5) {
                        ForEach(0..<keys.count, id: \.self) { i in
                            Rectangle()
                                .fill(i < qi ? PC.accent : i == qi ? PC.accentLight : PC.surface3)
                                .frame(height: 8)
                                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: 1))
                        }
                    }
                    Text("\(key.mine ? "You played" : "Your opponent played") \(moveLabel(p))")
                        .font(PCFont.label).foregroundStyle(PC.ink)
                    if stage == .reveal {
                        analysisBoard(arrows: cursor == MoveTree.mainNodeId(p.index) ? revealArrows(key) : []).layoutPriority(1)
                        ScrollView {
                            moveList.padding(.bottom, sheetCollapsed ? 60 : 230)
                        }
                    } else {
                        ChessBoardView(
                            fen: stage == .better ? (betterFen ?? p.fenBefore) : p.fenAfter,
                            orientation: userColor,
                            lastMove: stage == .question ? UCIMove(p.uci) : nil,
                            movable: stage == .better && !judging ? p.mover : nil,
                            arrows: stage == .question ? UCIMove(p.uci).map { [BoardArrow(from: $0.from, to: $0.to, color: PC.inaccuracy.opacity(0.8))] } ?? [] : [],
                            onMove: { move in Task { await tryBetter(move, key) } }
                        )
                        .shake(shakes)
                        .accessibilityIdentifier("review-board")
                        if stage == .question { answerButtons(key) } else { betterPrompt(key) }
                    }
                    Spacer(minLength: 0)
                }
                .padding(12)
                if stage == .reveal, let answer = answers.first(where: { $0.ply == p.index }) {
                    revealSheet(key, answer)
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                }
            }
            .animation(.easeOut(duration: 0.2), value: stage)
        }
    }

    private func answerButtons(_ key: ReviewLogic.KeyMove) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Brilliant or blunder?").font(PCFont.headingMD).foregroundStyle(PC.ink)
                .accessibilityIdentifier("review-prompt")
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8)], spacing: 8) {
                ForEach(ReviewClass.allCases, id: \.self) { c in
                    Button(c.label) { pick(c, key) }
                        .buttonStyle(.pcSecondary)
                        .accessibilityIdentifier("answer-\(c.rawValue)")
                }
            }
        }
    }

    private func betterPrompt(_ key: ReviewLogic.KeyMove) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("What would you play instead?").font(PCFont.headingMD).foregroundStyle(PC.ink)
                .accessibilityIdentifier("review-better")
            Text("Play it on the board.").font(PCFont.small).foregroundStyle(PC.ink)
            if judging { PCLoader(size: 20, label: "Checking") }
            Button("Skip") { openReveal(key) }.buttonStyle(.pcSecondary).disabled(judging)
        }
    }

    /// The verdict popup: pinned to the bottom, never scrolled to; collapses to a bar for exploring.
    private func revealSheet(_ key: ReviewLogic.KeyMove, _ answer: ReviewAnswerRow) -> some View {
        let p = key.ply
        return VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                verdictChip(key.verdict).accessibilityIdentifier("review-verdict")
                if answer.answer == key.verdict {
                    Label("You called it", systemImage: "checkmark").font(PCFont.headingMD).foregroundStyle(PC.correct)
                } else {
                    Text("You said \(answer.answer.label)").font(PCFont.body).foregroundStyle(PC.ink)
                }
                Spacer(minLength: 4)
                Button {
                    withAnimation(.easeOut(duration: 0.15)) { sheetCollapsed.toggle() }
                } label: {
                    Label(sheetCollapsed ? "Show" : "Hide", systemImage: sheetCollapsed ? "chevron.up" : "chevron.down")
                        .font(PCFont.pill).foregroundStyle(PC.ink)
                }
                .accessibilityIdentifier("sheet-toggle")
            }
            if !sheetCollapsed {
                Text(ReviewLogic.revealLine(p, verdict: key.verdict, bestSan: p.bestMove.map { ChessLogic.san($0, in: p.fenBefore) }))
                    .font(PCFont.body).foregroundStyle(PC.ink)
                    .fixedSize(horizontal: false, vertical: true)
                if let b = betterResult {
                    Text(b.text).font(PCFont.small).foregroundStyle(b.ok ? PC.correct : PC.ink)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("review-better-result")
                }
                HStack(spacing: 8) {
                    if key.mine && ReviewLogic.canSaveToTraining(p, userColor: userColor) { saveButton(p) }
                    Button(qi + 1 < keys.count ? "Next move" : "See the full review") { next() }
                        .buttonStyle(.pcPrimary)
                        .accessibilityIdentifier("review-next")
                }
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(PC.surface)
        .overlay(alignment: .top) { Rectangle().fill(PC.ink).frame(height: PC.border) }
        .shadow(color: PC.ink.opacity(0.18), radius: 8, y: -2)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("review-reveal")
    }

    @ViewBuilder private func saveButton(_ p: ReviewPly) -> some View {
        if inTraining.contains(p.fenBefore) {
            Label("Saved", systemImage: "checkmark")
                .font(PCFont.button).foregroundStyle(PC.correct)
                .padding(.vertical, 13).frame(maxWidth: .infinity)
                .overlay(Rectangle().strokeBorder(PC.correct, lineWidth: PC.border))
                .accessibilityIdentifier("review-saved")
        } else {
            Button(savingFen == p.fenBefore ? "Saving…" : "Save to training") { Task { await save(p) } }
                .buttonStyle(.pcSecondary)
                .disabled(savingFen != nil)
                .accessibilityIdentifier("review-save")
        }
    }

    private func revealArrows(_ key: ReviewLogic.KeyMove) -> [BoardArrow] {
        let p = key.ply
        guard let played = UCIMove(p.uci) else { return [] }
        let good = key.verdict == .good || key.verdict == .great || key.verdict == .brilliant
        var out = [BoardArrow(from: played.from, to: played.to, color: (good ? PC.correct : PC.incorrect).opacity(0.8))]
        if let best = p.bestMove, best != p.uci, let b = UCIMove(best) { out.append(BoardArrow(from: b.from, to: b.to)) }
        if let alt = betterResult?.uci, alt != p.uci, alt != p.bestMove, let a = UCIMove(alt) {
            out.append(BoardArrow(from: a.from, to: a.to, color: PC.inaccuracy.opacity(0.8)))
        }
        return out
    }

    private func pick(_ c: ReviewClass, _ key: ReviewLogic.KeyMove) {
        let points = ReviewLogic.scoreAnswer(c, verdict: key.verdict)
        if points == 2 { Haptics.success(); Sounds.play(.correct) } else if points == 0 { Haptics.error(); Sounds.play(.incorrect); shakes += 1 } else { Haptics.tap() }
        answers.removeAll { $0.ply == key.ply.index }
        answers.append(ReviewAnswerRow(ply: key.ply.index, answer: c, verdict: key.verdict, better: nil))
        betterFen = nil
        betterResult = nil
        if ReviewLogic.asksForAlternative(key, answer: c) { stage = .better } else { openReveal(key) }
    }

    private func openReveal(_ key: ReviewLogic.KeyMove) {
        cursor = MoveTree.mainNodeId(key.ply.index)
        sheetCollapsed = false
        stage = .reveal
    }

    private func tryBetter(_ move: UCIMove, _ key: ReviewLogic.KeyMove) async {
        guard stage == .better, !judging, let applied = ChessLogic.apply(move, to: key.ply.fenBefore) else { return }
        let p = key.ply
        betterFen = applied.fen
        judging = true
        defer { judging = false; openReveal(key) }
        var altLoss = 0.0
        if move.uci != p.uci && move.uci != p.bestMove {
            guard let ev = try? await StockfishEngine.shared.evaluate(fen: applied.fen, depth: 16, timeout: 20) else { return }
            altLoss = WinningChances.winningChancesLost(evalBefore: Double(p.evalBefore), evalAfter: Double(ev.scoreCp))
        }
        let j = ReviewLogic.judgeBetter(playedUci: p.uci, bestUci: p.bestMove, altUci: move.uci, playedLoss: ReviewLogic.loss(p), altLoss: altLoss)
        if j.ok { Haptics.success(); Sounds.play(.correct) } else { Haptics.error(); Sounds.play(.incorrect) }
        betterResult = (ReviewLogic.betterMessage(j, altSan: applied.san, playedSan: p.san), j.ok, move.uci)
        if let i = answers.firstIndex(where: { $0.ply == p.index }) {
            answers[i].better = .init(uci: move.uci, ok: j.ok)
        }
        // The alternative becomes a line to explore from the position.
        tree?.addMove(from: MoveTree.mainNodeId(p.index), .init(uci: applied.move.uci, san: applied.san, fen: applied.fen))
    }

    private func next() {
        if qi + 1 < keys.count {
            qi += 1
            stage = .question
        } else {
            stage = .summary
            cursor = MoveTree.mainNodeId(plies.count)
            confetti += 1
            Sounds.play(.achievement)
            let score = answers.reduce(0) { $0 + ReviewLogic.scoreAnswer($1.answer, verdict: $1.verdict) }
            Task { try? await API.saveReview(gameId: gameId, answers: answers, score: score, maxScore: keys.count * 2) }
        }
    }

    private func save(_ p: ReviewPly) async {
        guard savingFen == nil else { return }
        savingFen = p.fenBefore
        defer { savingFen = nil }
        let row = ReviewLogic.trainingRow(p, gameId: gameId, depth: GameAnalyzer.initialDepth, now: ISODate.format(Date()))
        do {
            try await API.insertBlunders([row], revive: true)
            inTraining.insert(p.fenBefore)
            Haptics.success()
            Sounds.play(.correct)
            await refreshTraining()
        } catch {
            Haptics.error()
        }
    }

    // MARK: Analysis board

    private func analysisBoard(arrows: [BoardArrow]) -> some View {
        let node = tree?[cursor]
        let fen = node?.fen ?? Position.standard.fen
        let ev = engineOn ? nodeEvals[fen] : nil
        var all = arrows
        if let best = ev?.bestMove, let b = UCIMove(best) { all.append(BoardArrow(from: b.from, to: b.to, color: PC.inaccuracy.opacity(0.6))) }
        return VStack(spacing: 8) {
            ChessBoardView(
                fen: fen,
                orientation: userColor,
                lastMove: node?.uci.flatMap(UCIMove.init),
                movable: ChessLogic.sideToMove(fen),
                arrows: all,
                onMove: { move in branch(move) }
            )
            .accessibilityIdentifier("review-board")
            navBar
            if engineOn { engineLine(fen: fen, ev: ev) }
        }
    }

    private func branch(_ move: UCIMove) {
        guard let fen = currentFen, let applied = ChessLogic.apply(move, to: fen) else { return }
        if let id = tree?.addMove(from: cursor, .init(uci: applied.move.uci, san: applied.san, fen: applied.fen)) { cursor = id }
    }

    private var navBar: some View {
        let t = tree
        let hasNext = t?.next(cursor) != nil
        return HStack(spacing: 6) {
            navButton("backward.end.fill", id: "nav-first", label: "First move", enabled: cursor != MoveTree.rootId) { cursor = MoveTree.rootId }
            navButton("chevron.left", id: "nav-prev", label: "Previous move", enabled: cursor != MoveTree.rootId) {
                if let p = t?.prev(cursor) { cursor = p }
            }
            navButton("chevron.right", id: "nav-next", label: "Next move", enabled: hasNext) {
                if let n = t?.next(cursor) { cursor = n }
            }
            navButton("forward.end.fill", id: "nav-last", label: "Last move", enabled: hasNext) {
                if let t { cursor = t.lineEnd(cursor) }
            }
            Button {
                engineOn.toggle()
            } label: {
                Text("Engine").font(PCFont.pill).foregroundStyle(PC.ink)
                    .frame(maxWidth: .infinity, minHeight: 40)
                    .background(engineOn ? PC.accent.opacity(0.18) : PC.surface)
                    .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
            }
            .accessibilityIdentifier("engine-toggle")
            .accessibilityAddTraits(engineOn ? .isSelected : [])
        }
    }

    private func navButton(_ symbol: String, id: String, label: String, enabled: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol).font(.system(size: 15, weight: .semibold)).foregroundStyle(PC.ink)
                .frame(maxWidth: .infinity, minHeight: 40)
                .background(PC.surface)
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
        }
        .disabled(!enabled)
        .opacity(enabled ? 1 : 0.4)
        .accessibilityLabel(label)
        .accessibilityIdentifier(id)
    }

    private func engineLine(fen: String, ev: EngineEval?) -> some View {
        let side = ChessLogic.sideToMove(fen)
        let line = ev.map { ChessLogic.playLine(Array($0.pv.prefix(6)), from: fen).map(\.san).joined(separator: " ") } ?? "Depth \(Self.exploreDepth)…"
        return HStack(spacing: 8) {
            Text(ev.map { ReviewLogic.formatEval($0.scoreCp, sideToMove: side) } ?? "…")
                .font(PCFont.mono(14, .semibold)).foregroundStyle(PC.ink)
                .frame(width: 56, alignment: .leading)
                .accessibilityIdentifier("engine-eval")
            Text(line).font(PCFont.mono(12)).foregroundStyle(PC.ink).lineLimit(1)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 8).padding(.vertical, 6)
        .background(PC.surface)
        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
    }

    @ViewBuilder private var moveList: some View {
        if let tree {
            ReviewMoveList(tree: tree, cursor: cursor, classOf: classOf, color: color) { cursor = $0 } onDelete: {
                var t = tree
                cursor = t.deleteVariation(cursor)
                self.tree = t
            }
        }
    }

    private func classOf(_ id: String) -> ReviewClass? {
        guard let n = tree?[id], n.main, n.ply > 0, n.ply - 1 < verdicts.count else { return nil }
        return verdicts[n.ply - 1]
    }

    // MARK: Summary

    private var summary: some View {
        let done = saved?.answers ?? answers
        let exact = done.filter { $0.answer == $0.verdict }.count
        let score = saved?.score ?? done.reduce(0) { $0 + ReviewLogic.scoreAnswer($1.answer, verdict: $1.verdict) }
        let node = tree?[cursor]
        let mainIndex: Int? = node.flatMap { $0.main && $0.ply > 0 ? $0.ply - 1 : nil }
        let shown = mainIndex.flatMap { $0 < plies.count ? plies[$0] : nil }
        let bestArrow: [BoardArrow] = shown.flatMap { s in
            ReviewLogic.loss(s) >= 10 && !engineOn ? s.bestMove.flatMap(UCIMove.init).map { [BoardArrow(from: $0.from, to: $0.to)] } : nil
        } ?? []
        return ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                analysisBoard(arrows: bestArrow)
                if let shown { moveCard(shown) }
                EvalGraph(series: ReviewLogic.evalSeries(plies), cursor: mainIndex) { cursor = MoveTree.mainNodeId($0 + 1) }
                    .frame(height: 90)
                if !keys.isEmpty {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Your reads").font(PCFont.label)
                        Text("You read \(exact) of \(keys.count) moves right").font(PCFont.headingLG)
                            .accessibilityIdentifier("review-score")
                        Text(verbatim: "\(score)/\(saved?.maxScore ?? keys.count * 2) points").font(PCFont.mono(13))
                    }
                    .foregroundStyle(PC.ink)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .pcCard()
                }
                HStack(spacing: 10) {
                    accuracyTile("White accuracy", ReviewLogic.gameAccuracy(plies, side: .white))
                    accuracyTile("Black accuracy", ReviewLogic.gameAccuracy(plies, side: .black))
                }
                VStack(alignment: .leading, spacing: 8) {
                    Text("Every move").font(PCFont.label).foregroundStyle(PC.ink)
                    moveList
                }
                .frame(maxWidth: .infinity, alignment: .leading)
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
    }

    /// The selected game move: verdict, the engine's move, save to training.
    private func moveCard(_ p: ReviewPly) -> some View {
        let verdict = p.index < verdicts.count ? verdicts[p.index] : nil
        return VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                Text(moveLabel(p)).font(PCFont.mono(14, .semibold)).foregroundStyle(PC.ink)
                if let verdict { verdictChip(verdict) } else { Text("Book").font(PCFont.pill).foregroundStyle(PC.ink) }
                Spacer()
                Text(p.mover == userColor ? "You" : "Opponent").font(PCFont.small).foregroundStyle(PC.ink)
            }
            if let verdict {
                Text(ReviewLogic.revealLine(p, verdict: verdict, bestSan: p.bestMove.map { ChessLogic.san($0, in: p.fenBefore) }))
                    .font(PCFont.body).foregroundStyle(PC.ink)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if ReviewLogic.canSaveToTraining(p, userColor: userColor) { saveButton(p) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .pcCard(padding: 12, shadow: false)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("review-move-card")
    }

    private func verdictChip(_ c: ReviewClass) -> some View {
        Text(c.label)
            .font(PCFont.mono(14, .semibold))
            .foregroundStyle(c == .inaccuracy ? PC.ink : Color.white)
            .padding(.horizontal, 8).padding(.vertical, 4)
            .background(color(c))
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
        case .great: Color(red: 0.13, green: 0.55, blue: 0.50) // teal: apart from the theme accent and Mistake
        case .good: PC.correct
        case .inaccuracy: PC.surface3
        case .mistake: PC.mistake
        case .blunder: PC.incorrect
        }
    }
}

/// The move list: the game and every side line right after its branch, tap to jump.
private struct ReviewMoveList: View {
    let tree: MoveTree
    let cursor: String
    let classOf: (String) -> ReviewClass?
    let color: (ReviewClass) -> Color
    let onPick: (String) -> Void
    let onDelete: () -> Void

    var body: some View {
        let lines = tree.notationLines()
        VStack(alignment: .leading, spacing: 4) {
            ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
                FlowRow(spacing: 4) {
                    ForEach(line.items) { item in chip(item) }
                }
                .padding(.leading, line.depth > 0 ? 8 + CGFloat(line.depth - 1) * 12 : 0)
                .overlay(alignment: .leading) {
                    if line.depth > 0 { Rectangle().fill(PC.ink.opacity(0.4)).frame(width: 2).padding(.leading, CGFloat(line.depth - 1) * 12) }
                }
            }
            if tree[cursor]?.main == false {
                Button(action: onDelete) {
                    Label("Delete this line", systemImage: "trash").font(PCFont.pill).foregroundStyle(PC.ink)
                }
                .padding(.top, 4)
                .accessibilityIdentifier("delete-line")
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("review-moves")
    }

    private func chip(_ item: MoveTree.NotationItem) -> some View {
        let c = classOf(item.id)
        let colored = c != nil && c != .good
        return Button {
            onPick(item.id)
        } label: {
            Text(verbatim: item.text)
                .font(item.main ? PCFont.mono(12) : PCFont.mono(11).italic())
                .foregroundStyle(colored && c != .inaccuracy ? Color.white : PC.ink)
                .padding(.horizontal, 6).padding(.vertical, 4)
                .background(colored ? color(c!) : PC.surface)
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: cursor == item.id ? 2 : 0.5))
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier(item.main ? "move-main" : "move-side")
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
                    Rectangle().fill(PC.accent).frame(width: 2).position(x: pt(cursor).x, y: h / 2)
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
