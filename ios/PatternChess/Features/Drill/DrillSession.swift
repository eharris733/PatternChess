import ChessKit
import Foundation
import Observation

/// What the drill screen writes after a result. The live implementation
/// (`LiveDrillRecorder`) sends the SR patch and session counts; previews and
/// tests use a no-op.
@MainActor
protocol DrillRecorder: AnyObject {
    /// First attempt or retry of one position finished. Returns a "practice"
    /// note (the position wasn't due, so mastery didn't move) when relevant.
    func record(_ item: BlunderRow, success: Bool, isFirstAttempt: Bool) async -> DrillRecordNote?
    /// Session counters changed (goal counts skip opening drills).
    func progress(attempted: Int, correct: Int, goalAttempted: Int, goalCorrect: Int) async
}

struct DrillRecordNote: Equatable {
    var practiceDueAt: Date?
}

/// The native port of the stored-sequence drill in src/state/trainingStore.ts
/// (`processMove`), without the on-device engine: a move is right when it is
/// the line's move, a stored alternative first move (`correct_moves`), or the
/// player's repertoire move in an opening drill.
@MainActor
@Observable
final class DrillSession {
    enum Phase: Equatable { case introducing, solving, checking, stepCorrect, correct, incorrect, complete }
    enum Tone: Equatable { case success, danger, info }

    struct Feedback: Equatable {
        var message: String
        var tone: Tone
    }

    /// The player's saved repertoire move for a position (opening drills).
    struct RepertoireMove: Equatable { var uci: String; var san: String }

    private(set) var items: [BlunderRow]
    private(set) var index = 0
    private(set) var phase: Phase = .solving
    private(set) var fen: String = ""
    private(set) var lastMove: UCIMove?
    private(set) var arrows: [BoardArrow] = []
    private(set) var marks: [BoardMark] = []
    private(set) var feedback: Feedback?
    private(set) var stepFeedback: String?
    private(set) var practiceNote: DrillRecordNote?
    private(set) var hintLevel = 0
    /// The answer as SAN, shown after a solve (or after a miss with show-answer on).
    private(set) var solutionText: String?
    /// The move that solved the current position (opening drills offer "Add to repertoire").
    private(set) var solvedMove: (uci: String, san: String)?
    private(set) var plies: [String] = []
    private(set) var ply = 0

    private(set) var attemptedIds = Set<String>()
    private(set) var totalAttempted = 0
    private(set) var totalCorrect = 0
    private(set) var goalAttempted = 0
    private(set) var goalCorrect = 0

    var showAnswerOnMiss = false
    /// `profiles.autoplay_refutation` (default on, like the web's `?? true`):
    /// after every miss, play why the move fails, then the solution when
    /// `showAnswerOnMiss` is on. Ports `useLineAutoplay` (700 ms a move).
    var autoplayRefutation = true
    /// `profiles.reveal_before_solve` (off = "Hide extra info when solving"):
    /// show the kind and the game's move while solving.
    var revealBeforeSolve = false
    /// True while a post-miss line is playing on the board.
    private(set) var autoplaying = false
    /// Milliseconds between autoplayed positions (`STEP_MS` in useLineAutoplay).
    static let autoplayStepMs: UInt64 = 700
    /// The refutation shown is at most this many plies (the PV can run long).
    static let maxRefutationPlies = 10
    private var autoplayToken = 0
    /// Judge moves outside the stored answers with on-device Stockfish.
    var useEngine = true
    var repertoire: (_ side: BoardSide, _ fen: String) -> RepertoireMove? = { _, _ in nil }
    /// Called when a free player's daily cap is reached mid-session; return
    /// true to stop before the next position.
    var shouldStopBeforeNext: (BlunderRow) -> Bool = { _ in false }
    /// More positions may still join (a guest's import is running): the last
    /// button reads "Next", not "Finish".
    var moreMayCome = false
    /// The session ended on that cap (not by running out of positions).
    private(set) var cappedOut = false

    private weak var recorder: DrillRecorder?
    private var sequenceToken = 0
    private var usedFullHint = Set<String>()

    init(items: [BlunderRow], recorder: DrillRecorder?) {
        self.items = items
        self.recorder = recorder
        if items.isEmpty { phase = .complete } else { load(0) }
    }

    var current: BlunderRow? { items.indices.contains(index) ? items[index] : nil }
    var playerSide: BoardSide { current?.sideToMove == "black" ? .black : .white }
    var progressText: String { "\(min(index + 1, items.count))/\(items.count)" }
    var isLast: Bool { index >= items.count - 1 }

