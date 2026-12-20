import Foundation

/// A `games` row. `games.list` returns the list columns only (no `pgn`,
/// `clock_per_ply`, `external_game_id`, `user_id`); `games.get` and
/// `games.insert` return every column. Everything past `id` is optional so one
/// type decodes both shapes.
struct GameRow: Codable, Hashable, Identifiable, Sendable {
    var id: String
    var userId: String?
    /// `lichess` | `chess.com` | `pgn`
    var platform: String?
    var username: String?
    var opponent: String?
    var pgn: String?
    var timeControl: String?
    var rated: Bool?
    /// PGN result: `1-0`, `0-1`, `1/2-1/2`, `*`.
    var result: String?
    var playedAt: String?
    var createdAt: String?
    var analyzedAt: String?
    var eco: String?
    var openingName: String?
    /// Grouping key from the board classifier (CLAUDE.md "Opening classification").
    var openingFamily: String?
    var openingClassifiedAt: String?
    /// `white` | `black`
    var userColor: String?
    var userRating: Int?
    var opponentRating: Int?
    /// Seconds left after each ply (may contain nulls).
    @Lenient var clockPerPly: [Double?]?
    var totalPlies: Int?
    var parsedMetadataAt: String?
    var externalGameId: String?
    var openingDeviationVersion: Int?

    enum CodingKeys: String, CodingKey {
        case id
        case userId = "user_id"
        case platform, username, opponent, pgn
        case timeControl = "time_control"
        case rated, result
        case playedAt = "played_at"
        case createdAt = "created_at"
        case analyzedAt = "analyzed_at"
        case eco
        case openingName = "opening_name"
        case openingFamily = "opening_family"
        case openingClassifiedAt = "opening_classified_at"
        case userColor = "user_color"
        case userRating = "user_rating"
        case opponentRating = "opponent_rating"
        case clockPerPly = "clock_per_ply"
        case totalPlies = "total_plies"
        case parsedMetadataAt = "parsed_metadata_at"
        case externalGameId = "external_game_id"
        case openingDeviationVersion = "opening_deviation_version"
    }

    var playedDate: Date? { playedAt.flatMap(ISODate.parse) }
    var createdDate: Date? { createdAt.flatMap(ISODate.parse) }
    var analyzedDate: Date? { analyzedAt.flatMap(ISODate.parse) }
    var isAnalyzed: Bool { analyzedAt != nil }
}

/// One row for `games.insert` (GAME_INSERT_DEFAULTS in
/// functions/_shared/rpc/training.ts). Required: platform, username, opponent,
/// pgn, external_game_id. nil fields are omitted (server default). Conflicts on
/// (user, platform, external_game_id) are skipped; the RPC returns only the
/// rows it inserted.
struct GameInsert: Encodable, Sendable {
    var id: String?
    var platform: String
    var username: String
    var opponent: String
    var pgn: String
    var externalGameId: String
    var timeControl: String?
    var rated: Bool?
    var result: String?
    var playedAt: String?
    var eco: String?
    var openingName: String?
    var openingFamily: String?
    var openingClassifiedAt: String?
    var userColor: String?
    var userRating: Int?
    var opponentRating: Int?
    var clockPerPly: [Double?]?
    var totalPlies: Int?
    var parsedMetadataAt: String?
    var analyzedAt: String?
    /// "rook:level" or "none" (`EndgameOfGame`).
    var endgame: String?

    enum CodingKeys: String, CodingKey {
        case id, platform, username, opponent, pgn, endgame
        case externalGameId = "external_game_id"
        case timeControl = "time_control"
        case rated, result
        case playedAt = "played_at"
        case eco
        case openingName = "opening_name"
        case openingFamily = "opening_family"
        case openingClassifiedAt = "opening_classified_at"
        case userColor = "user_color"
        case userRating = "user_rating"
        case opponentRating = "opponent_rating"
        case clockPerPly = "clock_per_ply"
        case totalPlies = "total_plies"
        case parsedMetadataAt = "parsed_metadata_at"
        case analyzedAt = "analyzed_at"
    }
}
