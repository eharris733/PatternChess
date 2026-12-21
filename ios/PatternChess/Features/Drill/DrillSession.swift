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
/// (`processMove`, `retry`, `playRevealedAnswer`), with the 2026-12-16 review
/// rules: a miss keeps the wrong move for a beat (with the autoplay pref, the
/// opponent's reply too), then slides back to the position by itself; only the
/// first attempt counts for SR; after `DrillCopy.tries` misses the answer is
/// drawn and the board takes only that move; Next comes after a solve or once
/// the answer is played. A position missed on its first try comes back until
/// it's solved cleanly (`withReturn`), so the session ends with none missed;
/// the returns never change the score, the counts or the ladder.
@MainActor
@Observable
final class DrillSession {
    enum Phase: Equatable { case introducing, solving, checking, stepCorrect, incorrect, revealed, correct, complete }
    enum Tone: Equatable { case success, danger }

    /// A miss's label ("That's a blunder" / "4…h6 · Not book"). A nudge ("good
    /// but not best") is no try and never counts.
    struct Miss: Equatable {
        var label: String
        var tone: Tone
        var nudge: Bool
    }

    private(set) var items: [BlunderRow]
    private(set) var index = 0
    private(set) var phase: Phase = .solving
    private(set) var fen: String = ""
    private(set) var lastMove: UCIMove?
    private(set) var arrows: [BoardArrow] = []
    private(set) var marks: [BoardMark] = []
    private(set) var miss: Miss?
    private(set) var stepFeedback: String?
    private(set) var practiceNote: DrillRecordNote?
    private(set) var hintLevel = 0
    private(set) var plies: [String] = []
    private(set) var ply = 0

    /// Misses on the position on the board (resets with each new position).
    private(set) var missStreak = 0
    /// The answer after the last try (revealed phase): drawn until it's played.
    private(set) var answer: (uci: String, san: String)?
    private(set) var answerPlayed = false
    /// A wrong move on the revealed board (the view shakes the board).
    private(set) var rejectedAnswers = 0

    /// The engine's view of the solving move, for the swing bar: `before` from
    /// the player's side, `after` from the opponent's.
    struct Swing: Equatable {
        var before: Double
        var after: Double
    }
    private(set) var swing: Swing?

    /// After a solve: the first move played and whether it was the best one.
    private(set) var solvedSan: String?
    private(set) var solvedBest = true
    /// Opening drills: what the answer is (book / engine's top / good).
    private(set) var openingVerdict: OpeningVerdict?
    /// "Best line" (the solution after a solve, or the revealed answer's line).
    private(set) var bestLine: String?
    /// "Your game": the game move and its refutation.
    private(set) var gameLine: String?
    /// The lines are still being worked out by the engine.
    private(set) var linesPending = false

    /// First-try result per position, in the order played (`sessionLog`).
    private(set) var sessionLog: [Bool] = []
    /// Position ids, parallel to `sessionLog`.
    private(set) var sessionOrder: [String] = []
    /// Missed on the first try, then solved cleanly on a later showing.
    private(set) var fixedIds = Set<String>()
    private(set) var attemptedIds = Set<String>()
    /// Mastery boxes filled this session, and positions that filled the fourth.
    private(set) var boxesUp = 0
    private(set) var newlyMastered = 0
    /// Where each position played so far stands on the ladder now.
    private var srStates: [String: SrState] = [:]
    private(set) var totalAttempted = 0
    private(set) var totalCorrect = 0
    private(set) var goalAttempted = 0
    private(set) var goalCorrect = 0

    /// `profiles.reveal_before_solve`: say what was played in the game while solving.
    var revealGameMove = false
    /// `profiles.autoplay_refutation` (default on): after a miss the
    /// opponent's reply plays on the board before it slides back.
    var autoplayRefutation = true
    /// Slide back after a miss by itself (tests turn it off and call `retry`).
    var autoSlideBack = true
    /// Judge moves outside the stored answers with on-device Stockfish.
    var useEngine = true
    /// The most positions this session hands out (a guest's free ones left).
    var sessionCap: Int?
    /// Opening drills: how many of the player's games left theory with this
    /// position's move (blunder id → games), for "In 3 games you played…".
    var openingExitGames: [String: Int] = [:]
    /// Called when a free player's daily cap is reached mid-session; return
    /// true to stop before the next position.
    var shouldStopBeforeNext: (BlunderRow) -> Bool = { _ in false }
    /// More positions may still join (a guest's import is running): the last
    /// button reads "Next", not "Finish".
    var moreMayCome = false
    /// The session ended on that cap (not by running out of positions).
    private(set) var cappedOut = false