    var prompt: String {
        guard let item = current else { return "" }
        if item.drillKind == .opening { return "Play the move for \(playerSide.label)" }
        return "Find the best move"
    }

    // MARK: Flow

    private func load(_ i: Int) {
        index = i
        sequenceToken += 1
        stopAutoplay()
        guard let item = current else {
            phase = .complete
            return
        }
        let line = DrillLine.compute(fen: item.fen, pv: item.solutionLine?.pv, evalBefore: item.evalBefore)
        if !line.plies.isEmpty {
            plies = line.plies
        } else if let first = item.correctMoves?.first?.move {
            plies = [first]
        } else {
            plies = []
        }
        ply = 0
        fen = item.fen
        lastMove = nil
        arrows = []
        marks = []
        feedback = nil
        stepFeedback = nil
        practiceNote = nil
        solvedMove = nil
        hintLevel = 0
        solutionText = nil
        phase = .solving
        if item.drillKind == .opening, playIntros, !introducedIds.contains(item.id), let gameId = item.gameId {
            introducedIds.insert(item.id)
            startIntro(item: item, gameId: gameId)
        }
    }

    // MARK: Opening intro (src/chess/openingLine.ts introLineTo)

    /// Replay the player's own game up to an opening drill's position, 400 ms
    /// a move, the first time it shows this session (skippable).
    var playIntros = true
    private var introducedIds = Set<String>()
    static let maxIntroPlies = 30

    private func startIntro(item: BlunderRow, gameId: String) {
        let token = sequenceToken
        phase = .introducing
        Task { @MainActor in
            guard let game = try? await API.game(id: gameId), let pgn = game.pgn else { return self.endIntro(token) }
            let positions = GameAnalyzer.positions(pgn: pgn)
            let target = ChessLogic.epd(item.fen)
            guard let end = positions.prefix(Self.maxIntroPlies + 1).firstIndex(where: { ChessLogic.epd($0.fen) == target }), end > 0 else {
                return self.endIntro(token)
            }
            for j in 0...end {
                guard self.sequenceToken == token, self.phase == .introducing else { return }
                self.fen = positions[j].fen
                self.lastMove = j > 0 ? positions[j - 1].uciMove.flatMap(UCIMove.init) : nil
                if j < end { try? await Task.sleep(nanoseconds: 400_000_000) }
            }
            self.endIntro(token)
        }
    }

    private func endIntro(_ token: Int) {
        guard sequenceToken == token, phase == .introducing, let item = current else { return }
        fen = item.fen
        phase = .solving
    }

    /// "Skip" during the intro.
    func skipIntro() { endIntro(sequenceToken) }

    func next() {
        guard phase == .correct || phase == .incorrect else { return }
        let nextIndex = index + 1
        if nextIndex >= items.count || shouldStopBeforeNext(items[nextIndex]) {
            if nextIndex < items.count { cappedOut = true }
            index = nextIndex
            phase = .complete
            return
        }
        load(nextIndex)
    }

    /// New positions found while the session runs (a first import still being
    /// analyzed). Port of trainingStore.mergeQueue: everything up to and
    /// including the position on the board stays put; untried positions after
    /// it are re-ranked with the new ones (`rank`, e.g. showcase order), and a
    /// session that ran out of positions carries on with them.
    func mergeQueue(_ rows: [BlunderRow], rank: ([BlunderRow]) -> [BlunderRow] = { $0 }) {
        guard !cappedOut else { return }
        let known = Set(items.map(\.id))
        let fresh = rows.filter { !known.contains($0.id) }
        guard !fresh.isEmpty else { return }
        let ranOut = phase == .complete
        let headLength = ranOut ? items.count : min(index + 1, items.count)
        let head = Array(items.prefix(headLength))
        let tail = Array(items.dropFirst(headLength))
        var nextTail = rank(tail.filter { !attemptedIds.contains($0.id) } + fresh)
        for (i, b) in tail.enumerated() where attemptedIds.contains(b.id) {
            nextTail.insert(b, at: min(i, nextTail.count))
        }
        items = head + nextTail
        if ranOut, let next = items.indices.contains(headLength) ? items[headLength] : nil {
            if shouldStopBeforeNext(next) {
                cappedOut = true
                return
            }
            load(headLength)
        }
    }

