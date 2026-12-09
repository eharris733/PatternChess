import Foundation
import Observation

/// The search the play-out needs. `StockfishEngine` is the app's engine; tests
/// may pass a scripted one.
protocol PlayoutEngine: Sendable {
    func evaluate(fen: String, depth: Int, movetimeMs: Int?, timeout: TimeInterval) async throws -> EngineEval
}

extension StockfishEngine: PlayoutEngine {}

/// Time budgets per search. Every search is `go depth maxDepth movetime M`:
/// the depth cap is only a backstop that lets trivial endings return early.
/// Short on purpose (2026-12-08): long thinks were the trainer's biggest
/// source of rage taps, and there is no second look any more (a negative
/// score fails; the hinted move never does).
struct EndgameBudgets: Sendable, Equatable {
    /// Reference eval of the user-to-move position (hint + "before" score); runs while the user thinks.
    var refMs: Int
    /// Score of the position after the user's move; blocks the board.
    var judgeMs: Int
    /// Fallback reply search, used only when the judge search returned no best move.
    var replyMs: Int
    var maxDepth = 50
    var replyDepth = 24

    /// The web's budgets (endgamePlayoutStore.ts): ref 2.5 s, judge 1.5 s, reply 0.8 s.
    static let web = EndgameBudgets(refMs: 2500, judgeMs: 1500, replyMs: 800)
    /// Scaled for a phone: ref 1.5 s, judge 1 s, reply 0.6 s (the judge's best move usually is the reply).
    static let phone = EndgameBudgets(refMs: 1500, judgeMs: 1000, replyMs: 600)
}

/// One endgame play-out against full-strength Stockfish. Ports
/// src/state/endgamePlayoutStore.ts: the board is live as soon as a position is
/// set (the reference eval runs in the background, `refPending`), each user
/// move is judged by `Adjudication` (a negative score fails, the engine
/// resigning passes), and the engine replies. A move made while the engine
/// judges or replies is queued as a premove and played when it's your turn. Terminal states are checked from
/// the rules before any engine call. Engine work is abandoned with a token
/// bump (take-back, retry, resign, cancel), like the web's `activeToken`.
@MainActor
@Observable
final class EndgamePlayoutSession {
    /// - `solving`: user to move (the reference eval may still be in flight).
    /// - `judging`: the user's move is on the board and being scored.
    /// - `thinking`: the move passed; the engine is choosing its reply.
    enum Phase: Equatable { case idle, solving, judging, thinking, passed, failed }

    enum Ending: Equatable { case terminal, adjudicated, slip, resigned }

    struct Slip: Equatable {
        var fenBefore: String
        var moveNumber: Int
        var playedUci: String
        var playedSan: String
        var bestUci: String
        var bestSan: String?
        /// Winning chances lost (percent, user perspective); nil on terminal fails.
        var chancesLost: Double?
        /// Engine PV from the position after the slip: why the move fails.
        var refutationPv: [String]
        var heldStreakAtSlip: Int
        var userMovesPlayedAtSlip: Int
        /// Reference eval of `fenBefore`, so retrying from the slip needs no new search.
        var refEvalAtSlip: EngineEval?
        /// Eval after the slip, side to move (the opponent); nil on terminal fails.
        var evalAfterSlip: Int?
        var historyLenAtSlip: Int
    }

    struct Result: Equatable {
        var success: Bool
        var slip: Slip?
        var ending: Ending
        var terminal: Adjudication.Terminal?
    }

    /// Opt-in "Add to training queue" for the current slip.
    enum SlipLogStatus: Equatable { case idle, unavailable, saving, saved, error }

    /// Snapshot of a user-to-move position, pushed before each user move.
    struct HistoryEntry: Equatable {
        var fen: String
        var lastMove: UCIMove?
        /// Cached reference eval; patched in once a pending one lands.
        var refEval: EngineEval?
        var heldStreak: Int
        var userMovesPlayed: Int
        /// Repetition-tracker truncation point.
        var positionKeysLen: Int
    }

    // Setup
    let startFen: String
    let userColor: BoardSide
    let target: Adjudication.Target
    let rules: Adjudication.Rules
    let allowTakeBack: Bool
    let sourceGameId: String?
    let budgets: EndgameBudgets
    /// Called once per finished play-out (pass, fail or resign).
    var onFinish: ((Result) -> Void)?

