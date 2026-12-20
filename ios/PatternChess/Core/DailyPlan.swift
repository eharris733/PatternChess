import Foundation

/// The plan's steps, in display (and "Next") order. Ports `PlanStepId` (src/hooks/useDailyPlan.ts).
enum PlanStepId: String, Codable, CaseIterable, Sendable { case lesson, train, openings, endgames, play }

/// A finished course day. Ports `DayDone` (src/lib/coursePacing.ts).
struct CourseDayDone: Codable, Equatable, Sendable {
    var day: Int
    /// The player's local date (`YYYY-MM-DD`) when they finished it.
    var localDate: String
}

/// Course day status. Ports `DayStatus` (src/lib/coursePacing.ts).
enum CourseDayStatus: String, Codable, Sendable { case done, open, locked }

/// Course pacing: lessons open in order with no waiting. Ports src/lib/coursePacing.ts.
enum CoursePacing {
    /// `FREE_COURSE_DAYS` (`freeDays` in src/generated/courses-catalog.json).
    static let freeCourseDays = 2

    /// `isSupporterDay`.
    static func isSupporterDay(_ day: Int) -> Bool { day > freeCourseDays }

    /// `dayStatuses(total, done)`.
    static func dayStatuses(total: Int, done: [CourseDayDone]) -> [CourseDayStatus] {
        let finished = Set(done.map(\.day))
        guard total >= 1 else { return [] }
        return (1...total).map { n in
            if finished.contains(n) { return .done }
            return n == 1 || finished.contains(n - 1) ? .open : .locked
        }
    }

    /// `nextDay(total, done)`: the first day not yet completed, or nil once finished.
    static func nextDay(total: Int, done: [CourseDayDone]) -> (day: Int, status: CourseDayStatus)? {
        let statuses = dayStatuses(total: total, done: done)
        guard let i = statuses.firstIndex(where: { $0 != .done }) else { return nil }
        return (i + 1, statuses[i])
    }

    /// `completedOn(done, today)`.
    static func completedOn(_ done: [CourseDayDone], today: String) -> Bool {
        done.contains { $0.localDate == today }
    }
}

/// The followed course, for the "Today's lesson" step.
struct PlanLessonInput: Equatable, Sendable {
    var courseSlug: String
    var courseTitle: String
    /// Day titles, day 1 first (`course.days[].title`).
    var dayTitles: [String]
    /// Finished days (`courses.progress` rows for this course).
    var done: [CourseDayDone]
    /// Where the player stopped inside a half-done lesson (`courses.progress.places`).
    var place: PlanLessonPlace? = nil
}

/// The place kept inside a half-done lesson. Ports `LessonPlace` (src/services/db/courses.ts).
struct PlanLessonPlace: Equatable, Sendable {
    var day: Int
    var found: Int
    var total: Int
}

/// Everything `useDailyPlan` reads, as plain counts. Pending flags = that query is still loading.
struct DailyPlanInput: Equatable, Sendable {
    /// `profile.dailyGoals` as stored.
    var storedGoals: DailyGoals = DailyGoal.defaultDailyGoals
    var isSupporter: Bool = false
    var supporterPending: Bool = false
    /// A guest account (anonymous, before sign-up): positions are capped at
    /// `DailyLimit.guestFreePositions` instead of the plan's goal.
    var guest: Bool = false
    /// A Lichess or Chess.com account is linked (`playTarget` non-nil).
    var hasPlayTarget: Bool = false
    /// The player's local date (`YYYY-MM-DD`).
    var today: String

    // Train
    /// First-attempt drills today, openings excluded (`useDrillsToday`).
    var drillsToday: Int = 0
    var drillsPending: Bool = false
    /// Due positions, openings excluded.
    var dueCount: Int = 0
    var duePending: Bool = false
    /// Upcoming (practice-ahead) positions, openings excluded; only read when nothing is due.
    var upcomingCount: Int = 0
    var upcomingPending: Bool = false

