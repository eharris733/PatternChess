import Foundation

/// Commitment level. Ports `CommitmentLevel` + `COMMITMENT_LABEL` + `COMMITMENT_TAGLINE` (src/lib/dailyGoal.ts).
enum CommitmentLevel: String, Codable, CaseIterable, Sendable {
    case casual, regular, serious, obsessed, custom

    /// `COMMITMENT_LABEL`.
    var label: String {
        switch self {
        case .casual: return "Casual"
        case .regular: return "Regular"
        case .serious: return "Serious"
        case .obsessed: return "Obsessed"
        case .custom: return "Custom"
        }
    }

    /// `COMMITMENT_TAGLINE` (presets only; nil for custom).
    var tagline: String? {
        switch self {
        case .casual: return "A coffee-break habit, small enough to never skip."
        case .regular: return "Steady progress, done before dinner."
        case .serious: return "For players with a rating target in mind."
        case .obsessed: return "Your opponents should be worried. So should your family."
        case .custom: return nil
        }
    }

    /// `isCommitmentLevel`.
    static func parse(_ raw: String?) -> CommitmentLevel? { raw.flatMap(CommitmentLevel.init(rawValue:)) }
}

/// The day's goals. Ports `DailyGoals` (src/lib/dailyGoal.ts).
struct DailyGoals: Codable, Equatable, Sendable {
    var level: CommitmentLevel
    /// First-attempt drills (openings excluded) that complete the Train step.
    var positionsPerDay: Int
    /// Games played today that complete the Play step. 0 hides the step.
    var gamesPerDay: Int
}

/// A preset's numbers. Ports the values of `COMMITMENT_PRESETS`.
struct GoalNumbers: Codable, Equatable, Sendable {
    var positionsPerDay: Int
    var gamesPerDay: Int
}

/// One unit of the day's summary. Ports `PlanUnit`.
enum PlanUnit: String, Codable, Sendable { case positions, openings, endgames, games }

/// Progress toward a goal. Ports `DailyGoalProgress`.
struct DailyGoalProgress: Equatable, Sendable {
    var done: Int
    var goal: Int
    var remaining: Int
    var fraction: Double
    var met: Bool
}

/// Daily commitment rules. Ports src/lib/dailyGoal.ts.
enum DailyGoal {
    /// `COMMITMENT_PRESETS` (custom has none).
    static let commitmentPresets: [CommitmentLevel: GoalNumbers] = [
        .casual: GoalNumbers(positionsPerDay: 5, gamesPerDay: 1),
        .regular: GoalNumbers(positionsPerDay: 10, gamesPerDay: 1),
        .serious: GoalNumbers(positionsPerDay: 20, gamesPerDay: 2),
        .obsessed: GoalNumbers(positionsPerDay: 30, gamesPerDay: 3),
    ]

    /// `COMMITMENT_PRESET_ORDER`.
    static let commitmentPresetOrder: [CommitmentLevel] = [.casual, .regular, .serious, .obsessed]

    /// `OPENINGS_PER_DAY`: opening reviews per day on every plan but Casual
    /// (capped by the drills you have). Also free players' openings limit.
    static let openingsPerDay = 5
    /// `CASUAL_OPENINGS_PER_DAY`: Casual keeps 3.
    static let casualOpeningsPerDay = 3

    /// `openingsPerDay(level)`: 3 on Casual, else 5 (nil = the default plan).
    static func openingsPerDay(for level: CommitmentLevel?) -> Int {
        level == .casual ? casualOpeningsPerDay : openingsPerDay
    }
    /// `PLAYOUTS_PER_DAY`: endgame play-outs per day (capped by the endgames you have).
    static let playoutsPerDay = 2
    /// `FREE_MAX_POSITIONS`: the biggest free plan (Serious's 20).
    static let freeMaxPositions = 20

    /// `POSITIONS_PER_DAY_RANGE` / `GAMES_PER_DAY_RANGE` (the profiles check constraints).
    static let positionsPerDayRange = 1...100
    static let gamesPerDayRange = 0...10

    /// `DEFAULT_DAILY_GOALS`: Regular.
    static let defaultDailyGoals = DailyGoals(level: .regular, positionsPerDay: 10, gamesPerDay: 1)

    private static func plural(_ n: Int, _ one: String, _ many: String) -> String {
        "\(n) \(n == 1 ? one : many)"
    }

    /// `planSummaryParts`: the day's units in plan order.
    static func planSummaryParts(positionsPerDay: Int, gamesPerDay: Int, level: CommitmentLevel? = nil) -> [(unit: PlanUnit, count: Int)] {
        var parts: [(unit: PlanUnit, count: Int)] = [
            (.positions, positionsPerDay),
            (.openings, openingsPerDay(for: level)),
            (.endgames, playoutsPerDay),
        ]
        if gamesPerDay > 0 { parts.append((.games, gamesPerDay)) }
        return parts
    }

    /// `planSummary`: "10 blunders, 5 opening reviews, 2 endgames, 1 game".
    static func planSummary(positionsPerDay: Int, gamesPerDay: Int, level: CommitmentLevel? = nil) -> String {
        var parts = [
            plural(positionsPerDay, "blunder", "blunders"),
            plural(openingsPerDay(for: level), "opening review", "opening reviews"),
            plural(playoutsPerDay, "endgame", "endgames"),
        ]
        if gamesPerDay > 0 { parts.append(plural(gamesPerDay, "game", "games")) }
        return parts.joined(separator: ", ")
    }