    // State
    private(set) var phase: Phase = .idle
    private(set) var fen: String
    private(set) var lastMove: UCIMove?
    private(set) var heldStreak = 0
    private(set) var userMovesPlayed = 0
    /// Search of the current user-to-move position (score from the user's side).
    private(set) var refEval: EngineEval?
    private(set) var refPending = false
    /// A move queued while the engine judges or replies (premove).
    private(set) var premove: UCIMove?
    private(set) var slip: Slip?
    private(set) var terminal: Adjudication.Terminal?
    private(set) var ending: Ending?
    private(set) var engineError: String?
    private(set) var slipLog: SlipLogStatus = .idle
    private(set) var history: [HistoryEntry] = []
    /// 0 = none, 1 = the piece to move, 2 = the whole move. Resets every user move.
    private(set) var hintLevel = 0

    private let engine: any PlayoutEngine
    private var positionKeys: [String] = []
    private var token = 0
    private var refSerial = 0
    private var pendingRef: (token: Int, serial: Int, fen: String, task: Task<EngineEval?, Never>)?
    private var slipPayload: SlipPayload?

    private struct SlipPayload {
        var slip: Slip
        var refEval: EngineEval
        var postEval: EngineEval?
    }

    init(
        startFen: String,
        userColor: BoardSide,
        target: Adjudication.Target,
        rules: Adjudication.Rules = Adjudication.finishRules,
        allowTakeBack: Bool = true,
        sourceGameId: String? = nil,
        budgets: EndgameBudgets = .phone,
        engine: any PlayoutEngine = StockfishEngine.shared
    ) {
        self.startFen = startFen
        self.userColor = userColor
        self.target = target
        self.rules = rules
        self.allowTakeBack = allowTakeBack
        self.sourceGameId = sourceGameId
        self.budgets = budgets
        self.engine = engine
        self.fen = startFen
    }

    /// The /endgames play-out of a scenario row: FINISH_RULES, take-back allowed.
    convenience init(scenario: EndgameScenarioRow, budgets: EndgameBudgets = .phone,
                     engine: any PlayoutEngine = StockfishEngine.shared) {
        self.init(
            startFen: scenario.startFen,
            userColor: scenario.userColor == "black" ? .black : .white,
            target: scenario.deservedResult == "draw" ? .draw : .win,
            rules: Adjudication.finishRules,
            allowTakeBack: true,
            sourceGameId: scenario.gameId,
            budgets: budgets,
            engine: engine
        )
    }

    // MARK: - Derived

    var isPlaying: Bool { phase == .solving || phase == .judging || phase == .thinking }
    /// First position, reference eval still running.
    var settingUp: Bool { phase == .solving && refPending && lastMove == nil && history.isEmpty }
    var canTakeBack: Bool { allowTakeBack && phase == .solving && !history.isEmpty }
    var canHint: Bool { phase == .solving && hintLevel < 2 && refEval?.bestMove != nil }
    var hintMove: UCIMove? { hintLevel > 0 && phase == .solving ? refEval?.bestMove.flatMap(UCIMove.init) : nil }

    // MARK: - Commands

    func start() {
        token += 1
        positionKeys = [Adjudication.positionKey(startFen)]
        heldStreak = 0
        userMovesPlayed = 0
        history = []
        ending = nil
        beginFrom(startFen, lastMove: nil, restoredRef: nil)
    }

    /// Abandon any engine work (leaving the screen).
    func cancel() {
        token += 1
        pendingRef = nil
        slipPayload = nil
        phase = .idle
    }

    /// The user's move from the board.
    func play(_ move: UCIMove) {
        Task { await processMove(move) }
    }

    /// Whether the board takes input: a move on your turn, a premove while the engine works.
    var acceptsInput: Bool { phase == .solving || phase == .judging || phase == .thinking }

    /// Queue a move while the engine judges or replies (replaces any earlier one).
    func queuePremove(_ move: UCIMove?) {
        guard phase == .judging || phase == .thinking || move == nil else { return }
        premove = move
        if move != nil { Haptics.select() }
    }

    func hint() {
        guard canHint else { return }
        hintLevel += 1
    }

    /// Give up the play-out: a fail with no slip.
    func resign() {
        guard isPlaying else { return }
        token += 1
        pendingRef = nil
        premove = nil
        finish(Result(success: false, slip: nil, ending: .resigned, terminal: nil))
    }