    // Openings
    /// Live opening drills in the plan: openings left out of it don't count (`planOpeningDrills`).
    var openingDrillCount: Int = 0
    /// Those whose `lastDrilledAt` falls on `today`.
    var openingsToday: Int = 0
    /// Every opening reviewed today, left-out ones included: what the free limit counts (nil = `openingsToday`).
    var openingsReviewedToday: Int? = nil
    /// Opening drills with `nextDrillAt <= now`.
    var openingsDue: Int = 0
    var openingsPending: Bool = false

    // Endgames
    /// Endgames to play: the player's own plus the practice endings.
    var scenarioCount: Int = 0
    /// Scenarios whose `lastPlayedAt` falls on `today`.
    var playoutsToday: Int = 0
    /// Scenarios due now (`isScenarioDue`).
    var playoutsDue: Int = 0
    var scenariosPending: Bool = false

    // Lesson (nil = no followed course, or no courses in this build)
    var lesson: PlanLessonInput? = nil
    var lessonPending: Bool = false

    // Play
    var gamesToday: Int = 0
    var gamesTodayPending: Bool = false

    /// The player's own goals and order (`profiles.daily_plan`); nil = the default plan.
    var prefs: PlanPrefs? = nil
    /// The onboarding focus picks (`onboarding_answers.focus`), first in the default order.
    var focus: [String]? = nil
    /// Today's plan was already done on this device (`PlanDoneLatch`): a
    /// finished goal never un-ticks. Saving "Change my plan" clears it.
    var doneLatched: Bool = false
}

/// One counted step of today's plan and whether it's done (`plan.steps` on the web).
struct PlanStepStatus: Equatable, Sendable {
    var id: PlanStepId
    var done: Bool
}

/// A free player's daily limit for one kind. Ports `QuotaState` (src/hooks/useDailyQuota.ts).
struct DailyQuotaState: Equatable, Sendable {
    /// Done today.
    var used: Int
    /// Today's free limit.
    var limit: Int
    /// A free player used it all: this kind is locked until local midnight.
    var locked: Bool
    /// Today's count (or the supporter status) is still loading.
    var pending: Bool
    /// What's left today; nil = unlimited (supporters).
    var remaining: Int?
}

/// Free players' limits from the plan's counts. Ports `useDailyQuota` (minus the reset timer;
/// use `DailyLimit.nextLocalMidnight` for `resetsAt`).
struct DailyQuota: Equatable, Sendable {
    var unlimited: Bool
    var ready: Bool
    var positions: DailyQuotaState
    var openings: DailyQuotaState
    var endgames: DailyQuotaState
    /// What today's plan still asks for, never more than the limit leaves (`planLeft`).
    var planLeftPositions: Int
    var planLeftOpenings: Int

    subscript(kind: QuotaKind) -> DailyQuotaState {
        switch kind {
        case .positions: return positions
        case .openings: return openings
        case .endgames: return endgames
        }
    }
}

/// How a plan row renders (`data-state` on the web, plus a skeleton while loading).
enum PlanStepState: String, Codable, Sendable { case open, done, idle, loading }

/// One row of "Today's workout" (`rowFor` in DailyHabitCard.tsx).
struct PlanStepRow: Equatable, Sendable {
    var id: PlanStepId
    var state: PlanStepState
    /// The lesson's line; the other goals say nothing beside their count.
    var detail: String?
    /// "3 of 12 moves": a lesson left halfway.
    var moves: String?
    var done: Int
    var goal: Int
    /// The free daily limit for this goal is used up before the goal is: show
    /// the reset countdown (the row still opens the daily-limit sheet).
    var limitLocked: Bool

    var complete: Bool { state == .done }
    /// "Blunders", "Openings", "Endgames", "Play" (`planRun.step.*`).
    var label: String { PlanCopy.stepLabel(id) }
    /// "Fix 10 blunders", "Review 3 openings": the whole goal in words (the onboarding results).
    var title: String {
        switch id {
        case .train: PlanCopy.trainTitle(goal)
        case .openings: PlanCopy.openingsTitle(goal)
        case .endgames: PlanCopy.endgamesTitle(goal)
        case .play: PlanCopy.playTitle(goal)
        case .lesson: PlanCopy.stepLabel(.lesson)
        }
    }
    /// The right side: "3 of 10", "Done" once finished, "None yet" with nothing to train.
    var countText: String {
        switch state {
        case .done: PlanCopy.stepDone
        case .idle: PlanCopy.noneYet
        case .open: PlanCopy.countOf(done: min(done, goal), goal: goal)
        case .loading: ""
        }
    }
}

