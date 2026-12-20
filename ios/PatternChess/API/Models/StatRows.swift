import Foundation

/// `stats.blunderRows` page row: every blunder (all kinds, retired included),
/// narrow columns (BLUNDER_STAT_COLUMNS in functions/_shared/rpc/profile.ts).
struct BlunderStatRow: Codable, Hashable, Identifiable, Sendable {
    var id: String
    var kind: String?
    var phase: String?
    var gameId: String?
    var evalBefore: Int?
    var moveNumber: Int?
    var sideToMove: String?
    var cycleNumber: Int?
    var timesCorrect: Int?
    var timesAttempted: Int?
    var lastDrilledAt: String?
    var lastDrillFailed: Bool?

    enum CodingKeys: String, CodingKey {
        case id, kind, phase
        case gameId = "game_id"
        case evalBefore = "eval_before"
        case moveNumber = "move_number"
        case sideToMove = "side_to_move"
        case cycleNumber = "cycle_number"
        case timesCorrect = "times_correct"
        case timesAttempted = "times_attempted"
        case lastDrilledAt = "last_drilled_at"
        case lastDrillFailed = "last_drill_failed"
    }
}

/// `stats.gameRows` page row: every game with the stat columns
/// (GAME_STAT_COLUMNS in functions/_shared/rpc/profile.ts).
struct GameStatRow: Codable, Hashable, Identifiable, Sendable {
    var id: String
    var openingFamily: String?
    var openingName: String?
    var eco: String?
    var userColor: String?
    var result: String?
    var platform: String?
    var timeControl: String?
    @Lenient var clockPerPly: [Double?]?
    var rated: Bool?
    var userRating: Int?
    /// ISO time the game was played (Today's goal line: this week's change).
    var playedAt: String?
    /// The endgame it came to ("rook:level", "none"); nil = not looked at yet.
    var endgame: String?

    enum CodingKeys: String, CodingKey {
        case id, endgame
        case openingFamily = "opening_family"
        case openingName = "opening_name"
        case eco
        case userColor = "user_color"
        case result, platform
        case timeControl = "time_control"
        case clockPerPly = "clock_per_ply"
        case rated
        case userRating = "user_rating"
        case playedAt = "played_at"
    }
}

/// `stats.motifCounts`: motif id → count over enriched tactic rows, plus how
/// many tactic rows are tagged (have a solution line), untagged, and in total.
/// Motif ids are `Motif` raw values (Core/Labels.swift).
struct MotifCounts: Codable, Hashable, Sendable {
    var counts: [String: Int]
    var tagged: Int
    var untagged: Int
    var total: Int

    init(counts: [String: Int] = [:], tagged: Int = 0, untagged: Int = 0, total: Int = 0) {
        self.counts = counts
        self.tagged = tagged
        self.untagged = untagged
        self.total = total
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        counts = (try? c.decodeIfPresent([String: Int].self, forKey: .counts)) ?? [:]
        tagged = (try? c.decodeIfPresent(Int.self, forKey: .tagged)) ?? 0
        untagged = (try? c.decodeIfPresent(Int.self, forKey: .untagged)) ?? 0
        total = (try? c.decodeIfPresent(Int.self, forKey: .total)) ?? 0
    }

    enum CodingKeys: String, CodingKey { case counts, tagged, untagged, total }
}
