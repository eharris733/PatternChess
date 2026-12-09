import Foundation

/// The first-pass blunder analysis the web runs during sync
/// (src/services/analysisService.ts `analyzeGames` → `analyzeGame` in
/// stockfishWorkerClient.ts): every position at depth 12, then a mistake is any
/// move of the player's that isn't the engine's best and loses ≥ 15% winning
/// chances (WinningChances.isTrainable). Same rows, same rules, so the web's
/// background deepening later refines them like any other.
enum GameAnalyzer {
    static let initialDepth = 12

    struct Position {
        let fen: String
        let uciMove: String?
        let sideToMove: BoardSide
        let moveNumber: Int
    }

    struct Progress: Equatable {
        var gameIndex: Int
        var gamesTotal: Int
        var positionIndex: Int
        var positionsTotal: Int
        var blundersFound: Int
        /// The position being evaluated, and the move that led to it (the onboarding scan board).
        var fen: String? = nil
        var lastMove: String? = nil
        /// At a game boundary: the blunders that game just added.
        var newBlunders: [FoundBlunder] = []
    }

    /// A blunder the analysis just found, for the onboarding scan board.
    struct FoundBlunder: Equatable, Sendable, Identifiable {
        let fen: String
        let playedMove: String
        let moveNumber: Int
        /// Winning chances lost, in points.
        let swing: Int
        let side: BoardSide
        let phase: String?
        let evalBefore: Int?
        var id: String { "\(fen)|\(playedMove)" }
    }

    /// PGN → positions (the last one has no move).
    static func positions(pgn: String) -> [Position] {
        let (start, sans) = PGNMoves.parse(pgn)
        var out: [Position] = []
        var fen = start
        for san in sans {
            guard let uci = ChessLogic.uci(fromSAN: san, in: fen), let applied = ChessLogic.apply(uci, to: fen) else { break }
            out.append(Position(fen: fen, uciMove: uci.uci, sideToMove: ChessLogic.sideToMove(fen), moveNumber: ChessLogic.moveNumber(fen)))
            fen = applied.fen
        }
        out.append(Position(fen: fen, uciMove: nil, sideToMove: ChessLogic.sideToMove(fen), moveNumber: ChessLogic.moveNumber(fen)))
        return out
    }

    /// `derivePhase` (src/models/blunder.ts): ≤ 12 pieces = endgame, else by move number.
    static func phase(moveNumber: Int, fen: String) -> String {
        let board = fen.split(separator: " ").first ?? ""
        let pieces = board.filter { "prnbqkPRNBQK".contains($0) }.count
        if pieces > 0 && pieces <= 12 { return "endgame" }
        if moveNumber <= 12 { return "opening" }
        if moveNumber > 32 { return "endgame" }
        return "middlegame"
    }

    /// One game → the blunder rows to insert.
    static func analyze(
        game: GameRow,
        engine: StockfishEngine = .shared,
        onPosition: (_ index: Int, _ total: Int, _ fen: String, _ lastMove: String?) -> Void = { _, _, _, _ in },
        onBrilliancies: ([BrillianceInsert]) -> Void = { _ in }
    ) async throws -> [BlunderInsert] {
        guard let pgn = game.pgn, !pgn.isEmpty else { return [] }
        let positions = positions(pgn: pgn)
        guard positions.count > 1 else { return [] }
        let playerSide: BoardSide? = game.userColor.flatMap(BoardSide.init(rawValue:))

        var evals: [EngineEval] = []
        for (i, p) in positions.enumerated() {
            try Task.checkCancellation()
            onPosition(i, positions.count, p.fen, i > 0 ? positions[i - 1].uciMove : nil)
            evals.append(try await engine.evaluate(fen: p.fen, depth: initialDepth))
        }
        onBrilliancies(Brilliancies.fromAnalysis(gameId: game.id, positions: positions, evals: evals, playerSide: playerSide))

        var out: [BlunderInsert] = []
        for i in 0..<(positions.count - 1) {
            let p = positions[i]
            guard let played = p.uciMove else { continue }
            if let side = playerSide, p.sideToMove != side { continue }
            if let best = evals[i].bestMove, DrillLine.sameUci(best, played) { continue }
            let lost = WinningChances.winningChancesLost(evalBefore: Double(evals[i].scoreCp), evalAfter: Double(evals[i + 1].scoreCp))
            guard WinningChances.isTrainable(lost), let best = evals[i].bestMove else { continue }
            out.append(BlunderInsert(
                gameId: game.id,
                fen: p.fen,
                moveNumber: p.moveNumber,
                playedMove: played,
                correctMoves: [CorrectMove(move: best, eval: Double(evals[i].scoreCp))],
                evalBefore: evals[i].scoreCp,
                evalAfter: evals[i + 1].scoreCp,
                evalSwing: Int(lost.rounded()),
                sideToMove: p.sideToMove.rawValue,
                phase: phase(moveNumber: p.moveNumber, fen: p.fen),
                kind: "tactic",
                solutionLine: SolutionLine(pv: Array(evals[i].pv.prefix(10)), playedPv: Array(evals[i + 1].pv.prefix(10)), v: 1),
                // Motif tagging (src/chess/motifs.ts) isn't ported yet; the web's
                // background deepening fills motifs for these rows.
                motifs: [],
                analysisDepth: initialDepth
            ))
        }
        return out
    }

    /// Analyze games one after another, inserting each game's rows and stamping
    /// it analyzed (a failed game is stamped too, like analyzeGames on the web).
    static func analyzeAndSave(gameIds: [String], onProgress: (Progress) -> Void) async throws -> Int {
        var found = 0
        for (gi, id) in gameIds.enumerated() {
            try Task.checkCancellation()
            guard let game = try? await API.game(id: id) else { continue }
            var rows: [BlunderInsert] = []
            var brilliant: [BrillianceInsert] = []
            do {
                rows = try await analyze(game: game, onPosition: { pi, pt, fen, lastMove in
                    onProgress(Progress(
                        gameIndex: gi, gamesTotal: gameIds.count, positionIndex: pi, positionsTotal: pt,
                        blundersFound: found, fen: fen, lastMove: lastMove
                    ))
                }, onBrilliancies: { brilliant = $0 })
            } catch is CancellationError {
                throw CancellationError()
            } catch {
                rows = []
            }
            if !rows.isEmpty {
                try await API.insertBlunders(rows)
                found += rows.count
            }
            // Best-effort: a missed brilliancy never holds up the blunder pipeline.
            if !brilliant.isEmpty { try? await API.upsertBrilliancies(brilliant) }
            try? await API.markGameAnalyzed(gameId: id)
            onProgress(Progress(
                gameIndex: gi + 1, gamesTotal: gameIds.count, positionIndex: 0, positionsTotal: 0,
                blundersFound: found,
                newBlunders: rows.map {
                    FoundBlunder(
                        fen: $0.fen, playedMove: $0.playedMove, moveNumber: $0.moveNumber,
                        swing: $0.evalSwing, side: BoardSide(rawValue: $0.sideToMove) ?? .white,
                        phase: $0.phase, evalBefore: $0.evalBefore
                    )
                }
            ))
        }
        return found
    }
}
