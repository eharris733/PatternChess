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
    /// Live opening drills (`useDrillsOfKind('opening')`).
    var openingDrillCount: Int = 0
    /// Opening drills whose `lastDrilledAt` falls on `today`.
    var openingsToday: Int = 0
    /// Opening drills with `nextDrillAt <= now`.
    var openingsDue: Int = 0
    var openingsPending: Bool = false

    // Endgames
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
    /// A sync is running (the Play detail reads "Checking for new games…").
    var syncing: Bool = false
    /// The next villain on the bot ladder ("Next: Pawnguin.").
    var nextVillain: String? = nil

    /// The onboarding focus picks (`onboarding_answers.focus`): Endgames before
    /// Openings when Endgames was picked first (`middleStepOrder`).
    var focus: [String]? = nil
    /// Today's plan was already done on this device (`PlanDoneLatch`): it stays
    /// done, so "Change my plan" starts tomorrow and never un-ticks today.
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

    subscript(kind: QuotaKind) -> DailyQuotaState {
        switch kind {
        case .positions: return positions
        case .openings: return openings
        case .endgames: return endgames
        }
    }
}

/// How a plan row renders (`data-state` on the web, plus a skeleton while loading).
enum PlanStepState: String, Codable, Sendable { case open, done, idle, locked, loading }

/// One row of the plan card, with the web card's English copy. Ports `PlanStep`'s props in DailyHabitCard.tsx.
struct PlanStepRow: Equatable, Sendable {
    var id: PlanStepId
    var state: PlanStepState
    var title: String
    /// The queue line ("N in queue", "Queue clear: practice ahead", "None yet", …); nil = none.
    var detail: String?
    var done: Int
    var goal: Int
    /// "3/10" (min(done, goal)/goal), shown above `PlanCopy.today`; nil when idle or loading.
    var count: String?
    var action: String
    /// Shorter action for narrow widths ("Practice" for "Practice ahead", "Next" for "Next lesson").
    var actionShort: String?
    /// The free daily limit for this step is used up: show the reset countdown, lock the button
    /// (still tappable: it opens the daily-limit sheet).
    var limitLocked: Bool
    /// Play only: link out to the platform instead of an in-app action.
    var isExternalLink: Bool

    var complete: Bool { state == .done }
    /// The checklist name: "Blunders", "Openings", "Endgames", "Play" (`planRun.step.*`).
    var label: String { PlanCopy.stepLabel(id) }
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
    /// `/courses/<slug>/<day>`.
    var lessonTarget: String?
    // Play
    var gamesToday: Int
    var gamesTodayPending: Bool
    var playLocked: Bool
    // Summary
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
    /// The card rows in display order (lesson only while shown; play only when `showPlay`).
    var rows: [PlanStepRow]

    /// Header right side: "Plan done" or "N/M done" (nil while `restPending`: skeleton).
    var progressText: String? {
        if restPending { return nil }
        return allDone ? PlanCopy.planDone : PlanCopy.progress(done: stepsDone, total: stepsTotal)
    }

    /// The footer button when `allDone`: "Practice ahead" or "Keep going".
    var keepGoingAction: String { practiceNext ? PlanCopy.practiceAhead : PlanCopy.keepGoing }
}

/// The plan card's English copy (src/i18n/en.json `plan.*` / `common.*`).
/// Plurals follow the catalog rule: `_one` only for exactly 1 (0 reads plural).
enum PlanCopy {
    static let title = "Today's plan"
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
    static let playLocked = "Unlocks when your plan is done."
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
    static func progress(done: Int, total: Int) -> String { "\(done)/\(total) done" }
    static func lockedSuffix(_ action: String) -> String { "\(action) (locked)" }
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
    /// `plan.titleLevel`: "Today's plan · Improver".
    static func titleLevel(_ level: CommitmentLevel) -> String { "Today's plan · \(level.label)" }
    /// A row's count beside its goal: "3/10 today".
    static func countToday(done: Int, goal: Int) -> String { "\(min(done, goal))/\(goal) \(today)" }

    // The plan-done summary (`plan.doneLine`, `newToday.*`).
    static let doneLine = "Today's plan is done"
    static let details = "Details"
    static let hide = "Hide"
    static let newTodayTitle = "New today"
    static let newTodayAchievement = "Achievement"
    static func streakDays(_ count: Int) -> String { plural(count, one: "{count} day", other: "{count} days") }
    static func tomorrow(_ summary: String) -> String { "Tomorrow: \(summary)." }
    static func pathPill(_ count: Int) -> String {
        plural(count, one: "{count} position trained", other: "{count} positions trained")
    }
    static func rankPill(_ rank: Int) -> String { "#\(rank) this week" }
    static func rankLine(_ rank: Int) -> String { "#\(rank) this week for blunders solved." }
    static let yourStats = "Your stats"
    static func lessonDone(course: String) -> String { "\(course): done for today" }
    static func lessonNext(course: String, day: Int, lesson: String) -> String { "\(course) · Day \(day): \(lesson)" }
}

