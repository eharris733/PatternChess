import Foundation

/// An `opening_deviations` row (openings.list: every non-`skipped` row, newest
/// first). One row per game: where the player (or opponent) left theory. The
/// web groups them with `summarizeDeviations` (src/chess/openingDeviation.ts).
struct OpeningDeviationRow: Codable, Hashable, Identifiable, Sendable {
    var id: String
    var userId: String?
    var gameId: String
    /// `user_left` | `opponent_left` | `theory_end` | `in_book` | `skipped`
    var status: String
    var ruleVersion: Int?
    var ply: Int?
    var moveNumber: Int?
    /// `white` | `black`
    var userColor: String?
    var fenBefore: String?
    var epdBefore: String?
    var playedUci: String?
    var playedSan: String?
    /// `not_in_book` | `losing_line` | `engine_rejected` | `past_book`
    var reason: String?
    @Lenient var theoryMoves: [TheoryMove]?
    var positionGames: Int?
    var playedGames: Int?
    var playedMoverWinPct: Double?
    var evalBefore: Int?
    var evalAfter: Int?
    /// Winning chances lost, 0...1 scale as stored by the scan.
    var chancesLost: Double?
    /// `good` | `inaccuracy` | `mistake` | `blunder`
    var classification: String?
    var evalDepth: Int?
    var evaluatedAt: String?
    /// The opening drill (`blunders.kind = 'opening'`) made from this exit, if any.
    var blunderId: String?
    var openingFamily: String?
    var openingName: String?
    var eco: String?
    var createdAt: String?
    /// `otb` | `elite`
    var bookTier: String?
    var bookEndPly: Int?
    var pastBookCheckedAt: String?

    enum CodingKeys: String, CodingKey {
        case id
        case userId = "user_id"
        case gameId = "game_id"
        case status
        case ruleVersion = "rule_version"
        case ply
        case moveNumber = "move_number"
        case userColor = "user_color"
        case fenBefore = "fen_before"
        case epdBefore = "epd_before"
        case playedUci = "played_uci"
        case playedSan = "played_san"
        case reason
        case theoryMoves = "theory_moves"
        case positionGames = "position_games"
        case playedGames = "played_games"
        case playedMoverWinPct = "played_mover_win_pct"
        case evalBefore = "eval_before"
        case evalAfter = "eval_after"
        case chancesLost = "chances_lost"
        case classification
        case evalDepth = "eval_depth"
        case evaluatedAt = "evaluated_at"
        case blunderId = "blunder_id"
        case openingFamily = "opening_family"
        case openingName = "opening_name"
        case eco
        case createdAt = "created_at"
        case bookTier = "book_tier"
        case bookEndPly = "book_end_ply"
        case pastBookCheckedAt = "past_book_checked_at"
    }

    var createdDate: Date? { createdAt.flatMap(ISODate.parse) }
}

/// A `repertoire_moves` row (repertoire.list / .upsert): the player's chosen
/// move at a book position, one per (color, epd).
struct RepertoireMoveRow: Codable, Hashable, Identifiable, Sendable {
    var id: String
    var userId: String?
    /// `white` | `black`: the repertoire side.
    var color: String
    /// Book EPD: the first four FEN fields (`bookEpd` in src/chess/bookFormat.ts).
    var epd: String
    var uci: String
    var san: String
    var createdAt: String?

    enum CodingKeys: String, CodingKey {
        case id
        case userId = "user_id"
        case color, epd, uci, san
        case createdAt = "created_at"
    }
}
