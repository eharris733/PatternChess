import Foundation

/// The SR fields every trainable item carries (blunders and endgame scenarios).
/// Ports `SrState` (src/state/drills/applyDrillResult.ts).
struct SrState: Codable, Equatable, Sendable {
    var cycleNumber: Int
    var timesCorrect: Int
    var timesAttempted: Int
    var lastDrillFailed: Bool
    var lastDrilledAt: Date?
    /// When the item is next due; nil = due now (never scheduled).
    var nextDrillAt: Date?

    init(
        cycleNumber: Int = 0,
        timesCorrect: Int = 0,
        timesAttempted: Int = 0,
        lastDrillFailed: Bool = false,
        lastDrilledAt: Date? = nil,
        nextDrillAt: Date? = nil
    ) {
        self.cycleNumber = cycleNumber
        self.timesCorrect = timesCorrect
        self.timesAttempted = timesAttempted
        self.lastDrillFailed = lastDrillFailed
        self.lastDrilledAt = lastDrilledAt
        self.nextDrillAt = nextDrillAt
    }
}

/// What one drill did to the ladder. Ports `SrOutcome` (applyDrillResult.ts).
struct SrOutcome: Equatable, Sendable {
    /// The item wasn't due yet and the drill left mastery alone (an early solve is practice).
    var practice: Bool
}

/// The patch `blunders.updateAfterDrill` takes: `{ id, patch }`. Ports the
/// payload of `updateBlunderAfterDrill` (src/services/db/blunders.ts).
struct BlunderDrillPatch: Codable, Equatable, Sendable {
    var cycleNumber: Int
    /// ISO UTC with ms.
    var lastDrilledAt: String
    /// ISO UTC with ms.
    var nextDrillAt: String
    var timesCorrect: Int
    var timesAttempted: Int
    var lastDrillFailed: Bool

    enum CodingKeys: String, CodingKey {
        case cycleNumber = "cycle_number"
        case lastDrilledAt = "last_drilled_at"
        case nextDrillAt = "next_drill_at"
        case timesCorrect = "times_correct"
        case timesAttempted = "times_attempted"
        case lastDrillFailed = "last_drill_failed"
    }
}

/// The full `blunders.updateAfterDrill` args.
struct BlunderUpdateAfterDrillArgs: Codable, Equatable, Sendable {
    var id: String
    var patch: BlunderDrillPatch
}

/// An endgame scenario's SR fields plus its play-out fields.
/// Ports the parts of `EndgameScenario` (src/models/endgameScenario.ts) that `applyScenarioResult` touches.
struct ScenarioSrState: Codable, Equatable, Sendable {
    var sr: SrState
    var status: ScenarioStatus
    var attempts: Int
    var lastPlayedAt: Date?
}

/// The patch `endgameScenarios.updateSr` takes: `{ id, patch }`. Ports the
/// payload of `updateEndgameScenarioSr` (src/services/db/endgameScenarios.ts).
struct EndgameScenarioSrPatch: Codable, Equatable, Sendable {
    var status: ScenarioStatus
    var attempts: Int
    var lastPlayedAt: String
    var cycleNumber: Int
    var timesCorrect: Int
    var timesAttempted: Int
    var lastDrillFailed: Bool
    var lastDrilledAt: String
    var nextDrillAt: String

    enum CodingKeys: String, CodingKey {
        case status
        case attempts
        case lastPlayedAt = "last_played_at"
        case cycleNumber = "cycle_number"
        case timesCorrect = "times_correct"
        case timesAttempted = "times_attempted"
        case lastDrillFailed = "last_drill_failed"
        case lastDrilledAt = "last_drilled_at"
        case nextDrillAt = "next_drill_at"
    }
}

/// The full `endgameScenarios.updateSr` args.
struct EndgameScenarioUpdateSrArgs: Codable, Equatable, Sendable {
    var id: String
    var patch: EndgameScenarioSrPatch
}

/// The spaced-repetition ladder. Ports src/models/blunder.ts (ladder + taxonomy)
/// and the pure part of src/state/drills/applyDrillResult.ts. Day arithmetic
/// uses the device calendar like JS `setDate(getDate() + n)` (wall-clock days,
/// DST-safe); pass `calendar` to pin it in tests.
enum SpacedRepetition {
    /// `SPACED_REPETITION_DAYS`: expanding ladder; index 0 = new / just failed.
    static let spacedRepetitionDays: [Int] = [1, 3, 5, 7]
    /// `MASTERED_REVIEW_DAYS`: maintenance interval once mastered.
    static let masteredReviewDays = 56
    /// Ladder length = the mastered cycle (4).
    static var ladderLength: Int { spacedRepetitionDays.count }
    /// `DUE_SLACK_MS` in `guardSrPatch` (functions/_shared/rpc/training.ts): the server counts a row due this early.
    static let serverDueSlack: TimeInterval = 10 * 60