/// Today's plan rules. Ports `useDailyPlan` (src/hooks/useDailyPlan.ts), the rows of
/// `DailyHabitCard` (src/components/insights/DailyHabitCard.tsx) and `useDailyQuota`.
/// A step with no material at all is idle and never blocks Play or the plan.
enum DailyPlanner {
    /// `playTarget(lichess, chesscom)`: where Play sends you (Lichess first).
    static func playTarget(lichess: String?, chesscom: String?) -> (platform: String, href: String)? {
        if let l = lichess, !l.isEmpty { return ("lichess", "https://lichess.org/") }
        if let c = chesscom, !c.isEmpty { return ("chesscom", "https://www.chess.com/play/online") }
        return nil
    }

    /// `middleStepOrder` (src/lib/planBuild.ts): the steps after Blunders follow
    /// the onboarding focus picks. Endgames comes first when it was picked first
    /// (or alone); other picks choose the course, never the order.
    static func middleStepOrder(_ focus: [String]?) -> [PlanStepId] {
        let list = focus ?? []
        let o = list.firstIndex(of: "openings")
        if let e = list.firstIndex(of: "endgames"), o.map({ e < $0 }) ?? true { return [.endgames, .openings] }
        return [.openings, .endgames]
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
        let showPlay = goals.gamesPerDay > 0

        // Train
        let dueCount = input.dueCount
        let upcomingCount = input.upcomingCount
        let trainPending = input.duePending || (dueCount == 0 && input.upcomingPending)
        let trainIdle = !trainPending && dueCount == 0 && upcomingCount == 0
        let trainDone = input.drillsToday >= goals.positionsPerDay
        let practiceNext = dueCount == 0 && upcomingCount > 0

        // Openings
        let openingsGoal = min(DailyGoal.openingsPerDay(for: goals.level), input.openingDrillCount)
        let openingsIdle = !input.openingsPending && input.openingDrillCount == 0
        let openingsDone = input.openingsToday >= openingsGoal

        // Endgames
        let endgamesGoal = min(DailyGoal.playoutsPerDay(for: goals.level), input.scenarioCount)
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
        let lastDoneDay = lessonDays.reduce(0) { max($0, $1.day) }
        let lessonTarget = lesson.map { course -> String in
            let day = lessonNextOpen && lessonNext != nil ? lessonNext!.day : max(1, lastDoneDay)
            return "/courses/\(course.courseSlug)/\(day)"
        }

        // Play
        let gamesPending = showPlay && input.gamesTodayPending
        let playDone = input.gamesToday >= goals.gamesPerDay
        let restPending = trainPending || input.openingsPending || input.scenariosPending || input.lessonPending
        let restDone = !restPending
            && (lessonDoneToday || !showLesson)
            && (trainDone || trainIdle)
            && (openingsDone || openingsIdle)
            && (endgamesDone || endgamesIdle)
        let playLocked = !restDone

        let middle = middleStepOrder(input.focus)
        var counted: [PlanStepStatus] = []
        if showLesson { counted.append(.init(id: .lesson, done: lessonDoneToday)) }
        if !(trainIdle && !trainDone) { counted.append(.init(id: .train, done: trainDone)) }
        for id in middle {
            if id == .openings, !openingsIdle { counted.append(.init(id: .openings, done: openingsDone)) }
            if id == .endgames, !endgamesIdle { counted.append(.init(id: .endgames, done: endgamesDone)) }
        }
        if showPlay { counted.append(.init(id: .play, done: playDone)) }
        let pending = input.drillsPending || restPending || gamesPending
        let computedDone = !pending && counted.allSatisfy(\.done)
        // Once done today, it stays done (a bigger plan starts tomorrow).
        let latched = !pending && input.doneLatched
        if latched { for i in counted.indices { counted[i].done = true } }
        let stepsTotal = counted.count
        let stepsDone = counted.filter(\.done).count
        let allDone = computedDone || latched
        let nextStep = pending ? nil : counted.first(where: { !$0.done })?.id
        let unfinished = counted.filter { !$0.done }.map(\.id)

        let quota = dailyQuota(
            drillsToday: input.drillsToday, drillsPending: input.drillsPending,
            positionsGoal: goals.positionsPerDay,
            openingsToday: input.openingsToday, openingsPending: input.openingsPending,
            openingsLimit: DailyGoal.openingsPerDay(for: goals.level),
            playoutsLimit: DailyGoal.playoutsPerDay(for: goals.level),
            playoutsToday: input.playoutsToday, scenariosPending: input.scenariosPending,
            isSupporter: input.isSupporter, supporterPending: input.supporterPending,
            guest: input.guest
        )

        // --- Rows (DailyHabitCard) ---
        var rows: [PlanStepRow] = []
        if input.lessonPending {
            rows.append(loadingRow(.lesson))
        } else if showLesson, let course = lesson {
            let detail: String? = lessonDoneToday
                ? PlanCopy.lessonDone(course: course.courseTitle)
                : lessonNext.map { next in
                    let title = next.day - 1 < course.dayTitles.count ? course.dayTitles[next.day - 1] : ""
                    return PlanCopy.lessonNext(course: course.courseTitle, day: next.day, lesson: title)
                }
            rows.append(row(
                .lesson, title: PlanCopy.lessonTitle, detail: detail,
                done: lessonDoneToday ? 1 : 0, goal: 1,
                action: lessonDoneToday ? (lessonNextOpen ? PlanCopy.lessonNextLesson : PlanCopy.review) : PlanCopy.lessonStart,
                actionShort: lessonDoneToday && lessonNextOpen ? PlanCopy.next : nil
            ))
        }

        let trainDetail: String? = trainPending
            ? nil
            : dueCount > 0 ? PlanCopy.inQueue(dueCount) : upcomingCount > 0 ? PlanCopy.queueClear : PlanCopy.noneYet
        rows.append(row(
            .train, title: PlanCopy.trainTitle(goals.positionsPerDay), detail: trainDetail,
            done: input.drillsToday, goal: goals.positionsPerDay,
            idle: trainIdle && input.drillsToday == 0,
            limitLocked: quota.positions.locked,
            action: practiceNext ? PlanCopy.practiceAhead : PlanCopy.train,
            actionShort: practiceNext ? PlanCopy.practice : nil
        ))

        var openingsRows: [PlanStepRow] = []
        var endgamesRows: [PlanStepRow] = []
        if input.openingsPending {
            openingsRows.append(loadingRow(.openings))
        } else if openingsIdle {
            openingsRows.append(row(
                .openings, title: PlanCopy.openingsIdleTitle, detail: PlanCopy.noneYet,
                done: 0, goal: 0, idle: true, action: PlanCopy.openings
            ))
        } else {
            openingsRows.append(row(
                .openings, title: PlanCopy.openingsTitle(openingsGoal),
                detail: input.openingsDue > 0 ? PlanCopy.inQueue(input.openingsDue) : PlanCopy.queueClear,
                done: input.openingsToday, goal: openingsGoal,
                limitLocked: quota.openings.locked,
                action: input.openingsDue > 0 ? PlanCopy.review : PlanCopy.practice
            ))
        }

        if input.scenariosPending {
            endgamesRows.append(loadingRow(.endgames))
        } else if endgamesIdle {
            endgamesRows.append(row(
                .endgames, title: PlanCopy.endgamesIdleTitle, detail: PlanCopy.noneYet,
                done: 0, goal: 0, idle: true, action: PlanCopy.endgames
            ))
        } else {
            endgamesRows.append(row(
                .endgames, title: PlanCopy.endgamesTitle(endgamesGoal),
                detail: input.playoutsDue > 0 ? PlanCopy.inQueue(input.playoutsDue) : PlanCopy.queueClear,
                done: input.playoutsToday, goal: endgamesGoal,
                limitLocked: quota.endgames.locked,
                action: PlanCopy.play
            ))
        }

        for id in middle { rows += id == .openings ? openingsRows : endgamesRows }

        if showPlay {
            var play = row(
                .play, title: PlanCopy.playTitle(goals.gamesPerDay),
                detail: playDone ? nil : playLocked ? PlanCopy.playLocked : input.syncing ? PlanCopy.playChecking : (input.nextVillain.map(PlanCopy.playVs) ?? PlanCopy.playCheck),
                done: input.gamesToday, goal: goals.gamesPerDay,
                locked: playLocked, action: PlanCopy.play
            )
            if input.gamesTodayPending { play.count = nil }
            rows.append(play)
        }

        return DailyPlan(
            goals: goals, today: input.today, showPlay: showPlay,
            drillsPending: input.drillsPending, drillsToday: input.drillsToday,
            dueCount: dueCount, upcomingCount: upcomingCount,
            trainPending: trainPending, trainIdle: trainIdle, trainDone: trainDone, practiceNext: practiceNext,
            openingsPending: input.openingsPending, openingsToday: input.openingsToday, openingsDue: input.openingsDue,
            openingsGoal: openingsGoal, openingsIdle: openingsIdle, openingsDone: openingsDone,
            scenariosPending: input.scenariosPending, playoutsToday: input.playoutsToday, playoutsDue: input.playoutsDue,
            endgamesGoal: endgamesGoal, endgamesIdle: endgamesIdle, endgamesDone: endgamesDone,
            lessonPending: input.lessonPending, lessonDoneToday: lessonDoneToday, lessonNextDay: lessonNext?.day,
            lessonNextOpen: lessonNextOpen, showLesson: showLesson, lessonTarget: lessonTarget,
            gamesToday: input.gamesToday, gamesTodayPending: input.gamesTodayPending, playLocked: playLocked,
            restPending: restPending, stepsDone: stepsDone, stepsTotal: stepsTotal,
            pending: pending, allDone: allDone, nextStep: nextStep,
            steps: counted, unfinished: unfinished, computedDone: computedDone,
            quota: quota, rows: rows
        )
    }

