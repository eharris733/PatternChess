import Foundation

/// `leaderboard.get` metrics (functions/_shared/rpc/leaderboard.ts).
enum LeaderboardMetric: String, Codable, CaseIterable, Sendable {
    case gold, solved, mastered, openings, endgames, elo, streak
}

/// `leaderboard.get` windows: lifetime or this ISO week (from Monday).
enum LeaderboardWindow: String, Codable, CaseIterable, Sendable {
    case all, week
}

/// One ranked player. `label` is lichess → chess.com → display name → "Player",
/// never an id or email.
struct LeaderboardRow: Codable, Hashable, Sendable {
    var rank: Int
    var label: String
    var value: Double
    var isMe: Bool
    /// Flair id (unknown ids render nothing).
    var flair: String?
    /// `supporter` (active) | `early` (lapsed) | nil.
    var supporter: String?
    /// "NM": their title on Lichess or Chess.com.
    @Lenient var title: String?
    /// Their avatar or the id-seeded default.
    @Lenient var avatar: AvatarParts?
    /// Their whole face, newer options included; nil when they made none or the server is older.
    @Lenient var face: AvatarParts?
    /// Their knight: rank 1...12, Renown stars and the gear it shows (a server with the journey).
    @Lenient var knightRank: Int?
    @Lenient var renown: Int?
    @Lenient var loadout: [String]?
}

/// `leaderboard.get` response.
struct Leaderboard: Codable, Hashable, Sendable {
    var metric: String
    var window: String
    /// Start of the window (ISO) for `week`; nil for all-time.
    var since: String?
    var rows: [LeaderboardRow]
    /// The caller's own row (nil when they opted out).
    var me: LeaderboardRow?
}