    /// `drillProps` (src/state/trainingStore.ts): what PostHog gets per drill.
    static func drillProps(_ b: BlunderRow) -> [String: Any] {
        var p: [String: Any] = [
            "kind": b.drillKind.rawValue,
            "attacking": Showcase.isAttackingMiss(b),
            "defensive": (b.motifs ?? []).contains("defensiveMistake"),
            "is_new": b.attemptCount == 0,
        ]
        if let phase = b.phase { p["phase"] = phase }
        if let swing = b.evalSwing { p["swing"] = swing }
        return p
    }

    /// After a miss: back to the position for another go (doesn't move SR again).
    func retry() {
        guard phase == .incorrect, let item = current else { return }
        sequenceToken += 1
        stopAutoplay()
        ply = 0
        fen = item.fen
        lastMove = nil
        arrows = []
        marks = []
        feedback = nil
        stepFeedback = nil
        solutionText = nil
        phase = .solving
    }

    /// Hint level 1 highlights the piece to move; level 2 draws the move and
    /// the position then earns no credit (web: "hint L1 free / L2 no credit").
    func hint() {
        guard phase == .solving, let item = current, let expected = plies[safe: ply].flatMap({ UCIMove(DrillLine.normalize($0)) }) else { return }
        hintLevel = min(2, hintLevel + 1)
        if hintLevel == 1 {
            marks = [BoardMark(square: expected.from, color: PC.accentLight.opacity(0.7))]
        } else {
            marks = []
            arrows = [BoardArrow(from: expected.from, to: expected.to, color: PC.accent.opacity(0.85))]
            usedFullHint.insert(item.id)
        }
    }

    /// Reveal the answer after a miss (stops a line that is still playing).
    func revealSolution() {
        stopAutoplay()
        showSolution()
    }

    private func showSolution() {
        guard let item = current else { return }
        solutionText = solutionLineText(item)
        if let first = plies.first.flatMap({ UCIMove(DrillLine.normalize($0)) }) {
            fen = item.fen
            lastMove = nil
            arrows = [BoardArrow(from: first.from, to: first.to)]
        }
    }

    private func solutionLineText(_ item: BlunderRow) -> String? {
        let line = ChessLogic.playLine(plies, from: item.fen)
        return line.isEmpty ? nil : ChessLogic.numbered(line.map(\.san), from: item.fen)
    }

    // MARK: Post-miss autoplay (useLineAutoplay)

    /// Plays the refutation of the missed move from the position after it,
    /// then (show-answer on) the solution from the step position, one move
    /// every 700 ms. Without a stored or judged line the engine is asked for
    /// one. Ends on the answer arrow when show-answer is on.
    private func startAutoplay(stepFen: String, afterFen: String, playedPv: [String]?) {
        autoplayToken += 1
        let token = autoplayToken
        let solutionPlies = Array(plies.dropFirst(ply))
        let showAnswer = showAnswerOnMiss
        let useEngine = self.useEngine
        autoplaying = true
        Task { @MainActor in
            var pv = playedPv ?? []
            if pv.isEmpty, useEngine {
                pv = (try? await StockfishEngine.shared.evaluate(fen: afterFen, depth: 12, timeout: 6))?.pv ?? []
            }
            guard self.autoplayToken == token else { return }
            let refutation = ChessLogic.playLine(Array(pv.prefix(Self.maxRefutationPlies)), from: afterFen)
            let solution = showAnswer ? ChessLogic.playLine(solutionPlies, from: stepFen) : []
            var frames: [(fen: String, move: UCIMove?)] = refutation.map { ($0.fen, $0.move) }
            if !solution.isEmpty {
                frames.append((stepFen, nil))
                frames += solution.map { ($0.fen, $0.move) }
            }
            for frame in frames {
                try? await Task.sleep(nanoseconds: Self.autoplayStepMs * 1_000_000)
                guard self.autoplayToken == token, self.phase == .incorrect else { return }
                self.marks = []
                self.fen = frame.fen
                self.lastMove = frame.move
            }
            if !frames.isEmpty { try? await Task.sleep(nanoseconds: Self.autoplayStepMs * 1_000_000) }
            guard self.autoplayToken == token, self.phase == .incorrect else { return }
            self.autoplaying = false
            if showAnswer { self.showSolution() }
        }
    }

    /// Cancels a playing line where it is.
    func stopAutoplay() {
        autoplayToken += 1
        autoplaying = false
    }

    /// "Skip": stop the line and show where it ends (the answer, when on).
    func skipAutoplay() {
        guard autoplaying else { return }
        stopAutoplay()
        if showAnswerOnMiss { showSolution() }
    }