/// Today's plan. Ports the return of `useDailyPlan` (src/hooks/useDailyPlan.ts) plus the rows `DailyHabitCard` renders.
struct DailyPlan: Equatable, Sendable {
    var goals: DailyGoals
    var today: String
    var showPlay: Bool
    // Train
    var drillsPending: Bool
    var drillsToday: Int
    var dueCount: Int
    var upcomingCount: Int
    var trainPending: Bool
    var trainIdle: Bool
    var trainDone: Bool
    var practiceNext: Bool
    // Openings
    var openingsPending: Bool
    var openingsToday: Int
    /// Every opening reviewed today, left-out ones included (the free limit's count).
    var openingsReviewedToday: Int
    var openingsDue: Int
    var openingsGoal: Int
    var openingsIdle: Bool
    var openingsDone: Bool
    // Endgames
    var scenariosPending: Bool
    var playoutsToday: Int
    var playoutsDue: Int
    var endgamesGoal: Int
    var endgamesIdle: Bool
    var endgamesDone: Bool
    // Lesson
    var lessonPending: Bool
    var lessonDoneToday: Bool
    var lessonNextDay: Int?
    var lessonNextOpen: Bool
    var showLesson: Bool
    /// Left halfway: how far the next lesson is.
    var lessonPlace: PlanLessonPlace?
    /// `/courses/<slug>/<day>`.
    var lessonTarget: String?
    // Play
    var gamesToday: Int
    var gamesTodayPending: Bool
    // Summary
    /// Every goal on the card, in the player's order (idle ones included).
    var shown: [PlanStepId]
    var restPending: Bool
    var stepsDone: Int
    var stepsTotal: Int
    /// Anything the verdict depends on is still loading.
    var pending: Bool
    var allDone: Bool
    /// The first unfinished counted step (nil while loading or when all are done).
    var nextStep: PlanStepId?
    /// The counted steps in plan order, each with its done flag (the checklist,
    /// the hand-off and the done summary).
    var steps: [PlanStepStatus]
    /// Every unfinished counted step, in plan order.
    var unfinished: [PlanStepId]
    /// Done by today's counts alone (the latch aside): what `PlanDoneLatch` records.
    var computedDone: Bool
    /// Free players' limits from the same counts.
    var quota: DailyQuota
    /// The card rows in the player's order (lesson only while shown; play only when `showPlay`).
    var rows: [PlanStepRow]

    /// Anything done today: the button picks the workout up again.
    var started: Bool { rows.contains { $0.state != .loading && $0.done > 0 } }

    /// The one button: "Continue: openings" once anything is done today, else "Start openings".
    func startLabel(_ step: PlanStepId) -> String {
        started && step != .play ? PlanCopy.continueStep(step) : PlanCopy.go(step)
    }
}

/// The plan card's English copy (src/i18n/en.json `plan.*` / `common.*`).
/// Plurals follow the catalog rule: `_one` only for exactly 1 (0 reads plural).
enum PlanCopy {
    static let title = "Today's workout"
    static let today = "today"
    static let queueClear = "Queue clear: practice ahead"
    static let noneYet = "None yet"
    static let planDone = "Plan done"
    static let allDone = "Plan done. Keep going?"
    static let keepGoing = "Keep going"
    static let practiceAhead = "Practice ahead"
    static let practice = "Practice"
    static let lessonTitle = "Today's lesson"
    static let lessonNextLesson = "Next lesson"
    static let lessonStart = "Start"
    static let openingsIdleTitle = "Review openings"
    static let endgamesIdleTitle = "Play endgames"
    static let playChecking = "Checking for new games…"
    static let playCheck = "Check for new games"
    static let nextAchievement = "Next achievement"
    static let yourPath = "Your path"
    // common.* / nav.*
    static let train = "Train"
    static let review = "Review"
    static let play = "Play"
    static let next = "Next"
    static let openings = "Openings"
    static let endgames = "Endgames"

