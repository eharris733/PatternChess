import Foundation

/// A `training_sessions` row (sessions.create / .since / .recent).
/// `blunders_attempted` / `blunders_correct` are the daily goal's counts:
/// first attempts, openings excluded (CLAUDE.md "Daily 'Train N positions' goal").
struct TrainingSessionRow: Codable, Hashable, Identifiable, Sendable {
    var id: String
    var userId: String?
    var startedAt: String?
    var endedAt: String?
    /// `YYYY-MM-DD` in the player's zone when the session started.
    var localDate: String
    var blundersAttempted: Int?
    var blundersCorrect: Int?
    var cyclesCompleted: Int?

    enum CodingKeys: String, CodingKey {
        case id
        case userId = "user_id"
        case startedAt = "started_at"
        case endedAt = "ended_at"
        case localDate = "local_date"
        case blundersAttempted = "blunders_attempted"
        case blundersCorrect = "blunders_correct"
        case cyclesCompleted = "cycles_completed"
    }

    var attempted: Int { blundersAttempted ?? 0 }
    var correct: Int { blundersCorrect ?? 0 }
    var startedDate: Date? { startedAt.flatMap(ISODate.parse) }
    var endedDate: Date? { endedAt.flatMap(ISODate.parse) }
}

/// `sessions.update` patch (SESSION_PATCH_COLS in functions/_shared/rpc/profile.ts).
/// nil fields are left alone. Writing `blunders_attempted` also runs the
/// referral-reward check server-side.
struct SessionPatch: Codable, Hashable, Sendable {
    var blundersAttempted: Int?
    var blundersCorrect: Int?
    var cyclesCompleted: Int?
    var endedAt: String?

    enum CodingKeys: String, CodingKey {
        case blundersAttempted = "blunders_attempted"
        case blundersCorrect = "blunders_correct"
        case cyclesCompleted = "cycles_completed"
        case endedAt = "ended_at"
    }
}

/// `profile.trainingTotals` (camelCase keys, computed server-side):
/// minutes = finished sessions' durations (each capped at 120); activeDays =
/// distinct local dates with a correct drill; positions = lifetime
/// sum(blunders_attempted), the /path metric.
struct TrainingTotals: Codable, Hashable, Sendable {
    var minutes: Int
    var activeDays: Int
    var positions: Int

    init(minutes: Int = 0, activeDays: Int = 0, positions: Int = 0) {
        self.minutes = minutes
        self.activeDays = activeDays
        self.positions = positions
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        minutes = (try? c.decodeIfPresent(Int.self, forKey: .minutes)) ?? 0
        activeDays = (try? c.decodeIfPresent(Int.self, forKey: .activeDays)) ?? 0
        positions = (try? c.decodeIfPresent(Int.self, forKey: .positions)) ?? 0
    }

    enum CodingKeys: String, CodingKey { case minutes, activeDays, positions }
}

/// `profile.updateStreak` args (camelCase on the wire), written by the web's
/// `recordStreakActivity` (src/services/streakUpdate.ts).
struct StreakUpdate: Codable, Hashable, Sendable {
    var currentStreakDays: Int
    var longestStreakDays: Int
    /// `YYYY-MM-DD`
    var lastDrillLocalDate: String
    /// IANA zone id.
    var timezone: String
    /// New banked freeze count (0...2), when it changed.
    var streakFreezes: Int?
    /// Freezes spent by this write (added to the lifetime counter).
    var freezesUsed: Int?
}