    static func planSummary(_ goals: DailyGoals) -> String {
        planSummary(positionsPerDay: goals.positionsPerDay, gamesPerDay: goals.gamesPerDay, level: goals.level)
    }

    /// `needsSupporter`: Obsessed, or more than 20 positions a day.
    static func needsSupporter(_ goals: DailyGoals) -> Bool {
        goals.level == .obsessed || goals.positionsPerDay > freeMaxPositions
    }

    /// `effectiveGoals`: the stored plan, or its free cap for a player without perks.
    static func effectiveGoals(_ goals: DailyGoals, isSupporter: Bool) -> DailyGoals {
        if isSupporter || !needsSupporter(goals) { return goals }
        if goals.level == .obsessed { return goalsFor(.serious) }
        var capped = goals
        capped.positionsPerDay = min(goals.positionsPerDay, freeMaxPositions)
        return capped
    }

    /// `goalsFor`: a preset's numbers, or a clamped custom pair (Regular when none given).
    static func goalsFor(_ level: CommitmentLevel, custom: GoalNumbers? = nil) -> DailyGoals {
        if level != .custom, let preset = commitmentPresets[level] {
            return DailyGoals(level: level, positionsPerDay: preset.positionsPerDay, gamesPerDay: preset.gamesPerDay)
        }
        let base = custom ?? commitmentPresets[.regular]!
        return DailyGoals(
            level: .custom,
            positionsPerDay: clamp(base.positionsPerDay, positionsPerDayRange),
            gamesPerDay: clamp(base.gamesPerDay, gamesPerDayRange)
        )
    }

    /// `dailyGoalsFromJson`: the profiles columns; the stored numbers win, keeping the stored label.
    static func dailyGoalsFromJson(commitmentLevel: String?, dailyPositionsGoal: Int?, dailyGamesGoal: Int?) -> DailyGoals {
        let level = CommitmentLevel.parse(commitmentLevel) ?? defaultDailyGoals.level
        guard let positions = dailyPositionsGoal, let games = dailyGamesGoal else { return goalsFor(level) }
        var goals = goalsFor(.custom, custom: GoalNumbers(positionsPerDay: positions, gamesPerDay: games))
        goals.level = level
        return goals
    }

    /// `dailyGoalProgress(done, goal)`.
    static func dailyGoalProgress(done: Int, goal: Int = defaultDailyGoals.positionsPerDay) -> DailyGoalProgress {
        let safeGoal = max(1, goal)
        let clampedDone = max(0, done)
        return DailyGoalProgress(
            done: clampedDone,
            goal: safeGoal,
            remaining: max(0, safeGoal - clampedDone),
            fraction: min(1, Double(clampedDone) / Double(safeGoal)),
            met: clampedDone >= safeGoal
        )
    }

    private static func clamp(_ n: Int, _ range: ClosedRange<Int>) -> Int {
        min(range.upperBound, max(range.lowerBound, n))
    }
}

/// A kind of training with a free daily limit. Ports `QuotaKind` (src/lib/dailyLimit.ts).
enum QuotaKind: String, Codable, CaseIterable, Sendable { case positions, openings, endgames }

/// Free players' daily limits. Ports src/lib/dailyLimit.ts: positions = the
/// plan's Train goal (`effectiveGoals`), openings = 3 on Casual else 5, endgames = 2; reset at
/// local midnight. Supporters have none.
enum DailyLimit {
    /// `GUEST_FREE_POSITIONS`: a guest account trains this many positions, then
    /// meets the sign-up wall (src/lib/dailyLimit.ts).
    static let guestFreePositions = 5

    /// `fixedDailyLimit(kind, level)` (positions come from the plan's Train goal).
    static func fixedDailyLimit(_ kind: QuotaKind, level: CommitmentLevel? = nil) -> Int? {
        switch kind {
        case .openings: return DailyGoal.openingsPerDay(for: level)
        case .endgames: return DailyGoal.playoutsPerDay
        case .positions: return nil
        }
    }

    /// `nextLocalMidnight(tz, now)`: when today's limits reset (unknown zone → UTC).
    /// Like the web, a DST-change day can be an hour off (only moves the countdown).
    static func nextLocalMidnight(tz: String, now: Date = Date()) -> Date {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: tz) ?? TimeZone(identifier: "UTC")!
        let c = cal.dateComponents([.hour, .minute, .second], from: now)
        let totalMs = (now.timeIntervalSince1970 * 1000).rounded()
        let msPart = totalMs - (totalMs / 1000).rounded(.down) * 1000
        let sinceMidnightMs = Double(((c.hour ?? 0) % 24 * 60 + (c.minute ?? 0)) * 60 + (c.second ?? 0)) * 1000 + msPart
        return Date(timeIntervalSince1970: (totalMs + 86_400_000 - sinceMidnightMs) / 1000)
    }

    /// `formatCountdown(ms)`: "4h 12m", "12m 05s", "45s".
    static func formatCountdown(ms: Double) -> String {
        let total = max(0, Int((ms / 1000).rounded(.up)))
        let h = total / 3600
        let m = (total % 3600) / 60
        let s = total % 60
        if h > 0 { return "\(h)h " + String(format: "%02dm", m) }
        if m > 0 { return "\(m)m " + String(format: "%02ds", s) }
        return "\(s)s"
    }

    static func formatCountdown(until resetsAt: Date, now: Date = Date()) -> String {
        formatCountdown(ms: resetsAt.timeIntervalSince(now) * 1000)
    }
}