    /// The reference eval of the current position, waiting for it when it is still running.
    func currentRefEval() async -> EngineEval? {
        if let refEval { return refEval }
        if let p = pendingRef, p.token == token, p.fen == fen { return await p.task.value }
        return nil
    }

    func processMove(_ move: UCIMove) async {
        guard phase == .solving else { return }
        let myToken = token
        let preFen = fen
        let preLastMove = lastMove
        let streak = heldStreak
        let played = userMovesPlayed
        guard let applied = ChessLogic.apply(move, to: preFen) else { return } // illegal: snap back
        let uci = move.uci
        let afterFen = applied.fen
        let historyLen = history.count
        let entry = HistoryEntry(
            fen: preFen, lastMove: preLastMove, refEval: refEval,
            heldStreak: streak, userMovesPlayed: played, positionKeysLen: positionKeys.count
        )
        history.append(entry)
        positionKeys.append(Adjudication.positionKey(afterFen))
        fen = afterFen
        lastMove = move
        phase = .judging
        hintLevel = 0

        do {
            // The reference eval normally landed while the user thought; if
            // they moved first, wait for the rest of it.
            var ref = refEval
            if ref == nil, let p = pendingRef, p.token == myToken, p.fen == preFen {
                ref = await p.task.value
                guard token == myToken else { return }
            }
            // Patch the snapshot so take-back restores a cached eval, not a wait.
            history[historyLen].refEval = ref

            // Terminal before any engine call: a score of 0 is ambiguous there.
            if let term = Adjudication.terminalState(fen: afterFen, userColor: userColor, repetitions: repetitions(afterFen)) {
                let success = Adjudication.judgeTerminal(term, target: target)
                if !success, let ref {
                    // e.g. stalemating from a winning position: a real, loggable slip.
                    let s = Slip(
                        fenBefore: preFen, moveNumber: ChessLogic.moveNumber(preFen), playedUci: uci,
                        playedSan: applied.san, bestUci: ref.bestMove ?? "",
                        bestSan: ref.bestMove.map { ChessLogic.san($0, in: preFen) },
                        chancesLost: nil, refutationPv: [], heldStreakAtSlip: streak,
                        userMovesPlayedAtSlip: played, refEvalAtSlip: ref, evalAfterSlip: nil,
                        historyLenAtSlip: historyLen
                    )
                    stashSlipLog(s, refEval: ref, postEval: nil)
                    finish(Result(success: false, slip: s, ending: .terminal, terminal: term))
                } else {
                    finish(Result(success: success, slip: nil, ending: .terminal, terminal: term))
                }
                return
            }

            let post = try await search(afterFen, ms: budgets.judgeMs)
            guard token == myToken else { return }

            // `ref` has the user to move; `afterFen` has the opponent to move.
            let before = ref.map { WinningChances.winPercent(Double($0.scoreCp)) }
            let after = WinningChances.winPercent(Double(-post.scoreCp))
            let recommended = ref?.bestMove != nil && ref?.bestMove == uci
            let judged = Adjudication.judgeUserMove(
                target: target, userWinPctBefore: before, userWinPctAfter: after,
                recommended: recommended, heldStreak: streak, rules: rules
            )
            let slipRef = ref

            switch judged.verdict {
            case .fail:
                let s = Slip(
                    fenBefore: preFen, moveNumber: ChessLogic.moveNumber(preFen), playedUci: uci,
                    playedSan: applied.san, bestUci: slipRef?.bestMove ?? "",
                    bestSan: slipRef?.bestMove.map { ChessLogic.san($0, in: preFen) },
                    chancesLost: max(0, (before ?? after) - after), refutationPv: post.pv, heldStreakAtSlip: streak,
                    userMovesPlayedAtSlip: played, refEvalAtSlip: slipRef, evalAfterSlip: post.scoreCp,
                    historyLenAtSlip: historyLen
                )
                stashSlipLog(s, refEval: slipRef, postEval: post)
                finish(Result(success: false, slip: s, ending: .slip, terminal: nil))
                return
            case .adjudicatedSuccess:
                heldStreak = judged.heldStreak
                userMovesPlayed = played + 1
                finish(Result(success: true, slip: nil, ending: .adjudicated, terminal: nil))
                return
            case .ok:
                if Adjudication.engineResigns(scoreCp: post.scoreCp, depth: post.depth) {
                    heldStreak = judged.heldStreak
                    userMovesPlayed = played + 1
                    finish(Result(success: true, slip: nil, ending: .adjudicated, terminal: nil))
                    return
                }
            }
            if rules == .finish, target == .draw,
               Adjudication.engineAcceptsDraw(fen: afterFen, scoreCp: post.scoreCp, depth: post.depth) {
                heldStreak = judged.heldStreak
                userMovesPlayed = played + 1
                finish(Result(success: true, slip: nil, ending: .adjudicated, terminal: nil))
                return
            }

            heldStreak = judged.heldStreak
            userMovesPlayed = played + 1
            phase = .thinking

            // The engine's reply: the judge search already searched this
            // position, so its best move is the reply (the web runs a separate
            // 1 s search; on a phone that time is better spent judging).
            var replyUci = post.bestMove
            if replyUci == nil {
                let reply = try await search(afterFen, ms: budgets.replyMs, depth: budgets.replyDepth)
                guard token == myToken else { return }
                replyUci = reply.bestMove
            }
            guard let replyUci else {
                // Defensive: the engine sees no move; re-check the rules.
                if let t = Adjudication.terminalState(fen: afterFen, userColor: userColor, repetitions: repetitions(afterFen)) {
                    finish(Result(success: Adjudication.judgeTerminal(t, target: target), slip: nil, ending: .terminal, terminal: t))
                }
                return
            }
            guard let replyMove = UCIMove(replyUci), let reply = ChessLogic.apply(replyMove, to: afterFen) else {
                engineError = "Engine played an illegal move (\(replyUci))"
                throw PlayoutError.illegalReply
            }
            positionKeys.append(Adjudication.positionKey(reply.fen))

            if let t = Adjudication.terminalState(fen: reply.fen, userColor: userColor, repetitions: repetitions(reply.fen)) {
                fen = reply.fen
                lastMove = replyMove
                finish(Result(success: Adjudication.judgeTerminal(t, target: target), slip: nil, ending: .terminal, terminal: t))
                return
            }

            // Show the reply now; the next reference eval runs while the user thinks.
            fen = reply.fen
            lastMove = replyMove
            refEval = nil
            refPending = true
            phase = .solving
            kickRefEval(reply.fen, token: myToken)
            playPremove(token: myToken)
        } catch {
            guard token == myToken else { return }
            // Put the user's move back and let them play on.
            if positionKeys.count > entry.positionKeysLen { positionKeys.removeLast(positionKeys.count - entry.positionKeysLen) }
            if history.count > historyLen { history.removeLast(history.count - historyLen) }
            fen = preFen
            lastMove = preLastMove
            heldStreak = streak
            userMovesPlayed = played
            premove = nil
            if engineError == nil { engineError = Self.message(error) }
            phase = .solving
            if refEval == nil && pendingRef == nil { refPending = true; kickRefEval(preFen, token: myToken) }
        }
    }