    /// `intervalDaysForCycle(cycleNumber)`.
    static func intervalDaysForCycle(_ cycleNumber: Int) -> Int {
        if cycleNumber >= spacedRepetitionDays.count { return masteredReviewDays }
        return spacedRepetitionDays[max(0, cycleNumber)]
    }

    /// `nextIntervalDaysIfSolved`: days until the next review if this cycle is cleared now.
    static func nextIntervalDaysIfSolved(cycleNumber: Int) -> Int {
        intervalDaysForCycle(cycleNumber + 1)
    }

    /// `nextDrillDate`: (lastDrilledAt ?? createdAt) + the cycle's interval.
    static func nextDrillDate(
        cycleNumber: Int, lastDrilledAt: Date?, createdAt: Date, calendar: Calendar = .current
    ) -> Date {
        addingDays(intervalDaysForCycle(cycleNumber), to: lastDrilledAt ?? createdAt, calendar: calendar)
    }

    /// `scheduleFrom(now, cycleNumber)`.
    static func scheduleFrom(_ now: Date, cycleNumber: Int, calendar: Calendar = .current) -> Date {
        addingDays(intervalDaysForCycle(cycleNumber), to: now, calendar: calendar)
    }

    /// `recallRate`: correct / attempted (0 when never attempted).
    static func recallRate(timesCorrect: Int, timesAttempted: Int) -> Double {
        timesAttempted > 0 ? Double(timesCorrect) / Double(timesAttempted) : 0
    }

    /// `srBucket`: new · tryAgain · mastered · learning, in that precedence.
    static func srBucket(timesAttempted: Int, lastDrillFailed: Bool, cycleNumber: Int) -> SrBucket {
        if timesAttempted == 0 { return .new }
        if lastDrillFailed { return .tryAgain }
        if cycleNumber >= spacedRepetitionDays.count { return .mastered }
        return .learning
    }

    static func srBucket(_ s: SrState) -> SrBucket {
        srBucket(timesAttempted: s.timesAttempted, lastDrillFailed: s.lastDrillFailed, cycleNumber: s.cycleNumber)
    }

    /// `isMastered`: graduated the ladder with ≥80% recall (stricter than the `mastered` bucket).
    static func isMastered(cycleNumber: Int, timesCorrect: Int, timesAttempted: Int) -> Bool {
        if cycleNumber < spacedRepetitionDays.count { return false }
        if timesAttempted == 0 { return false }
        return Double(timesCorrect) / Double(timesAttempted) >= 0.8
    }

    static func isMastered(_ s: SrState) -> Bool {
        isMastered(cycleNumber: s.cycleNumber, timesCorrect: s.timesCorrect, timesAttempted: s.timesAttempted)
    }

    /// `isSrDue` / `isScenarioDue`: nil = never scheduled = due.
    static func isDue(nextDrillAt: Date?, now: Date = Date()) -> Bool {
        guard let next = nextDrillAt else { return true }
        return next <= now
    }

    /// `advanceSr`: the ladder step.
    /// - Only the session's first attempt moves the ladder; retries count attempts only.
    /// - Due item: a solve climbs one rung (capped at mastery), a miss resets to 0
    ///   and flags `lastDrillFailed`; either way `nextDrillAt` is rescheduled from now.
    /// - Not due yet: a solve only moves `lastDrilledAt` (practice); a first-attempt miss resets like any miss.
    @discardableResult
    static func advanceSr(
        _ item: inout SrState, success: Bool, isFirstAttempt: Bool, practice: Bool = false,
        now: Date = Date(), calendar: Calendar = .current
    ) -> SrOutcome {
        let early = isFirstAttempt && success && !isDue(nextDrillAt: item.nextDrillAt, now: now)
        item.lastDrilledAt = now
        // `practice`: the caller says this result never moves the ladder (a play-out with a take back).
        if early || practice { return SrOutcome(practice: true) }
        if success { item.timesCorrect += 1 }
        item.timesAttempted += 1
        if isFirstAttempt {
            if success {
                item.cycleNumber = min(item.cycleNumber + 1, spacedRepetitionDays.count)
                item.lastDrillFailed = false
            } else {
                item.cycleNumber = 0
                item.lastDrillFailed = true
            }
            item.nextDrillAt = scheduleFrom(now, cycleNumber: item.cycleNumber, calendar: calendar)
        }
        return SrOutcome(practice: false)
    }