    /// Beats after a miss, in ms: the reply shows at 700, the board slides
    /// back at 1100 (1700 with the reply, 1800 after a nudge). TrainingRoute.tsx.
    static let replyMs: UInt64 = 700
    static let slideBackMs: UInt64 = 1100
    static let slideBackWithReplyMs: UInt64 = 1700
    static let slideBackNudgeMs: UInt64 = 1800
    /// Lines shown after a solve are at most this many plies.
    static let maxLinePlies = 10
    /// In a long session a miss returns after this many others, not at the very end.
    static let returnAfter = 10

    private weak var recorder: DrillRecorder?
    private var sequenceToken = 0
    private var usedFullHint = Set<String>()
    /// Where the last miss happened (the reveal shows the answer there).
    private var missStepFen: String?
    private var missPly = 0

    init(items: [BlunderRow], recorder: DrillRecorder?) {
        self.items = items
        self.recorder = recorder
        if items.isEmpty { phase = .complete } else { load(0) }
    }

    var current: BlunderRow? { items.indices.contains(index) ? items[index] : nil }
    var playerSide: BoardSide { current?.sideToMove == "black" ? .black : .white }
    var isLast: Bool { index >= items.count - 1 && !(current.map { stillMissed($0.id) } ?? false) }
    var isOpening: Bool { current?.drillKind == .opening }

    /// Positions this session hands out, fixed when it starts (`sessionTotalOf`):
    /// every one tried plus the untried ones still to come, within the cap.
    var sessionTotal: Int {
        let untried = Set(items.map(\.id)).subtracting(attemptedIds).count
        var total = attemptedIds.count + untried
        if let sessionCap { total = min(total, max(sessionCap, attemptedIds.count)) }
        return max(total, attemptedIds.count)
    }

    /// The position on the board is still to get its first try (the gold segment).
    var currentFresh: Bool {
        guard let current, phase != .complete else { return false }
        return !attemptedIds.contains(current.id)
    }

    /// Missed on the first try and not solved cleanly since.
    func stillMissed(_ id: String) -> Bool {
        guard let i = sessionOrder.firstIndex(of: id) else { return false }
        return !sessionLog[i] && !fixedIds.contains(id)
    }

    /// Missed positions still to be solved before the session ends.
    var missesLeft: Int { sessionOrder.filter(stillMissed).count }

    /// Positions left: the untried ones and the misses still to solve. It only goes down.
    var left: Int { max(0, sessionTotal - sessionLog.count) + missesLeft }

    /// A position missed earlier in the session, back for another try.
    var isReturning: Bool {
        guard let current else { return false }
        return items.prefix(index).contains { $0.id == current.id }
    }

    /// First-try results with the misses solved since counted as solved (the end card's segments).
    var segmentResults: [Bool] { zip(sessionOrder, sessionLog).map { $1 || fixedIds.contains($0) } }

    /// The position's place on the ladder, this session's result included.
    var currentSr: SrState? { current.map { srStates[$0.id] ?? SrState(of: $0) } }

    /// This solve filled a mastery box (it pops).
    var earnedBox: Bool {
        guard phase == .correct, practiceNote == nil, let item = current, !isReturning, let sr = currentSr else { return false }
        return sessionOrder.last == item.id && sessionLog.last == true && sr.cycleNumber > 0
    }

    /// Tries used on this position (the three dots).
    var triesUsed: Int { phase == .revealed ? DrillCopy.tries : min(DrillCopy.tries, missStreak) }

    /// The board takes a move: while solving, or the revealed answer.
    var acceptsMove: Bool { phase == .solving || (phase == .revealed && !answerPlayed) }

    /// "Next" is up: after a solve, or once the revealed answer is played.
    var canAdvance: Bool { phase == .correct || (phase == .revealed && answerPlayed) }

    /// The game's move in SAN (the walkthrough and the prompt).
    var playedSan: String? { current.map { ChessLogic.san($0.playedMove, in: $0.fen) } }

    /// The prompt under the board.
    var prompt: String {
        guard let item = current else { return "" }
        if item.drillKind == .opening {
            return [revealGameMove ? openingPlayedLine : nil, DrillCopy.findBook].compactMap { $0 }.joined(separator: " ")
        }
        return revealGameMove ? DrillCopy.yourGame(san: playedSan ?? item.playedMove) : ""
    }