    private static func plural(_ count: Int, one: String, other: String) -> String {
        (count == 1 ? one : other).replacingOccurrences(of: "{count}", with: "\(count)")
    }

    static func inQueue(_ count: Int) -> String { "\(count) in queue" }
    /// `plan.countOf`: "3 of 10".
    static func countOf(done: Int, goal: Int) -> String { "\(done) of \(goal)" }
    /// `plan.continue`: "Continue: openings".
    static func continueStep(_ id: PlanStepId) -> String { "Continue: \(stepLabel(id).lowercased())" }
    static func trainTitle(_ count: Int) -> String {
        plural(count, one: "Fix {count} blunder", other: "Fix {count} blunders")
    }
    static func openingsTitle(_ count: Int) -> String {
        plural(count, one: "Review {count} opening", other: "Review {count} openings")
    }
    static func endgamesTitle(_ count: Int) -> String {
        plural(count, one: "Play {count} endgame", other: "Play {count} endgames")
    }
    static func playTitle(_ count: Int) -> String {
        plural(count, one: "Play {count} game", other: "Play {count} games")
    }
    static func nextUnlock(_ count: Int) -> String {
        plural(count, one: "Next unlock in {count} position", other: "Next unlock in {count} positions")
    }
    static func playVs(_ name: String) -> String { "Next: \(name)." }

    // The checklist and the hand-off (`planRun.*`, 2026-12-16).
    static let nextTag = "Next"
    static let stepDone = "Done"
    static let stayHere = "Stay here"
    /// `planRun.step.*`.
    static func stepLabel(_ id: PlanStepId) -> String {
        switch id {
        case .lesson: "Today's lesson"
        case .train: "Blunders"
        case .openings: "Openings"
        case .endgames: "Endgames"
        case .play: "Play"
        }
    }
    /// `planRun.go.*`: the one Start button.
    static func go(_ id: PlanStepId) -> String {
        switch id {
        case .lesson: "Start today's lesson"
        case .train: "Start blunders"
        case .openings: "Start openings"
        case .endgames: "Start endgames"
        case .play: "Play a game"
        }
    }
    /// `planRun.nextTitle`: "Next: Openings".
    static func nextTitle(_ id: PlanStepId) -> String { "Next: \(stepLabel(id))" }

    // The plan-done summary (`plan.doneLine`, `newToday.*`).
    static let doneLine = "Today's workout is done"
    /// `train.complete.planDone`: the headline of the session that finished it.
    static let completeHeadline = "Today's workout: done"
    static let details = "Details"
    static let hide = "Hide"
    static let newTodayTitle = "New today"
    static let newTodayAchievement = "Achievement"
    static func streakDays(_ count: Int) -> String { plural(count, one: "{count} day", other: "{count} days") }
    static func tomorrow(_ summary: String) -> String { "Tomorrow: \(summary)." }
    static func pathPill(_ count: Int) -> String {
        plural(count, one: "{count} position trained", other: "{count} positions trained")
    }
    /// `newToday.pathLine`.
    static func pathLine(_ count: Int) -> String { "\(pathPill(count)). A new reward is waiting on your path." }
    static func rankPill(_ rank: Int) -> String { "#\(rank) this week" }
    static func rankLine(_ rank: Int) -> String { "#\(rank) this week for blunders solved." }
    static let yourStats = "Your stats"
    static func lessonDone(course: String) -> String { "\(course): done for today" }
    static func lessonNext(course: String, day: Int, lesson: String) -> String { "\(course) · Day \(day): \(lesson)" }
    /// `plan.lesson.moves`.
    static func lessonMoves(found: Int, total: Int) -> String { "\(found) of \(total) moves" }
    static let removeCourse = "Remove the course from my plan"
}