    /// The `blunders.updateAfterDrill` patch for an item `advanceSr` just moved
    /// (`updateBlunderAfterDrill`): an unscheduled item falls back to
    /// `nextDrillDate`, whose base is the `lastDrilledAt` advanceSr just set.
    static func blunderDrillPatch(_ s: SrState, now: Date = Date(), calendar: Calendar = .current) -> BlunderDrillPatch {
        let next = s.nextDrillAt
            ?? nextDrillDate(cycleNumber: s.cycleNumber, lastDrilledAt: s.lastDrilledAt, createdAt: now, calendar: calendar)
        return BlunderDrillPatch(
            cycleNumber: s.cycleNumber,
            lastDrilledAt: ISODate.format(now),
            nextDrillAt: ISODate.format(next),
            timesCorrect: s.timesCorrect,
            timesAttempted: s.timesAttempted,
            lastDrillFailed: s.lastDrillFailed
        )
    }

    /// `applyDrillResult` without the network call: advances `state` in place and
    /// returns the outcome plus the patch to send to `blunders.updateAfterDrill`.
    static func applyDrillResult(
        _ state: inout SrState, success: Bool, isFirstAttempt: Bool, now: Date = Date(), calendar: Calendar = .current
    ) -> (outcome: SrOutcome, patch: BlunderDrillPatch) {
        let outcome = advanceSr(&state, success: success, isFirstAttempt: isFirstAttempt, now: now, calendar: calendar)
        return (outcome, blunderDrillPatch(state, now: now, calendar: calendar))
    }

    /// `applyScenarioResult` without the network call: the same ladder for
    /// /endgames play-outs, plus status (a pass is sticky) and attempts. Returns
    /// the patch for `endgameScenarios.updateSr`. A play-out won or held with a
    /// take back (`tookBack`) is practice: it never climbs the ladder and never
    /// counts as a pass; a miss counts like any miss.
    static func applyScenarioResult(
        _ scenario: inout ScenarioSrState, success: Bool, isFirstAttempt: Bool, tookBack: Bool = false,
        now: Date = Date(), calendar: Calendar = .current
    ) -> (outcome: SrOutcome, patch: EndgameScenarioSrPatch) {
        let practice = tookBack && success
        // Early play-outs are practice both ways: a miss before it's due never
        // resets the ladder either (the server drops such a write).
        let early = isFirstAttempt && !isDue(nextDrillAt: scenario.sr.nextDrillAt, now: now)
        let outcome = advanceSr(
            &scenario.sr, success: success, isFirstAttempt: isFirstAttempt, practice: practice || early, now: now, calendar: calendar
        )
        if !practice { scenario.status = success || scenario.status == .passed ? .passed : .failed }
        scenario.attempts += 1
        scenario.lastPlayedAt = scenario.sr.lastDrilledAt
        let s = scenario.sr
        let next = s.nextDrillAt
            ?? nextDrillDate(cycleNumber: s.cycleNumber, lastDrilledAt: s.lastDrilledAt, createdAt: now, calendar: calendar)
        let patch = EndgameScenarioSrPatch(
            status: scenario.status,
            attempts: scenario.attempts,
            lastPlayedAt: ISODate.format(scenario.lastPlayedAt ?? now),
            cycleNumber: s.cycleNumber,
            timesCorrect: s.timesCorrect,
            timesAttempted: s.timesAttempted,
            lastDrillFailed: s.lastDrillFailed,
            lastDrilledAt: ISODate.format(s.lastDrilledAt ?? now),
            nextDrillAt: ISODate.format(next)
        )
        return (outcome, patch)
    }

    /// The fields the server keeps from an SR patch (`guardSrPatch`, functions/_shared/rpc/training.ts):
    /// a not-due row that isn't a miss keeps only `last_drilled_at` (+ play-out fields), and a climb
    /// is capped at one rung above the stored cycle. Returns the cycle the server would write
    /// (nil = the ladder fields are dropped). Mirrors the server for checks; the client never needs to call it.
    static func serverGuardedCycle(
        storedCycle: Int?, storedNextDrillAt: Date?, patchCycle: Int, now: Date = Date()
    ) -> Int? {
        let stored = storedCycle ?? 0
        let due = storedNextDrillAt.map { $0 <= now.addingTimeInterval(serverDueSlack) } ?? true
        let isMiss = patchCycle == 0
        if !due && !isMiss { return nil }
        return patchCycle > stored + 1 ? stored + 1 : patchCycle
    }

    private static func addingDays(_ days: Int, to date: Date, calendar: Calendar) -> Date {
        calendar.date(byAdding: .day, value: days, to: date) ?? date.addingTimeInterval(TimeInterval(days) * 86_400)
    }
}
