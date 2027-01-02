import Foundation

/// A Brilliant / Great move to save (`brilliancies.upsertMany`, D1 0025).
struct BrillianceInsert: Encodable, Equatable, Sendable {
    var gameId: String
    var ply: Int
    var fen: String
    var playedUci: String
    var playedSan: String
    var bestUci: String?
    var evalBefore: Int
    var evalAfter: Int
    var sacrificePawns: Int
    /// `brilliant` | `great`
    var cls: String
    /// `analysis` | `review`
    var source: String

    enum CodingKeys: String, CodingKey {
        case ply, fen, source
        case gameId = "game_id"
        case playedUci = "played_uci"
        case playedSan = "played_san"
        case bestUci = "best_uci"
        case evalBefore = "eval_before"
        case evalAfter = "eval_after"
        case sacrificePawns = "sacrifice_pawns"
        case cls = "class"
    }
}

/// A saved Brilliant / Great move (`brilliancies.list`).
struct BrillianceRow: Decodable, Hashable, Identifiable, Sendable {
    var id: String
    var gameId: String
    var ply: Int
    var fen: String
    var playedUci: String
    var playedSan: String
    var bestUci: String?
    var evalBefore: Int
    var evalAfter: Int
    var sacrificePawns: Int
    var cls: String
    var source: String
    var createdAt: String?

    enum CodingKeys: String, CodingKey {
        case id, ply, fen, source
        case gameId = "game_id"
        case playedUci = "played_uci"
        case playedSan = "played_san"
        case bestUci = "best_uci"
        case evalBefore = "eval_before"
        case evalAfter = "eval_after"
        case sacrificePawns = "sacrifice_pawns"
        case cls = "class"
        case createdAt = "created_at"
    }

    var isBrilliant: Bool { cls == "brilliant" }
    var side: BoardSide { ChessLogic.sideToMove(fen) }
    /// "5. Nxe5" / "5… Qxg2".
    var moveText: String {
        let n = ply / 2 + 1
        return side == .white ? "\(n). \(playedSan)" : "\(n)… \(playedSan)"
    }
    /// "+2.2 → +2.4", from White's side.
    var evalText: String {
        "\(ReviewLogic.formatEval(evalBefore, sideToMove: side)) → \(ReviewLogic.formatEval(evalAfter, sideToMove: side.opposite))"
    }
}

/// Finding Brilliant / Great moves (src/review/brilliancies.ts).
enum Brilliancies {
    /// Brilliant moves of `playerSide` from sync analysis's evals (no extra search; Great needs review's).
    static func fromAnalysis(gameId: String, positions: [GameAnalyzer.Position], evals: [EngineEval],
                             playerSide: BoardSide?) -> [BrillianceInsert] {
        guard let playerSide else { return [] }
        var out: [BrillianceInsert] = []
        var i = ReviewLogic.skipOpeningPlies
        while i < positions.count - 1 && i < evals.count - 1 {
            defer { i += 1 }
            let pos = positions[i]
            guard let uci = pos.uciMove, pos.sideToMove == playerSide else { continue }
            let p = ReviewPly(index: i, fenBefore: pos.fen, fenAfter: positions[i + 1].fen, san: ChessLogic.san(uci, in: pos.fen),
                              uci: uci, mover: pos.sideToMove, evalBefore: evals[i].scoreCp, evalAfter: evals[i + 1].scoreCp,
                              bestMove: evals[i].bestMove)
            guard ReviewLogic.isBrilliant(p) else { continue }
            out.append(row(gameId: gameId, p, cls: "brilliant", source: "analysis"))
        }
        return out
    }

    /// The player's Brilliant and Great moves in a reviewed game.
    static func fromReview(gameId: String, plies: [ReviewPly], userColor: BoardSide) -> [BrillianceInsert] {
        plies.compactMap { p in
            guard p.mover == userColor, !p.book else { return nil }
            let c = ReviewLogic.classify(p)
            guard c == .brilliant || c == .great else { return nil }
            return row(gameId: gameId, p, cls: c.rawValue, source: "review")
        }
    }

    private static func row(gameId: String, _ p: ReviewPly, cls: String, source: String) -> BrillianceInsert {
        BrillianceInsert(gameId: gameId, ply: p.index, fen: p.fenBefore, playedUci: p.uci, playedSan: p.san, bestUci: p.bestMove,
                         evalBefore: p.evalBefore, evalAfter: p.evalAfter,
                         sacrificePawns: max(0, ReviewLogic.materialSacrificed(fenBefore: p.fenBefore, uci: p.uci)),
                         cls: cls, source: source)
    }
}

extension API {
    /// `getBrilliancies`: every Brilliant / Great move, newest first.
    static func brilliancies() async throws -> [BrillianceRow] {
        // Brilliants found before the +3 rule stay out.
        try await RPCClient.shared.call("brilliancies.list", as: [BrillianceRow].self)
            .filter { !$0.isBrilliant || $0.evalBefore < ReviewLogic.brilliantMaxEvalBeforeCp }
    }

    /// `upsertBrilliancies`, 200 rows per call.
    static func upsertBrilliancies(_ rows: [BrillianceInsert]) async throws {
        for start in stride(from: 0, to: rows.count, by: 200) {
            let chunk = Array(rows[start..<min(start + 200, rows.count)])
            try await RPCClient.shared.send("brilliancies.upsertMany", ["rows": .of(chunk)])
        }
    }

    /// A review re-run forgets the review's earlier finds for the game.
    static func clearReviewBrilliancies(gameId: String) async throws {
        try await RPCClient.shared.send("brilliancies.clearGame", ["gameId": .string(gameId)])
    }
}