/// Today's plan rules. Ports `useDailyPlan` (src/hooks/useDailyPlan.ts), the rows of
/// `DailyHabitCard` (src/components/insights/DailyHabitCard.tsx) and `useDailyQuota`.
/// The goals, their order and their size are the player's own (`PlanPrefs`);
/// every one, Play included, can be done at any time. A goal with no material
/// at all is idle and never blocks the plan.
enum DailyPlanner {
    /// `playTarget(lichess, chesscom)`: where Play sends you (Lichess first).
    static func playTarget(lichess: String?, chesscom: String?) -> (platform: String, href: String)? {
        if let l = lichess, !l.isEmpty { return ("lichess", "https://lichess.org/") }
        if let c = chesscom, !c.isEmpty { return ("chesscom", "https://www.chess.com/play/online") }
        return nil
    }

    /// `stepAfter` (src/hooks/usePlanStepStart.ts): the step to offer after a
    /// session of `current`. The same step again while it still needs more,
    /// else the first unfinished one; nil while loading or once all are done.
    static func stepAfter(_ plan: DailyPlan, current: PlanStepId?, currentDone: Bool = false) -> PlanStepId? {
        if plan.pending { return nil }
        if let current, !currentDone, plan.unfinished.contains(current) { return current }
        return plan.unfinished.first { $0 != current }
    }