    /// "In 3 games you played 4…h6 here.": hidden until the answer, unless `revealGameMove`.
    var openingPlayedLine: String? {
        guard let item = current, item.drillKind == .opening else { return nil }
        let san = DrillCopy.numberedSan(fen: item.fen, uci: item.playedMove) ?? item.playedMove
        return DrillCopy.openingYouPlayed(san: san, games: openingExitGames[item.id] ?? 1)
    }

    /// Moves the player has to find in this line (`userMovesRequired`).
    var movesRequired: Int { max(1, (plies.count + 1) / 2) }

    // MARK: Flow

    private func load(_ i: Int) {
        index = i
        sequenceToken += 1
        missStreak = 0
        usedFullHint = []
        guard let item = current else {
            phase = .complete
            return
        }
        reset(item)
        if item.drillKind == .opening, playIntros, !introducedIds.contains(item.id), let gameId = item.gameId {
            introducedIds.insert(item.id)
            startIntro(item: item, gameId: gameId)
        }
    }

    /// Puts the position back as it started (a new position, or a slide-back).
    private func reset(_ item: BlunderRow) {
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
        miss = nil
        stepFeedback = nil
        practiceNote = nil
        hintLevel = 0
        answer = nil
        answerPlayed = false
        solvedSan = nil
        solvedBest = true
        swing = nil
        openingVerdict = nil
        bestLine = nil
        gameLine = nil
        linesPending = false
        phase = .solving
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
        lastMove = nil
        phase = .solving
    }

    /// "Skip" during the intro.
    func skipIntro() { endIntro(sequenceToken) }

    func next() {
        guard canAdvance else { return }
        items = withReturn()
        // A daily limit holds back new positions, never a missed one coming back.
        let blocked = { (b: BlunderRow) in !self.attemptedIds.contains(b.id) && self.shouldStopBeforeNext(b) }
        guard let nextIndex = items.indices.dropFirst(index + 1).first(where: { !blocked(items[$0]) }) else {
            cappedOut = items.contains(where: blocked)
            index = items.count
            sequenceToken += 1
            phase = .complete
            return
        }
        load(nextIndex)
    }

    /// The queue with the position on the board added again while it's still missed.
    private func withReturn() -> [BlunderRow] {
        guard let item = current, stillMissed(item.id) else { return items }
        let newLeft = sessionTotal - attemptedIds.count
        var out = items
        out.insert(item, at: newLeft > Self.returnAfter * 2 ? min(out.count, index + 1 + Self.returnAfter) : out.count)
        return out
    }

