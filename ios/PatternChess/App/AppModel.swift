import Foundation
import Observation

/// App-wide signed-in state: profile, supporter perks, today's counts and the
/// daily plan computed from them (`DailyPlanner.compute`, the port of
/// useDailyPlan). Screens read it from the environment and call `refresh()`
/// after anything that changes today's numbers.
@MainActor
@Observable
final class AppModel {
    private(set) var profile: ProfileRow? {
        didSet { gold.userId = profile?.id }
    }
    private(set) var supporter: SupporterStatus?
    private(set) var supporterLoaded = false
    private(set) var counts: TodayCounts?
    private(set) var totals: TrainingTotals?
    private(set) var gameCount: Int?
    /// Bots beaten in either pathway (the plan's Play step names the next one).
    private(set) var botsBeaten: Set<String> = []
    /// The profile didn't load.
    private(set) var loadFailure: Error?
    /// The profile read failed and is being tried again (AccountLoad).
    private(set) var accountLoad: AccountLoad.State = .ok
    /// Today's counts didn't load, and there are none from before.
    private(set) var countsFailure: Error?
    private(set) var loading = false
    /// Stale reads never undo a local profile change (ProfileFreshness).
    private var freshness = ProfileFreshness()
    /// Guest mode (signed out): nothing is loaded or written, every RPC is
    /// skipped; screens that need an account show `AccountWallView`.
    let isSignedOut: Bool
    /// A guest account (better-auth anonymous user): a landing visitor who typed
    /// a username and trains before signing up. RPCs work; the sign-up wall
    /// comes after `DailyLimit.guestFreePositions`. Set by SignedInRoot.
    var isGuestAccount = false
    /// Courses: catalog, progress and the followed course (the plan's lesson step).
    let courses = CourseStore()
    /// Gold, the knight and the journey (hidden until the server has them).
    let gold = GoldStore()

    init(signedOut: Bool = false) {
        isSignedOut = signedOut
    }

    var isSupporter: Bool { supporter?.isActive() ?? false }
    var tz: String { profile?.tz ?? LocalDate.detectTimezone() }
    var hasLinkedAccount: Bool {
        !(profile?.lichessUsername ?? "").isEmpty || !(profile?.chesscomUsername ?? "").isEmpty
    }

    var storedGoals: DailyGoals {
        DailyGoal.dailyGoalsFromJson(
            commitmentLevel: profile?.commitmentLevel,
            dailyPositionsGoal: profile?.dailyPositionsGoal,
            dailyGamesGoal: profile?.dailyGamesGoal,
            dailyPlan: profile?.dailyPlan
        )
    }

    var plan: DailyPlan {
        var input = DailyPlanInput(today: counts?.localDate ?? LocalDate.localDate(tz: tz))
        input.storedGoals = storedGoals
        input.isSupporter = isSupporter
        input.supporterPending = !supporterLoaded
        input.guest = isGuestAccount
        input.hasPlayTarget = hasLinkedAccount
        input.prefs = profile?.dailyPlan
        input.focus = profile?.onboardingFocus
        input.doneLatched = PlanDoneLatch.isLatched(uid: profile?.id, today: input.today)
        if let c = counts {
            input.drillsToday = c.positionsToday
            input.dueCount = c.dueTrain
            input.upcomingCount = c.upcomingTrain ?? 0
            input.openingDrillCount = c.openingDrillCount
            input.openingsToday = c.openingReviewsToday
            input.openingsReviewedToday = c.openingsReviewedToday
            input.openingsDue = c.dueOpenings
            input.scenarioCount = c.endgameScenarioCount + c.practiceEndgameCount
            input.playoutsToday = c.endgamePlayoutsToday
            input.playoutsDue = c.dueEndgames
            input.gamesToday = c.gamesPlayedToday
        } else {
            input.drillsPending = true
            input.duePending = true
            input.upcomingPending = true
            input.openingsPending = true
            input.scenariosPending = true
            input.gamesTodayPending = true
        }
        // Guests and signed-out players have no courses; otherwise wait for the first load.
        if !isSignedOut && !isGuestAccount {
            input.lesson = courses.planLesson
            input.lessonPending = !courses.loaded && !fixture
        }
        let plan = DailyPlanner.compute(input)
        if plan.computedDone { PlanDoneLatch.record(uid: profile?.id, today: plan.today) }
        return plan
    }

    var quota: DailyQuota { plan.quota }

    var streakInputs: StreakInputs {
        StreakInputs(
            currentStreakDays: profile?.currentStreakDays ?? 0,
            longestStreakDays: profile?.longestStreakDays ?? 0,
            lastDrillLocalDate: profile?.lastDrillLocalDate,
            timezone: profile?.timezone ?? tz,
            streakFreezes: profile?.streakFreezes
        )
    }

    var streakStatus: StreakStatus { Streak.streakStatus(streakInputs) }

