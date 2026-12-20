import Foundation

/// Today's numbers behind the daily plan (`useDailyPlan`, src/hooks/useDailyPlan.ts)
/// and the free daily limits (`useDailyQuota`, src/hooks/useDailyQuota.ts), from
/// the same RPCs the web uses. "Today" is the local date in the profile's zone
/// (`profile.timezone ?? detectTimezone()`; pass `ProfileRow.tz`).
///
/// Goals and limits are not fetched here: `DailyPlanner.compute` combines
/// these with the profile (`AppModel.plan`).
struct TodayCounts: Hashable, Sendable {
    /// `YYYY-MM-DD` the counts are for.
    var localDate: String
    /// The zone they were computed in.
    var tz: String
    /// Next local midnight: when today's counts (and free limits) reset.
    var resetsAt: Date

    /// Train step + positions limit. `useDrillsToday` (src/hooks/useTrainingActivity.ts):
    /// sum of `blunders_attempted` over `sessions.since(today)`. First attempts only,
    /// openings excluded (trainingStore `goalAttempted`).
    var positionsToday: Int
    /// Openings step. `useDailyPlan`: live opening drills in the plan
    /// (`blunders.drillsOfKind('opening')` minus the openings left out) whose
    /// `last_drilled_at` falls on today.
    var openingReviewsToday: Int
    /// Openings limit: every opening reviewed today, left-out ones included (nil = the same).
    var openingsReviewedToday: Int? = nil
    /// Endgames step + play-outs limit. `useDailyPlan`: endgames played today,
    /// the player's own (`endgameScenarios.list`) and the practice endings.
    var endgamePlayoutsToday: Int
    /// Play step. `useGamesPlayedToday` (src/hooks/useGamesPlayedToday.ts):
    /// `games.playedSince(now − 36h)` filtered to today's local date.
    var gamesPlayedToday: Int

    /// Train "N in queue": `blunders.dueCount({ excludeKind: 'opening' })` (`useDueCount`).
    var dueTrain: Int
    /// Openings "N due": opening drills with `next_drill_at <= now` (`isDue`).
    var dueOpenings: Int
    /// Endgames "N due": own ones with no `next_drill_at` or one <= now
    /// (`isScenarioDue`), practice ones only once started.
    var dueEndgames: Int
    /// Not-yet-due non-opening positions (`blunders.upcoming({ excludeKind: 'opening' })`,
    /// limit 10, fetched only when `dueTrain == 0`, like the web). nil when not fetched.
    var upcomingTrain: Int?

    /// Live opening drills in the plan (the Openings step is idle without any).
    var openingDrillCount: Int
    /// Live dropped-point endgames from the player's own games.
    var endgameScenarioCount: Int
    /// Practice endings anyone can play (0 = none on this server).
    var practiceEndgameCount: Int = 0
    /// Lifetime first-attempt positions (`profile.trainingTotals.positions`, the /path metric).
    var totalPositions: Int
}

/// The player's SR row on a practice ending (`endgamePractice.list`); only
/// endings they started have one.
private struct PracticeEndgameStat: Decodable {
    var lastPlayedAt: String?
    var nextDrillAt: String?

    enum CodingKeys: String, CodingKey {
        case lastPlayedAt = "last_played_at"
        case nextDrillAt = "next_drill_at"
    }
}

/// How many practice endings there are (src/generated/practiceEndgames.json,
/// shared with the Endgames screen through project.yml).
enum PracticeEndgamePool {
    static let count: Int = {
        struct Item: Decodable { var id: String }
        guard let url = Bundle.main.url(forResource: "practiceEndgames", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let items = try? JSONDecoder().decode([Item].self, from: data)
        else { return 0 }
        return items.count
    }()
}

extension API {
    /// Fetches everything `TodayCounts` needs, in parallel. `tz` = the profile's
    /// zone (`ProfileRow.tz`).
    static func todayCounts(tz: String = LocalDate.detectTimezone(), now: Date = Date(), openingFocus: OpeningFocus? = nil) async throws -> TodayCounts {
        let today = LocalDate.localDate(tz: tz, date: now)
        async let sessionsReq = sessionsSince(today)
        async let dueReq = dueCount(excludeKind: .opening)
        async let openingsReq = drillsOfKind(.opening)
        async let scenariosReq = endgameScenarios()
        // An older server has no practice endings: then they just don't count.
        async let practiceReq = try? RPCClient.shared.call("endgamePractice.list", as: [PracticeEndgameStat].self)
        // 36h covers every zone's "today"; the local-date filter does the rest.
        async let playedReq = gamesPlayedSince(now.addingTimeInterval(-36 * 3600))
        async let totalsReq = trainingTotals()

        let sessions = try await sessionsReq
        let due = try await dueReq
        let allOpeningDrills = try await openingsReq.filter { $0.drillKind == .opening }
        let openingDrills = OpeningKey.planDrills(allOpeningDrills, focus: openingFocus)
        let allScenarios = try await scenariosReq
        let scenarios = await MainActor.run { EndgameScenarioStore.shared.trainable(allScenarios) }
        let practice = await practiceReq
        let played = try await playedReq
        let totals = try await totalsReq
        let upcoming: Int? = due == 0 ? try await upcomingBlunders(excludeKind: .opening, limit: 10).count : nil

        func isToday(_ date: Date?) -> Bool { date.map { LocalDate.localDate(tz: tz, date: $0) == today } ?? false }

        return TodayCounts(
            localDate: today,
            tz: tz,
            resetsAt: APIDayClock.nextMidnight(after: now, tz: tz),
            // Same as the web: every row sessions.since(today) returns (local_date >= today).
            positionsToday: sessions.reduce(0) { $0 + $1.attempted },
            openingReviewsToday: openingDrills.filter { isToday($0.lastDrilledDate) }.count,
            openingsReviewedToday: allOpeningDrills.filter { isToday($0.lastDrilledDate) }.count,
            endgamePlayoutsToday: scenarios.filter { isToday($0.lastPlayedDate) }.count
                + (practice ?? []).filter { isToday($0.lastPlayedAt.flatMap(ISODate.parse)) }.count,
            gamesPlayedToday: played.filter { isToday($0) }.count,
            dueTrain: due,
            dueOpenings: openingDrills.filter { $0.isDue(now: now) }.count,
            dueEndgames: scenarios.filter { $0.isDue(now: now) }.count
                + (practice ?? []).filter { $0.nextDrillAt.flatMap(ISODate.parse).map { $0 <= now } ?? false }.count,
            upcomingTrain: upcoming,
            openingDrillCount: openingDrills.count,
            endgameScenarioCount: scenarios.count,
            practiceEndgameCount: practice == nil ? 0 : PracticeEndgamePool.count,
            totalPositions: totals.positions
        )
    }
}