    static func compute(_ input: DailyPlanInput) -> DailyPlan {
        // A lapsed supporter's goal past 20 reads as its free cap.
        let goals = input.supporterPending
            ? input.storedGoals
            : DailyGoal.effectiveGoals(input.storedGoals, isSupporter: input.isSupporter)
        // Play happens in the app too (the bot ladder), so the step shows for
        // everyone with a games goal; bot games count like synced ones.
        let showPlay = goals.gamesPerDay > 0 && !PlanPrefs.stepRemoved(input.prefs, .play)

        // Train
        let dueCount = input.dueCount
        let upcomingCount = input.upcomingCount
        let trainPending = input.duePending || (dueCount == 0 && input.upcomingPending)
        let trainIdle = !trainPending && dueCount == 0 && upcomingCount == 0
        let trainDone = input.drillsToday >= goals.positionsPerDay
        let practiceNext = dueCount == 0 && upcomingCount > 0

        // Openings
        let openingsGoal = min(DailyGoal.openingsPerDay(goals), input.openingDrillCount)
        let openingsReviewed = input.openingsReviewedToday ?? input.openingsToday
        let openingsIdle = !input.openingsPending && input.openingDrillCount == 0
        let openingsDone = input.openingsToday >= openingsGoal

        // Endgames
        let endgamesGoal = min(DailyGoal.playoutsPerDay(goals), input.scenarioCount)
        let endgamesIdle = !input.scenariosPending && input.scenarioCount == 0
        let endgamesDone = input.playoutsToday >= endgamesGoal

        // Lesson
        let lesson = input.lesson
        let lessonDays = lesson?.done ?? []
        let lessonDoneToday = CoursePacing.completedOn(lessonDays, today: input.today)
        let lessonNext = lesson.flatMap { CoursePacing.nextDay(total: $0.dayTitles.count, done: lessonDays) }
        let lessonNextOpen = lessonNext.map {
            $0.status == .open && !(CoursePacing.isSupporterDay($0.day) && !input.isSupporter)
        } ?? false
        let showLesson = lesson != nil && (lessonDoneToday || lessonNextOpen)
        let lessonPlace = lesson?.place.flatMap { $0.day == lessonNext?.day && $0.found > 0 ? $0 : nil }
        let lastDoneDay = lessonDays.reduce(0) { max($0, $1.day) }
        let lessonTarget = lesson.map { course -> String in
            let day = lessonNextOpen && lessonNext != nil ? lessonNext!.day : max(1, lastDoneDay)
            return "/courses/\(course.courseSlug)/\(day)"
        }

        // Play
        let gamesPending = showPlay && input.gamesTodayPending
        let playDone = input.gamesToday >= goals.gamesPerDay
        let restPending = trainPending || input.openingsPending || input.scenariosPending || input.lessonPending

        // The goals as the player ordered them, and the counted ones (a goal
        // with no material yet is idle: shown, never counted).
        let shown = PlanPrefs.planOrder(input.prefs, focus: input.focus).filter {
            $0 == .lesson ? showLesson : $0 == .play ? showPlay : true
        }
        func status(_ id: PlanStepId) -> (done: Bool, idle: Bool) {
            switch id {
            case .train: (trainDone, trainIdle && !trainDone)
            case .openings: (openingsDone, openingsIdle)
            case .endgames: (endgamesDone, endgamesIdle)
            case .lesson: (lessonDoneToday, false)
            case .play: (playDone, false)
            }
        }
        var counted = shown.filter { !status($0).idle }.map { PlanStepStatus(id: $0, done: status($0).done) }
        let pending = input.drillsPending || restPending || gamesPending
        let computedDone = !pending && !counted.isEmpty && counted.allSatisfy(\.done)
        // Once done today, it stays done.
        let latched = !pending && input.doneLatched
        if latched { for i in counted.indices { counted[i].done = true } }
        let stepsTotal = counted.count
        let stepsDone = counted.filter(\.done).count
        let allDone = computedDone || latched
        let nextStep = pending ? nil : counted.first(where: { !$0.done })?.id
        let unfinished = counted.filter { !$0.done }.map(\.id)

        let quota = dailyQuota(
            drillsToday: input.drillsToday, drillsPending: input.drillsPending,
            openingsReviewed: openingsReviewed, openingsPending: input.openingsPending,
            playoutsToday: input.playoutsToday, scenariosPending: input.scenariosPending,
            isSupporter: input.isSupporter, supporterPending: input.supporterPending,
            goals: goals, guest: input.guest
        )

        // --- Rows (DailyHabitCard) ---
        let lessonDetail: String? = lesson.flatMap { course in
            if lessonDoneToday { return PlanCopy.lessonDone(course: course.courseTitle) }
            return lessonNext.map { next in
                let title = next.day - 1 < course.dayTitles.count ? course.dayTitles[next.day - 1] : ""
                return PlanCopy.lessonNext(course: course.courseTitle, day: next.day, lesson: title)
            }
        }
        let rows: [PlanStepRow] = shown.compactMap { id in
            switch id {
            case .train:
                return row(id, done: input.drillsToday, goal: goals.positionsPerDay, pending: trainPending,
                           idle: trainIdle && input.drillsToday == 0, quota: quota.positions)
            case .openings:
                return row(id, done: input.openingsToday, goal: openingsGoal, pending: input.openingsPending,
                           idle: openingsIdle, quota: quota.openings)
            case .endgames:
                return row(id, done: input.playoutsToday, goal: endgamesGoal, pending: input.scenariosPending,
                           idle: endgamesIdle, quota: quota.endgames)
            case .lesson:
                if input.lessonPending { return nil }
                var r = row(id, done: lessonDoneToday ? 1 : 0, goal: 1)
                r.detail = lessonDetail
                r.moves = lessonDoneToday ? nil : lessonPlace.map { PlanCopy.lessonMoves(found: $0.found, total: $0.total) }
                return r
            case .play:
                return row(id, done: input.gamesToday, goal: goals.gamesPerDay, pending: input.gamesTodayPending)
            }
        }

        return DailyPlan(
            goals: goals, today: input.today, showPlay: showPlay,
            drillsPending: input.drillsPending, drillsToday: input.drillsToday,
            dueCount: dueCount, upcomingCount: upcomingCount,
            trainPending: trainPending, trainIdle: trainIdle, trainDone: trainDone, practiceNext: practiceNext,
            openingsPending: input.openingsPending, openingsToday: input.openingsToday,
            openingsReviewedToday: openingsReviewed, openingsDue: input.openingsDue,
            openingsGoal: openingsGoal, openingsIdle: openingsIdle, openingsDone: openingsDone,
            scenariosPending: input.scenariosPending, playoutsToday: input.playoutsToday, playoutsDue: input.playoutsDue,
            endgamesGoal: endgamesGoal, endgamesIdle: endgamesIdle, endgamesDone: endgamesDone,
            lessonPending: input.lessonPending, lessonDoneToday: lessonDoneToday, lessonNextDay: lessonNext?.day,
            lessonNextOpen: lessonNextOpen, showLesson: showLesson, lessonPlace: lessonPlace, lessonTarget: lessonTarget,
            gamesToday: input.gamesToday, gamesTodayPending: input.gamesTodayPending,
            shown: shown, restPending: restPending, stepsDone: stepsDone, stepsTotal: stepsTotal,
            pending: pending, allDone: allDone, nextStep: nextStep,
            steps: counted, unfinished: unfinished, computedDone: computedDone,
            quota: quota, rows: rows
        )
    }