    // MARK: Moves

    func play(_ move: UCIMove) {
        guard phase == .solving, let item = current else { return }
        let isStep0 = ply == 0
        let stepFen = fen
        let uci = move.uci
        guard let applied = ChessLogic.apply(move, to: stepFen) else { return }

        let expected = plies[safe: ply]
        var isCorrect = expected.map { DrillLine.sameUci($0, uci) } ?? false
        if !isCorrect && isStep0 {
            isCorrect = (item.correctMoves ?? []).contains { DrillLine.sameUci($0.move, uci) }
        }
        let repertoireMove = item.drillKind == .opening && isStep0 ? repertoire(playerSide, item.fen) : nil
        let playedRepertoire = repertoireMove.map { DrillLine.sameUci($0.uci, uci) } ?? false
        if playedRepertoire { isCorrect = true }

        fen = applied.fen
        lastMove = move
        arrows = []
        marks = []
        stepFeedback = nil

        // Opening drill with a saved repertoire move: another good move is a
        // nudge back to the repertoire, no SR change.
        if isCorrect, let repertoireMove, !playedRepertoire {
            phase = .incorrect
            feedback = Feedback(message: "Good move, but your repertoire move is \(repertoireMove.san)", tone: .success)
            return
        }

        // Not a stored answer: let the engine judge it like the web does
        // (`evaluatePositionFull(fen, 18)` in trainingStore.processMove). Within
        // 5% of the best move = correct (ends the drill: the stored line no
        // longer applies); under 10% = "good, keep looking" with no SR change.
        if !isCorrect, useEngine, let bestEval = item.correctMoves?.first?.eval {
            phase = .checking
            let token = sequenceToken
            Task { @MainActor in
                // Nobody waits more than a few seconds for a verdict on a slow phone.
                let ev = try? await StockfishEngine.shared.evaluate(fen: applied.fen, depth: 18, movetimeMs: 5000, timeout: 12)
                guard self.sequenceToken == token, self.phase == .checking else { return }
                guard let ev else {
                    self.resolve(item: item, move: move, applied: applied, isStep0: isStep0, isCorrect: false, accepted: false, chancesLost: nil, stepFen: stepFen)
                    return
                }
                let lost = WinningChances.winPercent(bestEval) - WinningChances.winPercent(Double(-ev.scoreCp))
                if abs(lost) <= WinningChances.acceptThresholdPercent {
                    self.resolve(item: item, move: move, applied: applied, isStep0: isStep0, isCorrect: true, accepted: true, chancesLost: lost, stepFen: stepFen)
                } else if lost < WinningChances.inaccuracyThresholdPercent {
                    // Good but not best: snap back and keep solving; not an attempt.
                    self.fen = stepFen
                    self.lastMove = isStep0 ? nil : self.lastMove
                    self.phase = .solving
                    self.stepFeedback = "Good move, but keep looking for the best one"
                    if !isStep0, let prev = self.plies[safe: self.ply - 1].flatMap({ UCIMove(DrillLine.normalize($0)) }) {
                        self.lastMove = prev
                    }
                } else {
                    self.resolve(item: item, move: move, applied: applied, isStep0: isStep0, isCorrect: false, accepted: false, chancesLost: lost, stepFen: stepFen, playedPv: ev.pv)
                }
            }
            return
        }
        resolve(item: item, move: move, applied: applied, isStep0: isStep0, isCorrect: isCorrect, accepted: false, chancesLost: nil, stepFen: stepFen)
    }

