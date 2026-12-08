import ChessKit
import ChessKitEngine
import Foundation

/// One search result, scored from the side to move (like the web's
/// `PositionEval`): mate scores use the same centipawn encoding
/// (`WinningChances.cpFromMate`).
struct EngineEval: Equatable, Sendable {
    var scoreCp: Int
    var bestMove: String?
    var pv: [String]
    var depth: Int
}

/// Stockfish 17 on device (chesskit-engine), one search at a time — the
/// native counterpart of `getAnalysisStockfish()` in src/hooks/useStockfish.ts.
/// Searches are queued on this actor; `evaluate` returns after `bestmove`.
actor StockfishEngine {
    static let shared = StockfishEngine()

    private var engine: Engine?
    private var listener: Task<Void, Never>?
    private var pending: CheckedContinuation<EngineEval, Error>?
    private var infos: [Int: (score: Int, pv: [String])] = [:]
    private var busy = false
    private var searchId = 0
    private var waiters: [CheckedContinuation<Void, Never>] = []
    /// The running search: its position and target depth (for the lost-line fallback).
    private var currentFen = ""
    private var currentSearchMoves: [String]?
    private var targetDepth = 0
    private var fallbackArmed = false
    /// The running search is a `go searchmoves …` with no limits (stopped by us).
    private var unbounded = false

    /// chesskit's EngineMessenger splits each pipe read on newlines, so a line
    /// that straddles two reads reaches us as two unparseable fragments and is
    /// dropped — now and then that's the `bestmove`. Once the target depth has
    /// reported (or a capped search's time is up), wait this long for
    /// `bestmove`, then finish from the deepest info line.
    static let lostBestmoveGraceNs: UInt64 = 250_000_000

    enum EngineError: Error { case notStarted, timedOut }

    /// The one start-up in flight: concurrent callers wait for it instead of
    /// searching on an engine whose listener isn't attached yet (that search
    /// was lost and timed out).
    private var starting: Task<Void, Error>?

    /// Starts the engine once (loads the NNUE networks bundled by scripts/ios/fetch-nnue.sh).
    func start() async throws {
        if let starting { return try await starting.value }
        let task = Task { try await self.startOnce() }
        starting = task
        do {
            try await task.value
        } catch {
            starting = nil
            throw error
        }
    }

    private func startOnce() async throws {
        if engine != nil { return }
        let e = Engine(type: .stockfish)
        engine = e
        // Two threads keep the phone cool; analysis runs in the background.
        await e.start(coreCount: 3, multipv: 1)
        let deadline = Date().addingTimeInterval(15)
        while !(await e.isRunning) {
            if Date() > deadline {
                engine = nil
                throw EngineError.notStarted
            }
            try await Task.sleep(nanoseconds: 50_000_000)
        }
        await e.send(command: .setoption(id: "Hash", value: "32"))
        if let stream = await e.responseStream {
            listener = Task { [weak self] in
                for await response in stream {
                    await self?.handle(response)
                }
            }
        }
    }

    func shutdown() async {
        starting = nil
        listener?.cancel()
        listener = nil
        await engine?.stop()
        engine = nil
    }

    private func handle(_ response: EngineResponse) {
        switch response {
        case .info(let info):
            // A line can also arrive late (the previous search's) or cut in two:
            // without a first move that fits this search, its score isn't ours.
            guard let depth = info.depth, let score = info.score, let first = info.pv?.first, fitsSearch(first) else { return }
            // Prefer exact scores over bounds (parseEvalCp does the same).
            if score.lowerbound == true || score.upperbound == true, infos[depth] != nil { return }
            let cp: Int
            if let mate = score.mate { cp = WinningChances.cpFromMate(mate) } else { cp = Int(score.cp ?? 0) }
            infos[depth] = (cp, info.pv ?? [])
            if depth >= targetDepth { armFallback(after: Self.lostBestmoveGraceNs) }
        case .bestmove(let move, _):
            // A late bestmove from an earlier search (its own was resolved by the
            // fallback) can't resolve this one: it must be legal here.
            if move != "(none)", !fitsSearch(move) {
                trace("stale bestmove \(move) ignored")
                return
            }
            trace("bestmove \(move) pending=\(pending != nil) search=\(searchId)")
            // The messenger hands lines over on separate tasks, so the last info
            // can land just after bestmove: give it a beat. Never wait here: the
            // listener is serial, so that info would be read after the next
            // search began and score the wrong position.
            let id = searchId
            Task { [weak self] in
                try? await Task.sleep(nanoseconds: 15_000_000)
                await self?.finish(id, bestMove: move)
            }
        default:
            break
        }
    }

    /// Whether `move` can be a first move of the running search.
    private func fitsSearch(_ move: String) -> Bool {
        if let allowed = currentSearchMoves, !allowed.contains(move) { return false }
        guard let m = UCIMove(move) else { return false }
        return ChessLogic.apply(m, to: currentFen) != nil
    }

    private func finish(_ id: Int, bestMove move: String) {
        guard id == searchId, let p = pending else { return }
        let best = infos.max { $0.key < $1.key }
        pending = nil
        infos = [:]
        p.resume(returning: EngineEval(
            scoreCp: best?.value.score ?? 0,
            bestMove: move == "(none)" ? nil : move,
            pv: best?.value.pv ?? [],
            depth: best?.key ?? 0
        ))
    }

    #if DEBUG
    private(set) var trail: [String] = []
    #endif
    private func trace(_ s: String) {
        #if DEBUG
        trail.append(s)
        if trail.count > 80 { trail.removeFirst(trail.count - 80) }
        #endif
    }

    private func acquire() async {
        if !busy { busy = true; return }
        await withCheckedContinuation { waiters.append($0) }
    }

    private func release() {
        if waiters.isEmpty { busy = false } else { waiters.removeFirst().resume() }
    }

    /// `go depth N` from `fen` (evaluatePositionFull).
    /// With `movetimeMs`, the search stops at whichever comes first: the depth or the time
    /// (`go depth N movetime M`, the web's evaluateSmart without a decided-score stop).
    /// With `searchMoves`, only those moves are searched (`go searchmoves …`: the
    /// review's second-best search passes every legal move but the best). That
    /// search is bounded by time only (see `goCommand`).
    func evaluate(fen: String, depth: Int = 12, movetimeMs: Int? = nil, timeout: TimeInterval = 45) async throws -> EngineEval {
        try await evaluate(fen: fen, depth: depth, movetimeMs: movetimeMs, searchMoves: nil, timeout: timeout)
    }

    func evaluate(fen: String, depth: Int, movetimeMs: Int?, searchMoves: [String]?, timeout: TimeInterval) async throws -> EngineEval {
        try await start()
        await acquire()
        defer { release() }
        // Game over: score it from the rules (the web parses `score mate 0`;
        // Stockfish's depth-0 line isn't reliably delivered here).
        if let terminal = Self.terminalScore(fen) {
            return EngineEval(scoreCp: terminal, bestMove: nil, pv: [], depth: 0)
        }
        guard let engine else { throw EngineError.notStarted }
        searchId += 1
        let id = searchId
        infos = [:]
        currentFen = fen
        let restricted = !(searchMoves ?? []).isEmpty
        currentSearchMoves = restricted ? searchMoves : nil
        // A restricted search runs unbounded until we stop it: it never ends by depth.
        unbounded = restricted
        targetDepth = restricted ? Int.max : depth
        fallbackArmed = false
        let capMs = movetimeMs ?? (restricted ? Self.searchMovesDefaultMs : nil)
        trace("go #\(id) depth=\(depth) mt=\(capMs.map(String.init) ?? "-") sm=\(searchMoves?.count ?? 0)")
        let result: EngineEval = try await withCheckedThrowingContinuation { cont in
            pending = cont
            Task {
                await engine.send(command: .position(.fen(fen)))
                await engine.send(command: Self.goCommand(depth: depth, movetimeMs: movetimeMs, searchMoves: searchMoves))
            }
            Task { [weak self] in
                try? await Task.sleep(nanoseconds: UInt64(timeout * 1_000_000_000))
                await self?.timeOut(id)
            }
            if restricted, let capMs {
                Task { [weak self] in
                    try? await Task.sleep(nanoseconds: UInt64(capMs) * 1_000_000)
                    await self?.stopSearch(id)
                }
            }
            if let capMs {
                // A capped search ends by time: its bestmove is due right after.
                Task { [weak self] in
                    try? await Task.sleep(nanoseconds: UInt64(capMs) * 1_000_000 + Self.lostBestmoveGraceNs)
                    await self?.finishFromInfos(id)
                }
            }
        }
        return result
    }

    /// The `go` line. Stockfish reads every token after `searchmoves` as a move
    /// ("needs to be the last command on the line"), and chesskit writes
    /// `searchmoves` first — so a restricted search goes out with no limits
    /// (`go searchmoves …`, unbounded) and `evaluate` stops it on time itself.
    static func goCommand(depth: Int, movetimeMs: Int?, searchMoves: [String]?) -> EngineCommand {
        guard let searchMoves, !searchMoves.isEmpty else { return .go(depth: depth, movetime: movetimeMs) }
        return .go(searchmoves: searchMoves)
    }

    /// Time budget of a restricted search with no `movetimeMs` (it has no depth cap).
    static let searchMovesDefaultMs = 500

    /// Ends this search's unbounded `go searchmoves` (its bestmove follows).
    private func stopSearch(_ id: Int) async {
        guard id == searchId, pending != nil else { return }
        await engine?.send(command: .stop)
    }

    private func armFallback(after ns: UInt64) {
        guard !fallbackArmed else { return }
        fallbackArmed = true
        let id = searchId
        Task { [weak self] in
            try? await Task.sleep(nanoseconds: ns)
            await self?.finishFromInfos(id)
        }
    }

    /// The bestmove line was lost: answer from the deepest info line.
    private func finishFromInfos(_ id: Int) {
        guard id == searchId, let p = pending, let best = infos.max(by: { $0.key < $1.key }) else { return }
        trace("fallback #\(id) depth=\(best.key)")
        pending = nil
        infos = [:]
        // Never leave an unbounded search running under the next one.
        if unbounded, let engine { Task { await engine.send(command: .stop) } }
        p.resume(returning: EngineEval(scoreCp: best.value.score, bestMove: best.value.pv.first, pv: best.value.pv, depth: best.key))
    }

    /// Mated → the mated side's mate score; stalemate → 0; otherwise nil.
    static func terminalScore(_ fen: String) -> Int? {
        switch ChessLogic.status(fen) {
        case .checkmate: return WinningChances.cpFromMate(0)
        case .stalemate: return 0
        default: return nil
        }
    }

    private func timeOut(_ id: Int) async {
        guard id == searchId, let p = pending else { return }
        trace("TIMEOUT #\(id)")
        // Something reported: use it rather than fail the caller.
        if !infos.isEmpty {
            finishFromInfos(id)
            return
        }
        pending = nil
        await engine?.send(command: .stop)
        p.resume(throwing: EngineError.timedOut)
    }
}