    enum RetryFrom { case start, slip }

    /// Retry from the mistake (keeps the progress before it and its cached
    /// eval, so there's no wait) or restart the play-out.
    func retry(from: RetryFrom) {
        token += 1
        hintLevel = 0
        ending = nil
        if from == .slip, let s = slip {
            let slipEntry = s.historyLenAtSlip < history.count ? history[s.historyLenAtSlip] : nil
            if let len = slipEntry?.positionKeysLen, len < positionKeys.count {
                positionKeys.removeLast(positionKeys.count - len)
            }
            heldStreak = s.heldStreakAtSlip
            userMovesPlayed = s.userMovesPlayedAtSlip
            history = Array(history.prefix(s.historyLenAtSlip))
            beginFrom(s.fenBefore, lastMove: slipEntry?.lastMove, restoredRef: s.refEvalAtSlip)
            return
        }
        let startRef: EngineEval?
        if history.first?.fen == startFen {
            startRef = history.first?.refEval
        } else if slip?.fenBefore == startFen {
            startRef = slip?.refEvalAtSlip
        } else {
            startRef = nil
        }
        positionKeys = [Adjudication.positionKey(startFen)]
        heldStreak = 0
        userMovesPlayed = 0
        history = []
        beginFrom(startFen, lastMove: nil, restoredRef: startRef)
    }