    /// The position was deleted from the ⋯ menu: drop it and show the next.
    func removeCurrent() {
        guard let id = current?.id else { return }
        fixedIds.insert(id)
        items = items.enumerated().filter { $0.offset < index || $0.element.id != id }.map(\.element)
        if index >= items.count {
            sequenceToken += 1
            phase = .complete
        } else {
            load(index)
        }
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

    /// After a miss's beat (or a tap on the board): back to the position. The
    /// last try's miss goes to the revealed answer instead (`retry`).
    func retry() {
        guard phase == .incorrect, let item = current else { return }
        sequenceToken += 1
        if let miss, !miss.nudge, missStreak >= DrillCopy.tries {
            reveal(item)
            return
        }
        reset(item)
    }

    /// The answer on the position that was missed, drawn on the board until
    /// it's played (`retry` → phase `revealed`, then `playRevealedAnswer`).
    private func reveal(_ item: BlunderRow) {
        let stepFen = missStepFen ?? item.fen
        ply = missPly
        let raw = plies[safe: missPly] ?? item.correctMoves?.first?.move
        fen = stepFen
        lastMove = missPly > 0 ? plies[safe: missPly - 1].flatMap { UCIMove(DrillLine.normalize($0)) } : nil
        marks = []
        miss = nil
        stepFeedback = nil
        hintLevel = 0
        phase = .revealed
        if let raw, let move = UCIMove(DrillLine.normalize(raw)), let applied = ChessLogic.apply(move, to: stepFen) {
            answer = (raw, applied.san)
            answerPlayed = false
            arrows = [BoardArrow(from: move.from, to: move.to)]
        } else {
            answer = nil
            answerPlayed = true
            arrows = []
        }
    }

    /// The revealed answer, played on the board: only that move counts.
    private func playRevealed(_ move: UCIMove) {
        guard phase == .revealed, !answerPlayed, let answer, let item = current else { return }
        guard DrillLine.sameUci(answer.uci, move.uci), let applied = ChessLogic.apply(move, to: fen) else {
            rejectedAnswers += 1
            Haptics.warning()
            return
        }
        let stepFen = fen
        fen = applied.fen
        lastMove = move
        arrows = []
        answerPlayed = true
        Haptics.tap()
        if item.drillKind == .opening {
            openingVerdict = OpeningVerdict.make(for: item, uci: answer.uci, san: applied.san)
        } else {
            // The line only when there's more than the move itself.
            // From the start position the stored best line runs past the drill's moves.
            let pv = item.solutionLine?.pv ?? []
            let rest = ply == 0 && pv.count > 1 && DrillLine.sameUci(pv[0], answer.uci) ? pv : Array(plies.dropFirst(ply))
            let line = ChessLogic.playLine(Array(rest.prefix(Self.maxLinePlies)), from: stepFen)
            bestLine = line.count > 1 ? ChessLogic.numbered(line.map(\.san), from: stepFen) : nil
        }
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

    // MARK: Moves

    func play(_ move: UCIMove) {
        if phase == .revealed { return playRevealed(move) }
        guard phase == .solving, let item = current else { return }
        let isStep0 = ply == 0
        let stepFen = fen
        let uci = move.uci
        guard let applied = ChessLogic.apply(move, to: stepFen) else { return }

        let expected = plies[safe: ply]
        var isCorrect = expected.map { DrillLine.sameUci($0, uci) } ?? false
        /// Another stored answer than the line's first move: the line's replies
        /// don't fit it, so it solves the drill at once (the web's accepted deviation).
        var offLine = false
        if !isCorrect && isStep0 {
            isCorrect = (item.correctMoves ?? []).contains { DrillLine.sameUci($0.move, uci) }
            offLine = isCorrect
        }

        fen = applied.fen
        lastMove = move
        arrows = []
        marks = []
        stepFeedback = nil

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
                    self.resolve(item: item, move: move, applied: applied, isStep0: isStep0, isCorrect: true, accepted: true, chancesLost: lost, stepFen: stepFen, evalAfter: Double(ev.scoreCp))
                } else if lost < WinningChances.inaccuracyThresholdPercent {
                    self.nudge(isStep0: isStep0, stepFen: stepFen)
                } else {
                    self.resolve(item: item, move: move, applied: applied, isStep0: isStep0, isCorrect: false, accepted: false, chancesLost: lost, stepFen: stepFen, playedPv: ev.pv)
                }
            }
            return
        }
        resolve(item: item, move: move, applied: applied, isStep0: isStep0, isCorrect: isCorrect, accepted: offLine, chancesLost: nil, stepFen: stepFen)
    }

    /// "Good move, but keep looking for the best one": no try, no SR. On the
    /// first move it stands for a beat and slides back; mid-line it snaps back.
    private func nudge(isStep0: Bool, stepFen: String) {
        let message = "Good move, but keep looking for the best one"
        if !isStep0 {
            fen = stepFen
            lastMove = plies[safe: ply - 1].flatMap { UCIMove(DrillLine.normalize($0)) }
            phase = .solving
            stepFeedback = message
            return
        }
        phase = .incorrect
        miss = Miss(label: message, tone: .success, nudge: true)
        scheduleSlideBack(after: Self.slideBackNudgeMs)
    }

    /// Finishes a move once it's judged: next step, solved, or missed.
    private func resolve(item: BlunderRow, move: UCIMove, applied: ChessLogic.Applied, isStep0: Bool,
                         isCorrect: Bool, accepted: Bool, chancesLost: Double?, stepFen: String,
                         playedPv: [String]? = nil, evalAfter: Double? = nil) {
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
                guard self.sequenceToken == token, self.phase == .stepCorrect else { return }
                guard let reply = UCIMove(DrillLine.normalize(replyRaw)),
                      let after = ChessLogic.apply(reply, to: self.fen) else {
                    // The stored reply doesn't fit the board: the move was right,
                    // so it's solved rather than left waiting on a reply.
                    self.phase = .solving
                    self.resolve(item: item, move: move, applied: applied, isStep0: isStep0, isCorrect: true,
                                 accepted: true, chancesLost: nil, stepFen: stepFen)
                    return
                }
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
            let played = Array(plies.prefix(ply)) + [uci]
            let firstUci = played[0]
            let firstSan = played.count == 1 ? applied.san : ChessLogic.san(firstUci, in: item.fen)
            solvedSan = firstSan
            let isBest = [item.correctMoves?.first?.move, plies.first].compactMap { $0 }.contains { DrillLine.sameUci($0, firstUci) }
            solvedBest = isBest || (item.correctMoves?.first?.move == nil && plies.isEmpty)
            arrows = [BoardArrow(from: move.from, to: move.to)]
            if item.drillKind != .opening, let before = item.correctMoves?.first?.eval ?? item.evalBefore.map(Double.init) {
                // The best move never swings the bar: the evals only differ by search depth.
                let stored = item.correctMoves?.first { DrillLine.sameUci($0.move, firstUci) }?.eval
                if solvedBest {
                    swing = Swing(before: before, after: -before)
                } else if let after = stored.map({ -$0 }) ?? (isStep0 ? evalAfter : nil) {
                    swing = Swing(before: before, after: after)
                }
            }
            if item.drillKind == .opening {
                openingVerdict = OpeningVerdict.make(for: item, uci: firstUci, san: firstSan)
                Haptics.great()
            } else {
                Haptics.success()
                buildLines(item: item, played: played, finalFen: applied.fen)
            }
            Sounds.play(.correct)
            // Back again and solved without a miss or the answer: it's fixed.
            if !isFirstAttempt, missStreak == 0, credited { fixedIds.insert(item.id) }
        } else {
            phase = .incorrect
            missStreak += 1
            missStepFen = stepFen
            missPly = ply
            let repeated = isStep0 && DrillLine.sameUci(uci, item.playedMove)
            let label: String
            if item.drillKind == .opening && isStep0 {
                label = "\(DrillCopy.numberedSan(fen: stepFen, uci: uci) ?? applied.san) · \(DrillCopy.notBook)"
            } else if repeated {
                label = "This was the move you played in the game"
            } else if let chancesLost {
                switch WinningChances.classify(chancesLost) {
                case .blunder: label = "That's a blunder"
                case .mistake: label = "That's a mistake"
                default: label = "That's an inaccuracy"
                }
            } else {
                label = "Incorrect"
            }
            miss = Miss(label: label, tone: .danger, nudge: false)
            marks = [BoardMark(square: move.to, color: PC.incorrect.opacity(0.45))]
            Haptics.error(); Sounds.play(.incorrect)
            // The opponent's reply: the engine's line after the move, or the
            // game move's stored refutation.
            let pv = playedPv ?? (repeated ? item.solutionLine?.playedPv : nil)
            let reply = autoplayRefutation ? pv?.first.flatMap { UCIMove(DrillLine.normalize($0)) } : nil
            if let reply, let after = ChessLogic.apply(reply, to: applied.fen) {
                let token = sequenceToken
                if autoSlideBack {
                    Task { @MainActor in
                        try? await Task.sleep(nanoseconds: Self.replyMs * 1_000_000)
                        guard self.sequenceToken == token, self.phase == .incorrect else { return }
                        self.fen = after.fen
                        self.lastMove = reply
                        self.marks = []
                    }
                }
                scheduleSlideBack(after: Self.slideBackWithReplyMs)
            } else {
                scheduleSlideBack(after: Self.slideBackMs)
            }
        }

        if isFirstAttempt {
            sessionLog.append(credited)
            sessionOrder.append(item.id)
            applySr(item, success: credited)
            totalAttempted += 1
            if credited { totalCorrect += 1 }
            if item.drillKind != .opening {
                goalAttempted += 1
                if credited { goalCorrect += 1 }
            }
        }
        // Only the first attempt moves SR; tries after a miss never write again.
        if isFirstAttempt, let recorder {
            let success = credited
            Task { @MainActor in
                _ = await recorder.record(item, success: success, isFirstAttempt: true)
                await recorder.progress(attempted: self.totalAttempted, correct: self.totalCorrect,
                                        goalAttempted: self.goalAttempted, goalCorrect: self.goalCorrect)
            }
        }
    }

    /// Moves the ladder on screen at once with the rule the recorder writes by.
    private func applySr(_ item: BlunderRow, success: Bool) {
        var sr = SrState(of: item)
        let before = sr.cycleNumber
        let due = sr.nextDrillAt
        let result = SpacedRepetition.applyDrillResult(&sr, success: success, isFirstAttempt: true)
        if result.outcome.practice {
            sr.nextDrillAt = due
            practiceNote = DrillRecordNote(practiceDueAt: due)
        }
        srStates[item.id] = sr
        // Mastery is per position: an opening isn't mastered, its moves are.
        guard item.drillKind != .opening, sr.cycleNumber > before else { return }
        boxesUp += 1
        if sr.cycleNumber >= SpacedRepetition.ladderLength { newlyMastered += 1 }
    }

    private func scheduleSlideBack(after ms: UInt64) {
        guard autoSlideBack else { return }
        let token = sequenceToken
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: ms * 1_000_000)
            guard self.sequenceToken == token, self.phase == .incorrect else { return }
            self.retry()
        }
    }

    // MARK: Lines after a solve

    /// "Best line": what was played, then the stored solution when it's the
    /// same line, else the engine's continuation. "Your game": the game move
    /// and its stored refutation (the engine's when none is stored).
    private func buildLines(item: BlunderRow, played: [String], finalFen: String) {
        let pv = item.solutionLine?.pv ?? []
        let followsPv = played.count <= pv.count && zip(played, pv).allSatisfy { DrillLine.sameUci($0, $1) }
        var best: [String]? = followsPv && pv.count > played.count ? Array(pv.prefix(Self.maxLinePlies)) : nil
        if best == nil, !useEngine { best = played }
        if let best { bestLine = Self.lineText(best, from: item.fen) }

        let refutation = item.solutionLine?.playedPv ?? []
        var game: [String]? = refutation.isEmpty ? nil : [item.playedMove] + refutation
        if game == nil, !useEngine { game = [item.playedMove] }
        if let game { gameLine = Self.lineText(Array(game.prefix(Self.maxLinePlies)), from: item.fen) }

        guard bestLine == nil || gameLine == nil else { return }
        linesPending = true
        let token = sequenceToken
        let needBest = bestLine == nil, needGame = gameLine == nil
        Task { @MainActor in
            if needBest {
                let ev = try? await StockfishEngine.shared.evaluate(fen: finalFen, depth: 14, timeout: 6)
                guard self.sequenceToken == token else { return }
                self.bestLine = Self.lineText(Array((played + (ev?.pv ?? [])).prefix(Self.maxLinePlies)), from: item.fen)
            }
            if needGame, let m = UCIMove(DrillLine.normalize(item.playedMove)), let after = ChessLogic.apply(m, to: item.fen) {
                let ev = try? await StockfishEngine.shared.evaluate(fen: after.fen, depth: 14, timeout: 6)
                guard self.sequenceToken == token else { return }
                self.gameLine = Self.lineText(Array(([item.playedMove] + (ev?.pv ?? [])).prefix(Self.maxLinePlies)), from: item.fen)
            }
            guard self.sequenceToken == token else { return }
            self.linesPending = false
        }
    }

    static func lineText(_ ucis: [String], from fen: String) -> String? {
        let line = ChessLogic.playLine(ucis, from: fen)
        return line.isEmpty ? nil : ChessLogic.numbered(line.map(\.san), from: fen)
    }
}