    /// `useDailyQuota`'s rule: supporters (and anything still loading) are never locked.
    static func dailyQuota(
        drillsToday: Int, drillsPending: Bool, positionsGoal: Int,
        openingsToday: Int, openingsPending: Bool,
        openingsLimit: Int = DailyGoal.openingsPerDay,
        playoutsLimit: Int = DailyGoal.playoutsPerDay,
        playoutsToday: Int, scenariosPending: Bool,
        isSupporter: Bool, supporterPending: Bool, guest: Bool = false
    ) -> DailyQuota {
        let unlimited = isSupporter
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
        return DailyQuota(
            unlimited: unlimited,
            ready: ready,
            positions: state(drillsToday, guest ? DailyLimit.guestFreePositions : positionsGoal, drillsPending),
            openings: state(openingsToday, openingsLimit, openingsPending),
            endgames: state(playoutsToday, playoutsLimit, scenariosPending)
        )
    }

    private static func row(
        _ id: PlanStepId, title: String, detail: String?, done: Int, goal: Int,
        idle: Bool = false, locked: Bool = false, limitLocked: Bool = false,
        action: String, actionShort: String? = nil
    ) -> PlanStepRow {
        let complete = !idle && done >= goal
        let state: PlanStepState = locked && !complete ? .locked : complete ? .done : idle ? .idle : .open
        return PlanStepRow(
            id: id, state: state, title: title, detail: detail, done: done, goal: goal,
            count: idle ? nil : "\(min(done, goal))/\(goal)",
            action: action, actionShort: actionShort,
            limitLocked: limitLocked, isExternalLink: false
        )
    }

