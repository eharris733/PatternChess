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

    enum EngineError: Error { case notStarted, timedOut }

    /// Starts the engine once (loads the NNUE networks bundled by scripts/ios/fetch-nnue.sh).
    func start() async throws {
        if engine != nil { return }
        let e = Engine(type: .stockfish)
        engine = e
        // Two threads keep the phone cool; analysis runs in the background.
        await e.start(coreCount: 3, multipv: 1)
        let deadline = Date().addingTimeInterval(15)
        while !(await e.isRunning) {
            if Date() > deadline { throw EngineError.notStarted }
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
        listener?.cancel()
        listener = nil
        await engine?.stop()
        engine = nil
    }

    private func handle(_ response: EngineResponse) async {
        switch response {
        case .info(let info):
            guard let depth = info.depth, let score = info.score else { return }
            // Prefer exact scores over bounds (parseEvalCp does the same).
            if score.lowerbound == true || score.upperbound == true, infos[depth] != nil { return }
            let cp: Int
            if let mate = score.mate { cp = WinningChances.cpFromMate(mate) } else { cp = Int(score.cp ?? 0) }
            infos[depth] = (cp, info.pv ?? infos[depth]?.pv ?? [])
        case .bestmove(let move, _):
            // The messenger hands lines over on separate tasks, so the last info
            // can land just after bestmove: give it a beat before reading.
            try? await Task.sleep(nanoseconds: 15_000_000)
            let best = infos.max { $0.key < $1.key }
            let result = EngineEval(
                scoreCp: best?.value.score ?? 0,
                bestMove: move == "(none)" ? nil : move,
                pv: best?.value.pv ?? [],
                depth: best?.key ?? 0
            )
            infos = [:]
            pending?.resume(returning: result)
            pending = nil
        default:
            break
        }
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
    func evaluate(fen: String, depth: Int = 12, movetimeMs: Int? = nil, timeout: TimeInterval = 45) async throws -> EngineEval {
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
        let result: EngineEval = try await withCheckedThrowingContinuation { cont in
            pending = cont
            Task {
                await engine.send(command: .position(.fen(fen)))
                await engine.send(command: .go(depth: depth, movetime: movetimeMs))
            }
            Task { [weak self] in
                try? await Task.sleep(nanoseconds: UInt64(timeout * 1_000_000_000))
                await self?.timeOut(id)
            }
        }
        return result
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
        pending = nil
        await engine?.send(command: .stop)
        p.resume(throwing: EngineError.timedOut)
    }
}