#if DEBUG
extension DrillSession {
    /// UI tests only: "<expected uci>|<a legal move that isn't an answer>".
    var debugAnswer: String {
        guard let item = current else { return "" }
        let expected = phase == .revealed ? (answer?.uci ?? "") : (plies[safe: ply] ?? "")
        guard !expected.isEmpty else { return "" }
        let answers = Set([expected] + (ply == 0 ? (item.correctMoves ?? []).map(\.move) : []))
        return DrillLine.normalize(expected) + "|" + (Self.wrongMove(in: fen, answers: answers) ?? "")
    }

    /// A legal move that isn't one of `answers` (and not a promotion).
    static func wrongMove(in fen: String, answers: Set<String>) -> String? {
        guard let pos = Position(fen: fen) else { return nil }
        let board = Board(position: pos)
        for piece in pos.pieces where piece.color == pos.sideToMove {
            for to in board.legalMoves(forPieceAt: piece.square) {
                let uci = piece.square.notation + to.notation
                if !answers.contains(where: { DrillLine.sameUci($0, uci) }) && !(piece.kind == .pawn && (to.rank.value == 8 || to.rank.value == 1)) {
                    return uci
                }
            }
        }
        return nil
    }
}
#endif

extension Array {
    subscript(safe i: Int) -> Element? { indices.contains(i) ? self[i] : nil }
}
