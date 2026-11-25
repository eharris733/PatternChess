import Foundation

/// The stored streak a drill updates. Ports `StreakInputs` (src/services/streakService.ts).
struct StreakInputs: Codable, Equatable, Sendable {
    var currentStreakDays: Int
    var longestStreakDays: Int
    /// `YYYY-MM-DD` in the player's zone.
    var lastDrillLocalDate: String?
    var timezone: String?
    /// Banked freezes; nil = 0.
    var streakFreezes: Int?
}

/// The streak after a drill. Ports `StreakComputation` (src/services/streakService.ts).
struct StreakComputation: Codable, Equatable, Sendable {
    var changed: Bool
    var currentStreakDays: Int
    var longestStreakDays: Int
    var lastDrillLocalDate: String
    var timezone: String
    var streakFreezes: Int
    /// Freezes this update spent to bridge missed days (0 when none).
    var freezesUsed: Int
    /// True when this update banked a new freeze.
    var freezeEarned: Bool
}

/// Read-only view of a stored streak. Ports the return of `streakStatus`.
struct StreakStatus: Codable, Equatable, Sendable {
    var alive: Bool
    var trainedToday: Bool
    var freezesNeeded: Int
}

/// Streak rules with freezes. Ports `computeNextStreak` / `streakStatus`
/// (src/services/streakService.ts). The `today:` overloads take the player's
/// local date directly; the `now:` ones derive it from the stored zone.
enum Streak {
    /// `STREAK_FREEZE_EVERY_DAYS`: a freeze is earned each time the streak reaches a multiple of 7.
    static let freezeEveryDays = 7
    /// `MAX_STREAK_FREEZES`: most freezes a player can bank.
    static let maxFreezes = 2

    /// `computeNextStreak(inputs, now)`.
    static func computeNextStreak(_ inputs: StreakInputs, now: Date = Date()) -> StreakComputation {
        let tz = inputs.timezone ?? LocalDate.detectTimezone()
        return computeNextStreak(inputs, today: LocalDate.localDate(tz: tz, date: now), timezone: tz)
    }

    /// `computeNextStreak` with an injected local `today` (`YYYY-MM-DD`) and the zone to store.
    /// Missed days are bridged one freeze per day when there are enough; otherwise the streak
    /// restarts at 1. Frozen days keep the streak alive but don't add to it.
    static func computeNextStreak(_ inputs: StreakInputs, today: String, timezone tz: String) -> StreakComputation {
        let startFreezes = max(0, min(maxFreezes, inputs.streakFreezes ?? 0))

        var current = inputs.currentStreakDays
        var last = inputs.lastDrillLocalDate
        var freezes = startFreezes
        var freezesUsed = 0
        var changed = inputs.timezone != tz

        // nil = never trained (JS: Infinity).
        let missedSinceLast: Int? = last.map { LocalDate.daysBetween($0, today) - 1 }
        if last == today || (missedSinceLast.map { $0 < 0 } ?? false) {
            // Already counted today (or a timezone change put the last drill "tomorrow").
        } else {
            if let missed = missedSinceLast, missed == 0 {
                current += 1
            } else if let missed = missedSinceLast, current > 0, missed > 0, missed <= freezes {
                freezes -= missed
                freezesUsed = missed
                current += 1
            } else {
                current = 1
            }
            last = today
            changed = true
        }

        var freezeEarned = false
        if current != inputs.currentStreakDays && current > 1 && current % freezeEveryDays == 0 && freezes < maxFreezes {
            freezes += 1
            freezeEarned = true
        }
        if freezes != startFreezes { changed = true }

        let longest = max(inputs.longestStreakDays, current)
        if longest != inputs.longestStreakDays { changed = true }

        return StreakComputation(
            changed: changed,
            currentStreakDays: current,
            longestStreakDays: longest,
            lastDrillLocalDate: last ?? today,
            timezone: tz,
            streakFreezes: freezes,
            freezesUsed: freezesUsed,
            freezeEarned: freezeEarned
        )
    }

    /// `streakStatus(inputs, now)`.
    static func streakStatus(_ inputs: StreakInputs, now: Date = Date()) -> StreakStatus {
        let tz = inputs.timezone ?? LocalDate.detectTimezone()
        return streakStatus(inputs, today: LocalDate.localDate(tz: tz, date: now))
    }

    /// `streakStatus` with an injected local `today`: alive today (counting banked freezes),
    /// and how many freezes a drill today would spend.
    static func streakStatus(_ inputs: StreakInputs, today: String) -> StreakStatus {
        guard let last = inputs.lastDrillLocalDate, inputs.currentStreakDays > 0 else {
            return StreakStatus(alive: false, trainedToday: false, freezesNeeded: 0)
        }
        if last == today { return StreakStatus(alive: true, trainedToday: true, freezesNeeded: 0) }
        let missed = LocalDate.daysBetween(last, today) - 1
        if missed < 0 { return StreakStatus(alive: true, trainedToday: true, freezesNeeded: 0) }
        let freezes = inputs.streakFreezes ?? 0
        return StreakStatus(alive: missed <= freezes, trainedToday: false, freezesNeeded: max(0, missed))
    }
}
