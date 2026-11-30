import Foundation

/// One entry of `blunders.correct_moves` (src/models/blunder.ts `CorrectMove`):
/// a UCI move and its engine eval in centipawns.
struct CorrectMove: Codable, Hashable, Sendable {
    var move: String
    var eval: Double?
}

/// `blunders.solution_line` (src/models/blunder.ts `SolutionLine`): `pv` from
/// the position before the blunder (pv[0] == correct_moves[0].move), `playedPv`
/// the refutation after the played move. NULL on old rows.
struct SolutionLine: Codable, Hashable, Sendable {
    var pv: [String]
    var playedPv: [String]?
    var v: Int?
}

/// A move offered as the answer at an opening position (src/models/blunder.ts
/// `TheoryMove`): a book move with its stats or an engine candidate. Also the
/// element type of `opening_deviations.theory_moves`.
struct TheoryMove: Codable, Hashable, Sendable {
    var uci: String
    var san: String
    var games: Int?
    /// Share of the position's book games that chose this move, 0...100.
    var share: Double?
    /// Win % for the side making the move, 0...100.
    var moverWinPct: Double?
    /// Titled players' share (OTB tier only).
    var titledShare: Double?
    /// `otb` | `elite`
    var tier: String?
    /// Engine candidates: the engine's top move.
    var engineBest: Bool?
}

/// `blunders.drill_data`, the per-kind payload. One struct holds the union of
/// both shapes (camelCase keys, as stored):
/// - endgame (`EndgameDrillData`): `deservedResult` (win|draw), `sourceGameId`, `v`.
/// - opening (`OpeningDrillData`): `openingFamily`, `openingName`, `theoryMoves`,
///   `positionGames`, `source` (book|engine), `v`.
/// Tactic rows have NULL drill data.
struct DrillData: Codable, Hashable, Sendable {
    // endgame
    var deservedResult: String?
    var sourceGameId: String?
    // opening
    var openingFamily: String?
    var openingName: String?
    var theoryMoves: [TheoryMove]?
    var positionGames: Int?
    var source: String?
    // both
    var v: Int?
}

/// A `blunders` row, every kind (tactic / endgame / opening), as `SELECT *`
/// returns it (blunders.due, .byIds, .allLive, .upcoming, .drillsOfKind,
/// .forGames). Required fields are the table's NOT NULL columns.
struct BlunderRow: Codable, Hashable, Identifiable, Sendable {
    var id: String
    var userId: String?
    /// Nullable: opening drills are shared across games (one `game_id` kept).
    var gameId: String?
    var fen: String
    var moveNumber: Int
    /// UCI of the move the player actually made.
    var playedMove: String
    /// Engine best first. For opening drills: the accepted theory moves.
    @Lenient var correctMoves: [CorrectMove]?
    var evalBefore: Int?
    var evalAfter: Int?
    var evalSwing: Int?
    /// `white` | `black`: whose move it is in `fen` (the player's side).
    var sideToMove: String
    var phase: String?
    var kind: String?
    @Lenient var solutionLine: SolutionLine?
    @Lenient var motifs: [String]?
    @Lenient var drillData: DrillData?
    var analysisDepth: Int?
    // SR state (src/models/blunder.ts; ladder in applyDrillResult.ts)
    var cycleNumber: Int?
    var timesCorrect: Int?
    var timesAttempted: Int?
    var lastDrillFailed: Bool?
    var lastDrilledAt: String?
    var nextDrillAt: String?
    // lifecycle
    var createdAt: String?
    var deepenedAt: String?
    /// Set when the deeper pass decided it wasn't a real blunder (never in the due queue).
    var retiredAt: String?

    enum CodingKeys: String, CodingKey {
        case id
        case userId = "user_id"
        case gameId = "game_id"
        case fen
        case moveNumber = "move_number"
        case playedMove = "played_move"
        case correctMoves = "correct_moves"
        case evalBefore = "eval_before"
        case evalAfter = "eval_after"
        case evalSwing = "eval_swing"
        case sideToMove = "side_to_move"
        case phase, kind
        case solutionLine = "solution_line"
        case motifs
        case drillData = "drill_data"
        case analysisDepth = "analysis_depth"
        case cycleNumber = "cycle_number"
        case timesCorrect = "times_correct"
        case timesAttempted = "times_attempted"
        case lastDrillFailed = "last_drill_failed"
        case lastDrilledAt = "last_drilled_at"
        case nextDrillAt = "next_drill_at"
        case createdAt = "created_at"
        case deepenedAt = "deepened_at"
        case retiredAt = "retired_at"
    }

    // Typed views (defaults mirror blunderFromJson in src/models/blunder.ts).
    var drillKind: DrillKind { kind.flatMap(DrillKind.init(rawValue:)) ?? .tactic }
    var blunderPhase: BlunderPhase { phase.flatMap(BlunderPhase.init(rawValue:)) ?? .middlegame }
    var cycle: Int { cycleNumber ?? 0 }
    var correctCount: Int { timesCorrect ?? 0 }
    var attemptCount: Int { timesAttempted ?? 0 }
    var failedLast: Bool { lastDrillFailed ?? false }
    var lastDrilledDate: Date? { lastDrilledAt.flatMap(ISODate.parse) }
    var nextDrillDate: Date? { nextDrillAt.flatMap(ISODate.parse) }
    var createdDate: Date? { createdAt.flatMap(ISODate.parse) }
    var retiredDate: Date? { retiredAt.flatMap(ISODate.parse) }
    /// The due rule of the queue (`isDue` in src/hooks/useDrillsOfKind.ts): next_drill_at <= now.
    func isDue(now: Date = Date()) -> Bool { nextDrillDate.map { $0 <= now } ?? false }
}

/// One row for `blunders.insert` (BLUNDER_INSERT_DEFAULTS in
/// functions/_shared/rpc/training.ts). nil fields are omitted and get the
/// server default; unknown keys are a 400. Conflicts on (user, fen, kind) are skipped.
struct BlunderInsert: Encodable, Sendable {
    var id: String?
    var gameId: String?
    var fen: String
    var moveNumber: Int
    var playedMove: String
    var correctMoves: [CorrectMove]
    var evalBefore: Int
    var evalAfter: Int
    var evalSwing: Int
    var sideToMove: String
    var phase: String?
    var kind: String?
    var solutionLine: SolutionLine?
    var motifs: [String]?
    var drillData: DrillData?
    var analysisDepth: Int?
    var deepenedAt: String?
    var nextDrillAt: String?

    enum CodingKeys: String, CodingKey {
        case id
        case gameId = "game_id"
        case fen
        case moveNumber = "move_number"
        case playedMove = "played_move"
        case correctMoves = "correct_moves"
        case evalBefore = "eval_before"
        case evalAfter = "eval_after"
        case evalSwing = "eval_swing"
        case sideToMove = "side_to_move"
        case phase, kind
        case solutionLine = "solution_line"
        case motifs
        case drillData = "drill_data"
        case analysisDepth = "analysis_depth"
        case deepenedAt = "deepened_at"
        case nextDrillAt = "next_drill_at"
    }
}
