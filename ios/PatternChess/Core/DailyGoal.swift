import Foundation

/// Commitment level. Ports `CommitmentLevel` + `COMMITMENT_LABEL` + `COMMITMENT_TAGLINE` (src/lib/dailyGoal.ts).
enum CommitmentLevel: String, Codable, CaseIterable, Sendable {
    case casual, regular, serious, obsessed, custom

    /// `COMMITMENT_LABEL`.
    var label: String {
        switch self {
        case .casual: return "Consistent"
        case .regular: return "Improver"
        case .serious: return "Serious"
        case .obsessed: return "Prodigy"
        case .custom: return "Custom"
        }
    }

    /// `COMMITMENT_TAGLINE` (presets only; nil for custom).
    var tagline: String? {
        switch self {
        case .casual: return "About 5 minutes a day."
        case .regular: return "About 10 minutes a day."
        case .serious: return "About 15 minutes a day."
        case .obsessed: return "About 20 minutes a day."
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
    /// The player's own opening reviews and endgames a day (`daily_plan`); nil = the level's.
    var openings: Int? = nil
    var endgames: Int? = nil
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
        .serious: GoalNumbers(positionsPerDay: 15, gamesPerDay: 1),
        .obsessed: GoalNumbers(positionsPerDay: 20, gamesPerDay: 2),
    ]

    /// `COMMITMENT_PRESET_ORDER`.
    static let commitmentPresetOrder: [CommitmentLevel] = [.casual, .regular, .serious, .obsessed]

    /// `COMMITMENT_MINUTES`: minutes a day each plan stands for.
    static let commitmentMinutes: [CommitmentLevel: Int] = [.casual: 5, .regular: 10, .serious: 15, .obsessed: 20]

    /// `OPENINGS_BY_LEVEL`: opening reviews per day (capped by the drills you
    /// have). Custom gets Improver's.
    static let openingsByLevel: [CommitmentLevel: Int] = [.casual: 1, .regular: 3, .serious: 3, .obsessed: 5, .custom: 3]
    /// The default plan's (Improver's) opening reviews.
    static let openingsPerDay = 3

    /// `openingsPerDay(level)` (nil = the default plan).
    static func openingsPerDay(for level: CommitmentLevel?) -> Int {
        openingsByLevel[level ?? .regular] ?? openingsPerDay
    }
    /// `PLAYOUTS_BY_LEVEL`: endgame play-outs per day (capped by the endgames you have): 1 on Consistent, else 2.
    static let playoutsByLevel: [CommitmentLevel: Int] = [.casual: 1, .regular: 2, .serious: 2, .obsessed: 2, .custom: 2]
    /// The default plan's play-outs.
    static let playoutsPerDay = 2

    /// `playoutsPerDay(level)` (nil = the default plan).
    static func playoutsPerDay(for level: CommitmentLevel?) -> Int {
        playoutsByLevel[level ?? .regular] ?? playoutsPerDay
    }

    /// The plan's opening reviews / play-outs a day: the player's own number, else the level's.
    static func openingsPerDay(_ goals: DailyGoals) -> Int { goals.openings ?? openingsPerDay(for: goals.level) }
    static func playoutsPerDay(_ goals: DailyGoals) -> Int { goals.endgames ?? playoutsPerDay(for: goals.level) }

    /// The biggest free plan: what Prodigy asks for (`FREE_MAX_POSITIONS` / `_OPENINGS` / `_ENDGAMES`).
    static let freeMaxPositions = 20
    static let freeMaxOpenings = 5
    static let freeMaxEndgames = 2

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
            (.endgames, playoutsPerDay(for: level)),
        ]
        if gamesPerDay > 0 { parts.append((.games, gamesPerDay)) }
        return parts
    }

    /// `planSummary`: "10 blunders, 5 opening reviews, 2 endgames, 1 game".
    static func planSummary(positionsPerDay: Int, gamesPerDay: Int, level: CommitmentLevel? = nil) -> String {
        var parts = [
            plural(positionsPerDay, "blunder", "blunders"),
            plural(openingsPerDay(for: level), "opening review", "opening reviews"),
            plural(playoutsPerDay(for: level), "endgame", "endgames"),
        ]
        if gamesPerDay > 0 { parts.append(plural(gamesPerDay, "game", "games")) }
        return parts.joined(separator: ", ")
    }

    /// `planSummaryText`: the player's own counts, limited to the goals the plan shows (nil = all).
    static func planSummary(_ goals: DailyGoals, steps: [PlanStepId]? = nil) -> String {
        let parts: [(PlanStepId, Int, String, String)] = [
            (.train, goals.positionsPerDay, "blunder", "blunders"),
            (.openings, openingsPerDay(goals), "opening review", "opening reviews"),
            (.endgames, playoutsPerDay(goals), "endgame", "endgames"),
            (.play, goals.gamesPerDay, "game", "games"),
        ]
        return parts
            .filter { ($0.0 != .play || $0.1 > 0) && (steps?.contains($0.0) ?? true) }
            .map { plural($0.1, $0.2, $0.3) }
            .joined(separator: ", ")
    }

    /// `needsSupporter`: bigger than the free plan in any goal (every preset is free).
    static func needsSupporter(_ goals: DailyGoals) -> Bool {
        goals.positionsPerDay > freeMaxPositions
            || openingsPerDay(goals) > freeMaxOpenings
            || playoutsPerDay(goals) > freeMaxEndgames
    }

    /// `effectiveGoals`: the stored plan, or its free cap for a player without perks.
    static func effectiveGoals(_ goals: DailyGoals, isSupporter: Bool) -> DailyGoals {
        if isSupporter || !needsSupporter(goals) { return goals }
        var capped = goals
        capped.positionsPerDay = min(goals.positionsPerDay, freeMaxPositions)
        capped.openings = goals.openings.map { min($0, freeMaxOpenings) }
        capped.endgames = goals.endgames.map { min($0, freeMaxEndgames) }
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
    /// The openings and endgames counts come from the player's own plan (`daily_plan`).
    static func dailyGoalsFromJson(
        commitmentLevel: String?, dailyPositionsGoal: Int?, dailyGamesGoal: Int?, dailyPlan: PlanPrefs? = nil
    ) -> DailyGoals {
        let level = CommitmentLevel.parse(commitmentLevel) ?? defaultDailyGoals.level
        var goals = goalsFor(level)
        if let positions = dailyPositionsGoal, let games = dailyGamesGoal {
            goals = goalsFor(.custom, custom: GoalNumbers(positionsPerDay: positions, gamesPerDay: games))
            goals.level = level
        }
        goals.openings = dailyPlan?.openings
        goals.endgames = dailyPlan?.endgames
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

/// Free players' daily limits. Ports src/lib/dailyLimit.ts: the same for every
/// free player whatever their plan says (2026-12-20), reset at local midnight.
/// Supporters have none.
enum DailyLimit {
    /// `GUEST_FREE_POSITIONS`: a guest account trains this many positions, then
    /// meets the sign-up wall (src/lib/dailyLimit.ts).
    static let guestFreePositions = 5

    /// `FREE_DAILY_LIMIT`: 20 blunders, 5 openings, 2 endgames.
    static func free(_ kind: QuotaKind) -> Int {
        switch kind {
        case .positions: DailyGoal.freeMaxPositions
        case .openings: DailyGoal.freeMaxOpenings
        case .endgames: DailyGoal.freeMaxEndgames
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