    /// `useDailyQuota`'s rule: the same limits for every free player; supporters
    /// (and anything still loading) are never locked.
    static func dailyQuota(
        drillsToday: Int, drillsPending: Bool,
        openingsReviewed: Int, openingsPending: Bool,
        playoutsToday: Int, scenariosPending: Bool,
        isSupporter: Bool, supporterPending: Bool, goals: DailyGoals, guest: Bool = false
    ) -> DailyQuota {
        let unlimited = !guest && isSupporter
        let ready = !supporterPending
        func state(_ used: Int, _ limit: Int, _ countPending: Bool) -> DailyQuotaState {
            DailyQuotaState(
                used: used,
                limit: limit,
                locked: ready && !unlimited && !countPending && used >= limit,
                pending: !ready || (!unlimited && countPending),
                remaining: unlimited ? nil : max(0, limit - used)
            )
        }
        func left(_ goal: Int, _ used: Int, _ q: DailyQuotaState) -> Int {
            min(max(0, goal - used), q.remaining ?? .max)
        }
        let positions = state(drillsToday, guest ? DailyLimit.guestFreePositions : DailyLimit.free(.positions), drillsPending)
        let openings = state(openingsReviewed, DailyLimit.free(.openings), openingsPending)
        return DailyQuota(
            unlimited: unlimited,
            ready: ready,
            positions: positions,
            openings: openings,
            endgames: state(playoutsToday, DailyLimit.free(.endgames), scenariosPending),
            planLeftPositions: guest ? (positions.remaining ?? 0) : left(goals.positionsPerDay, drillsToday, positions),
            planLeftOpenings: left(DailyGoal.openingsPerDay(goals), openingsReviewed, openings)
        )
    }

    private static func row(
        _ id: PlanStepId, done: Int, goal: Int, pending: Bool = false, idle: Bool = false, quota: DailyQuotaState? = nil
    ) -> PlanStepRow {
        let complete = !idle && done >= goal
        return PlanStepRow(
            id: id, state: pending ? .loading : complete ? .done : idle ? .idle : .open,
            detail: nil, moves: nil, done: done, goal: goal,
            limitLocked: !complete && (quota?.locked ?? false)
        )
    }
}

/// Once today's plan is done it stays done for the day on this device (a
/// finished goal never un-ticks because a drill was retired). Saving "Change
/// my plan" clears it: changes count from today. Ports the `pc:plan-done-on:<uid>` latch in src/hooks/useDailyPlan.ts.
enum PlanDoneLatch {
    static func key(_ uid: String) -> String { "pc:plan-done-on:\(uid)" }

    static func isLatched(uid: String?, today: String, defaults: UserDefaults = .standard) -> Bool {
        guard let uid else { return false }
        return defaults.string(forKey: key(uid)) == today
    }

    static func record(uid: String?, today: String, defaults: UserDefaults = .standard) {
        guard let uid, defaults.string(forKey: key(uid)) != today else { return }
        defaults.set(today, forKey: key(uid))
    }

    /// `clearPlanDone`.
    static func clear(uid: String?, defaults: UserDefaults = .standard) {
        guard let uid else { return }
        defaults.removeObject(forKey: key(uid))
    }
}