    /// Finishes a move once it's judged: next step, solved, or missed.
    private func resolve(item: BlunderRow, move: UCIMove, applied: ChessLogic.Applied, isStep0: Bool,
                         isCorrect: Bool, accepted: Bool, chancesLost: Double?, stepFen: String,
                         playedPv: [String]? = nil) {
        let uci = move.uci
        let isLastStep = accepted || ply >= plies.count - 1
        if isCorrect && !isLastStep {
            // Intermediate step: auto-play the opponent's reply after a beat.
            phase = .stepCorrect
            stepFeedback = "Correct. Keep going."
            arrows = [BoardArrow(from: move.from, to: move.to)]
            Haptics.tap()
            let token = sequenceToken
            let replyRaw = plies[ply + 1]
            Task { @MainActor in
                try? await Task.sleep(nanoseconds: 450_000_000)
                guard self.sequenceToken == token, self.phase == .stepCorrect,
                      let reply = UCIMove(DrillLine.normalize(replyRaw)),
                      let after = ChessLogic.apply(reply, to: self.fen) else { return }
                self.fen = after.fen
                self.lastMove = reply
                self.arrows = []
                self.ply += 2
                self.hintLevel = 0
                self.stepFeedback = nil
                self.phase = .solving
            }
            return
        }

        let isFirstAttempt = !attemptedIds.contains(item.id)
        if isFirstAttempt { attemptedIds.insert(item.id) }
        let credited = isCorrect && !usedFullHint.contains(item.id)
        Analytics.capture("drill_completed", Self.drillProps(item).merging([
            "correct": isCorrect, "first_attempt": isFirstAttempt, "hint_level": hintLevel,
        ]) { _, new in new })

        if isCorrect {
            phase = .correct
            feedback = Feedback(message: item.drillKind == .opening ? "Great! \(applied.san) is the move." : "Correct", tone: .success)
            solvedMove = (uci: move.uci, san: applied.san)
            arrows = [BoardArrow(from: move.from, to: move.to)]
            // An opening's "Great!" gets the Great buzz; other solves the plain success.
            if item.drillKind == .opening { Haptics.great() } else { Haptics.success() }
            Sounds.play(.correct)
            let line = ChessLogic.playLine(plies, from: item.fen)
            if line.count > 1 { solutionText = ChessLogic.numbered(line.map(\.san), from: item.fen) }
        } else {
            phase = .incorrect
            let repeated = isStep0 && DrillLine.sameUci(uci, item.playedMove)
            let message: String
            if repeated {
                message = "This was the move you played in the game"
            } else if let chancesLost {
                switch WinningChances.classify(chancesLost) {
                case .blunder: message = "That's a blunder"
                case .mistake: message = "That's a mistake"
                default: message = "That's an inaccuracy"
                }
            } else {
                message = "Not the move"
            }
            feedback = Feedback(message: message, tone: .danger)
            marks = [BoardMark(square: move.to, color: PC.incorrect.opacity(0.45))]
            Haptics.error(); Sounds.play(.incorrect)
            if autoplayRefutation {
                // The engine's line after the move is why it fails; the game's
                // own move has its stored refutation.
                let pv = playedPv ?? (isStep0 && DrillLine.sameUci(uci, item.playedMove) ? item.solutionLine?.playedPv : nil)
                if showAnswerOnMiss { solutionText = solutionLineText(item) }
                startAutoplay(stepFen: stepFen, afterFen: applied.fen, playedPv: pv)
            } else if showAnswerOnMiss {
                showSolution()
            }
        }

        if isFirstAttempt {
            totalAttempted += 1
            if credited { totalCorrect += 1 }
            if item.drillKind != .opening {
                goalAttempted += 1
                if credited { goalCorrect += 1 }
            }
        }
        // Only the first attempt moves SR; a miss after a correct… can't happen,
        // and retries after a miss don't write again.
        if isFirstAttempt, let recorder {
            let success = credited
            Task { @MainActor in
                let note = await recorder.record(item, success: success, isFirstAttempt: true)
                if self.current?.id == item.id { self.practiceNote = note }
                await recorder.progress(attempted: self.totalAttempted, correct: self.totalCorrect,
                                        goalAttempted: self.goalAttempted, goalCorrect: self.goalCorrect)
            }
        }
    }
}

#if DEBUG
extension DrillSession {
    /// UI tests only: "<expected uci>|<a legal move that isn't an answer>".
    var debugAnswer: String {
        guard let item = current, let expected = plies[safe: ply] else { return "" }
        let answers = Set([expected] + (ply == 0 ? (item.correctMoves ?? []).map(\.move) : []))
        var wrong = ""
        if let pos = Position(fen: fen) {
            let board = Board(position: pos)
            outer: for piece in pos.pieces where piece.color == pos.sideToMove {
                for to in board.legalMoves(forPieceAt: piece.square) {
                    let uci = piece.square.notation + to.notation
                    if !answers.contains(where: { DrillLine.sameUci($0, uci) }) && !(piece.kind == .pawn && (to.rank.value == 8 || to.rank.value == 1)) {
                        wrong = uci
                        break outer
                    }
                }
            }
        }
        return DrillLine.normalize(expected) + "|" + wrong
    }
}
#endif

extension Array {
    subscript(safe i: Int) -> Element? { indices.contains(i) ? self[i] : nil }
}