    /// Rewind the last user move and the engine's reply (solving phase only).
    func takeBack() {
        guard canTakeBack, let entry = history.last else { return }
        token += 1
        premove = nil
        pendingRef = nil
        if entry.positionKeysLen < positionKeys.count {
            positionKeys.removeLast(positionKeys.count - entry.positionKeysLen)
        }
        history.removeLast()
        fen = entry.fen
        lastMove = entry.lastMove
        refEval = entry.refEval
        refPending = entry.refEval == nil
        heldStreak = entry.heldStreak
        userMovesPlayed = entry.userMovesPlayed
        engineError = nil
        hintLevel = 0
        if entry.refEval == nil { kickRefEval(entry.fen, token: token) }
    }

    /// Insert the current slip into the training queue as an endgame-kind item
    /// (`blunders.insert`, deduped server-side on `(user_id, fen, kind)`).
    func logSlip() async {
        guard let payload = slipPayload, slipLog != .saving, slipLog != .saved else { return }
        slipLog = .saving
        do {
            try await API.insertBlunders([slipInsert(payload)])
            if slipPayload?.slip == payload.slip { slipLog = .saved }
        } catch {
            if slipPayload?.slip == payload.slip { slipLog = .error }
        }
    }

    // MARK: - Internals

    private enum PlayoutError: Error { case illegalReply }

    /// Play a queued premove once it's your turn again; one the reply made
    /// illegal is dropped silently.
    private func playPremove(token myToken: Int) {
        guard let move = premove else { return }
        premove = nil
        guard let played = ChessLogic.apply(move, to: fen)?.move else { return }
        let fenNow = fen
        Task { [weak self] in
            try? await Task.sleep(nanoseconds: 150_000_000)
            guard let self, self.token == myToken, self.phase == .solving, self.fen == fenNow else { return }
            await self.processMove(played)
        }
    }

    private func finish(_ result: Result) {
        phase = result.success ? .passed : .failed
        if result.success { Haptics.success(); Sounds.play(.correct) } else { Haptics.error(); Sounds.play(.incorrect) }
        slip = result.slip
        terminal = result.terminal
        ending = result.ending
        refPending = false
        onFinish?(result)
    }

    /// Put `fen` on the board and enter `solving` at once; the reference eval
    /// runs in the background unless a cached one is supplied.
    private func beginFrom(_ fen: String, lastMove: UCIMove?, restoredRef: EngineEval?) {
        slipPayload = nil
        pendingRef = nil
        self.fen = fen
        self.lastMove = lastMove
        slip = nil
        terminal = nil
        engineError = nil
        slipLog = .idle
        refEval = restoredRef
        refPending = restoredRef == nil
        premove = nil
        hintLevel = 0
        phase = .solving
        if restoredRef == nil { kickRefEval(fen, token: token) }
    }

    private func kickRefEval(_ fen: String, token myToken: Int) {
        refSerial += 1
        let serial = refSerial
        let task = Task<EngineEval?, Never> { [weak self] in
            guard let self else { return nil }
            do {
                let ev = try await self.search(fen, ms: self.budgets.refMs)
                if self.token == myToken, self.pendingRef?.serial == serial {
                    self.pendingRef = nil
                    self.refEval = ev
                    self.refPending = false
                }
                return ev
            } catch {
                if self.token == myToken, self.pendingRef?.serial == serial {
                    self.pendingRef = nil
                    self.refPending = false
                    self.engineError = Self.message(error)
                }
                return nil
            }
        }
        pendingRef = (myToken, serial, fen, task)
    }

    private func search(_ fen: String, ms: Int, depth: Int? = nil) async throws -> EngineEval {
        try await engine.evaluate(
            fen: fen, depth: depth ?? budgets.maxDepth, movetimeMs: ms,
            timeout: TimeInterval(ms) / 1000 + 20
        )
    }

    private func repetitions(_ fen: String) -> Int {
        let key = Adjudication.positionKey(fen)
        return positionKeys.reduce(0) { $0 + ($1 == key ? 1 : 0) }
    }

    private func stashSlipLog(_ slip: Slip, refEval: EngineEval?, postEval: EngineEval?) {
        guard !slip.bestUci.isEmpty, let refEval else {
            slipPayload = nil
            slipLog = .unavailable
            return
        }
        slipPayload = SlipPayload(slip: slip, refEval: refEval, postEval: postEval)
        slipLog = .idle
    }