    func load() async {
        guard !isSignedOut else { return }
        loading = true
        loadFailure = nil
        defer { loading = false }
        do {
            let p = try await AccountLoad.readWithRetries(
                onRetry: { accountLoad = .retrying }, giveUp: AccountLoad.isOrphan
            ) { try await API.getOrCreateProfile() }
            profile = p
            loadFailure = nil
            accountLoad = .ok
        } catch {
            loadFailure = error
            accountLoad = .failed
            return
        }
        // Stamp the device timezone once, like the web's AuthProvider.
        if profile?.timezone == nil {
            _ = try? await API.updateProfile([.timezone: .string(LocalDate.detectTimezone())])
        }
        // Each with a limit: the splash waits for these.
        async let supporterTask = try? AccountLoad.withTimeout(AccountLoad.timeout) { try await API.mySupporterStatus() }
        async let totalsTask = try? AccountLoad.withTimeout(AccountLoad.timeout) { try await API.trainingTotals() }
        async let gamesTask = try? AccountLoad.withTimeout(AccountLoad.timeout) { try await API.totalGameCount() }
        supporter = await supporterTask ?? nil
        supporterLoaded = true
        totals = await totalsTask
        gameCount = await gamesTask
        try? await AccountLoad.withTimeout(AccountLoad.timeout) { await self.refreshCounts() }
    }

    func refreshCounts() async {
        guard !isSignedOut else { return }
        async let coursesTask: Void = loadCourses()
        if let p = try? await API.botProgress() { botsBeaten = Set(p.beaten) }
        do {
            counts = try await API.todayCounts(tz: tz, openingFocus: profile?.openingFocus)
            countsFailure = nil
        } catch {
            if counts == nil { countsFailure = error }
        }
        await coursesTask
    }

    private func loadCourses() async {
        if !isGuestAccount { await courses.load() }
    }

    func refresh() async {
        guard !isSignedOut else { return }
        await reloadProfile()
        async let totalsTask = try? API.trainingTotals()
        await refreshCounts()
        totals = await totalsTask ?? totals
        if !isGuestAccount { await gold.load() }
    }

    func reloadSupporter() async {
        guard !isSignedOut else { return }
        supporter = (try? await API.mySupporterStatus()) ?? nil
        supporterLoaded = true
        if gold.on { await gold.load() }
    }

    func apply(profile: ProfileRow) { self.profile = profile }

    #if DEBUG
    /// Screenshots without a backend (`PC_DEBUG_FIXTURE`, Features/Today/TodayFixtures.swift).
    func loadFixture(profile: ProfileRow, counts: TodayCounts, totals: TrainingTotals, gameCount: Int) {
        self.profile = profile
        self.counts = counts
        self.totals = totals
        self.gameCount = gameCount
        supporterLoaded = true
        fixture = true
    }
    #endif
    /// Made-up data on screen: nothing more will load.
    private var fixture = false

    /// Re-reads the profile, unless a local change happened while it was in flight.
    func reloadProfile() async {
        guard !isSignedOut else { return }
        let token = freshness.beginRead()
        if let p = try? await API.getProfile(), freshness.canApply(token) { profile = p }
    }

    /// Writes settings: the local copy changes at once (so a plan pick is what
    /// the next screen runs), then takes the server's row; a failed write
    /// reverts the local change.
    func update(_ patch: [ProfileField: RPCValue?]) async {
        guard !isSignedOut else { return }
        let before = profile
        profile = profile?.applying(patch)
        updateFailed = false
        freshness.beginWrite()
        defer { freshness.endWrite() }
        do {
            if let p = try await API.updateProfile(patch) { profile = p }
        } catch {
            profile = before
            updateFailed = true
        }
    }

    /// The last settings write didn't go through (Account says so).
    private(set) var updateFailed = false

    // MARK: Streak (recordStreakActivity, src/services/streakUpdate.ts)

    private(set) var streakNotice: String?

    func recordStreakActivity() async {
        guard !isSignedOut else { return }
        let next = Streak.computeNextStreak(streakInputs)
        guard next.changed else { return }
        let update = StreakUpdate(
            currentStreakDays: next.currentStreakDays,
            longestStreakDays: next.longestStreakDays,
            lastDrillLocalDate: next.lastDrillLocalDate,
            timezone: next.timezone,
            streakFreezes: next.streakFreezes,
            freezesUsed: next.freezesUsed
        )
        do {
            try await API.updateStreak(update)
            await reloadProfile()
            if next.freezeEarned {
                streakNotice = "Day \(next.currentStreakDays). You earned a streak freeze."
            } else if next.freezesUsed > 0 {
                streakNotice = "A streak freeze kept your \(next.currentStreakDays)-day streak alive."
            }
        } catch {
            #if DEBUG
            print("[streak] update failed", error)
            #endif
        }
    }

    func clearStreakNotice() { streakNotice = nil }
}