    private static func loadingRow(_ id: PlanStepId) -> PlanStepRow {
        PlanStepRow(
            id: id, state: .loading, title: "", detail: nil, done: 0, goal: 0, count: nil,
            action: "", actionShort: nil, limitLocked: false, isExternalLink: false
        )
    }
}

/// Once today's plan is done it stays done for the day on this device, so
/// "Change my plan" (offered only then) starts tomorrow and never un-ticks
/// today. Ports the `pc:plan-done-on:<uid>` latch in src/hooks/useDailyPlan.ts.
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
}

extension DailyPlan {
    /// The checklist row's one line (DailyHabitCard): "N in queue" or "None
    /// yet", Play's lock or next opponent; nothing when there's nothing to add.
    func checklistDetail(_ id: PlanStepId, nextVillain: String?, syncing: Bool) -> String? {
        switch id {
        case .train:
            if trainIdle && drillsToday == 0 { return PlanCopy.noneYet }
            return dueCount > 0 ? PlanCopy.inQueue(dueCount) : nil
        case .openings:
            if openingsIdle { return PlanCopy.noneYet }
            return openingsDue > 0 ? PlanCopy.inQueue(openingsDue) : nil
        case .endgames:
            if endgamesIdle { return PlanCopy.noneYet }
            return playoutsDue > 0 ? PlanCopy.inQueue(playoutsDue) : nil
        case .play:
            if playLocked { return PlanCopy.playLocked }
            let parts = [nextVillain.map(PlanCopy.playVs), syncing ? PlanCopy.playChecking : nil].compactMap { $0 }
            return parts.isEmpty ? nil : parts.joined(separator: " ")
        case .lesson:
            return nil
        }
    }
}