    private func slipInsert(_ p: SlipPayload) -> BlunderInsert {
        let swing: Int = p.slip.chancesLost.map { WinningChances.jsRound($0) }
            ?? WinningChances.roundedChancesLost(
                evalBefore: Double(p.refEval.scoreCp), evalAfter: Double(p.postEval?.scoreCp ?? 0)
            )
        return BlunderInsert(
            id: nil,
            gameId: sourceGameId,
            fen: p.slip.fenBefore,
            moveNumber: ChessLogic.moveNumber(p.slip.fenBefore),
            playedMove: p.slip.playedUci,
            correctMoves: [CorrectMove(move: p.refEval.bestMove ?? p.slip.bestUci, eval: Double(p.refEval.scoreCp))],
            evalBefore: p.refEval.scoreCp,
            evalAfter: p.postEval?.scoreCp ?? 0,
            evalSwing: swing,
            sideToMove: userColor.rawValue,
            phase: "endgame",
            kind: "endgame",
            solutionLine: SolutionLine(pv: p.refEval.pv, playedPv: p.postEval?.pv ?? [], v: 1),
            motifs: [],
            drillData: DrillData(deservedResult: target.rawValue, sourceGameId: sourceGameId, v: 1),
            analysisDepth: p.refEval.depth,
            deepenedAt: nil,
            nextDrillAt: nil
        )
    }

    private static func message(_ error: Error) -> String {
        (error as? APIError)?.message ?? String(describing: error)
    }
}

// MARK: - Saving results

extension API {
    /// `updateEndgameScenarioSr`: a play-out result on the SR ladder (the server re-checks it with `guardSrPatch`).
    static func updateEndgameScenarioSr(id: String, patch: EndgameScenarioSrPatch) async throws {
        try await RPCClient.shared.send("endgameScenarios.updateSr", ["id": .string(id), "patch": .of(patch)])
    }
}

/// Which scenarios were already played on this visit: only a scenario's first
/// finished play-out per visit moves the SR ladder; retries are practice.
@MainActor
@Observable
final class EndgameVisit {
    private(set) var played: Set<String> = []

    /// True the first time it's asked for `id`.
    func claimFirstAttempt(_ id: String) -> Bool { played.insert(id).inserted }
}

/// `applyScenarioResult` + the write + the streak (EndgamesRoute's onFinish).
enum EndgameResultRecorder {
    /// The row's SR state (`EndgameScenario`'s fields that the ladder touches).
    static func srState(of row: EndgameScenarioRow) -> ScenarioSrState {
        ScenarioSrState(
            sr: SrState(
                cycleNumber: row.cycle,
                timesCorrect: row.timesCorrect ?? 0,
                timesAttempted: row.timesAttempted ?? 0,
                lastDrillFailed: row.lastDrillFailed ?? false,
                lastDrilledAt: row.lastDrilledDate,
                nextDrillAt: row.nextDrillDate
            ),
            status: ScenarioStatus(parsing: row.status),
            attempts: row.attempts ?? 0,
            lastPlayedAt: row.lastPlayedDate
        )
    }

    /// `row` with a patch applied, so lists update before the refetch.
    static func applying(_ patch: EndgameScenarioSrPatch, to row: EndgameScenarioRow) -> EndgameScenarioRow {
        var r = row
        r.status = patch.status.rawValue
        r.attempts = patch.attempts
        r.lastPlayedAt = patch.lastPlayedAt
        r.cycleNumber = patch.cycleNumber
        r.timesCorrect = patch.timesCorrect
        r.timesAttempted = patch.timesAttempted
        r.lastDrillFailed = patch.lastDrillFailed
        r.lastDrilledAt = patch.lastDrilledAt
        r.nextDrillAt = patch.nextDrillAt
        return r
    }

    /// Moves the ladder, writes `endgameScenarios.updateSr`, keeps the streak
    /// alive (a finished play-out is training) and refreshes today's counts.
    /// Returns the updated row and whether it was practice (not due yet).
    @MainActor
    static func record(
        row: EndgameScenarioRow, success: Bool, isFirstAttempt: Bool, app: AppModel?, now: Date = Date()
    ) async -> (row: EndgameScenarioRow, outcome: SrOutcome) {
        var state = srState(of: row)
        let (outcome, patch) = SpacedRepetition.applyScenarioResult(
            &state, success: success, isFirstAttempt: isFirstAttempt, now: now
        )
        let updated = applying(patch, to: row)
        do {
            try await API.updateEndgameScenarioSr(id: row.id, patch: patch)
        } catch {
            #if DEBUG
            print("[endgames] failed to save result", error)
            #endif
        }
        if let app {
            await app.recordStreakActivity()
            await app.refreshCounts()
        }
        return (updated, outcome)
    }
}
