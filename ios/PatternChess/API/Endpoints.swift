import Foundation

/// Typed wrappers for `POST /api/rpc/<name>`. Args mirror what the web sends
/// (src/services/db/*.ts); rows come back in the server's snake_case shape
/// (API/Models). Every call is scoped to the signed-in user server-side.
enum API {
    private static var rpc: RPCClient { RPCClient.shared }

    // MARK: - Profile

    /// AuthProvider after sign-in: the profile, created if the sign-up hook didn't. Throws 400 `no_user` for an orphaned session.
    static func getOrCreateProfile(anonId: String? = nil) async throws -> ProfileRow {
        try await rpc.call("profile.getOrCreate", ["anonId": anonId.map(RPCValue.string), "faces": .bool(true)], as: ProfileRow.self)
    }

    /// `authService.getProfile`: the profile row, or nil when there is none yet.
    static func getProfile() async throws -> ProfileRow? {
        try await rpc.call("profile.get", ["faces": .bool(true)], as: ProfileRow?.self)
    }

    /// `updateProfile` / prefs / goals / cosmetics / email settings: allowlisted columns; returns the new row.
    /// A nil value writes JSON null (e.g. clearing `flair`).
    @discardableResult
    static func updateProfile(_ patch: [ProfileField: RPCValue?]) async throws -> ProfileRow? {
        var object: [String: RPCValue?] = [:]
        for (field, value) in patch { object[field.rawValue] = .some(value) }
        return try await rpc.call("profile.update", ["patch": .object(object), "faces": .bool(true)], as: ProfileRow?.self)
    }

    /// `getTrainingTotals`: lifetime minutes, active days and positions (the /path metric).
    static func trainingTotals() async throws -> TrainingTotals {
        try await rpc.call("profile.trainingTotals", as: TrainingTotals?.self) ?? TrainingTotals()
    }

    /// `useAppOpens` (once per app session): +1 `app_opens`, returns the new total (drives `nextAsk`).
    @discardableResult
    static func bumpAppOpen() async throws -> Int? {
        try await rpc.call("profile.bumpAppOpen", as: Int?.self)
    }

    /// `recordStreakActivity`: write the streak columns (+ banked freezes, freezes spent).
    static func updateStreak(_ update: StreakUpdate) async throws {
        var args: RPCArgs = [
            "currentStreakDays": .int(update.currentStreakDays),
            "longestStreakDays": .int(update.longestStreakDays),
            "lastDrillLocalDate": .string(update.lastDrillLocalDate),
            "timezone": .string(update.timezone),
        ]
        if let f = update.streakFreezes { args["streakFreezes"] = .int(f) }
        if let u = update.freezesUsed { args["freezesUsed"] = .int(u) }
        try await rpc.send("profile.updateStreak", args)
    }

    // MARK: - Blunders (trainable items, every kind)

    /// `getDueBlunders` (/training queue): due live rows, all kinds; sort client-side (`sortDueQueue`).
    static func dueBlunders() async throws -> [BlunderRow] {
        try await rpc.call("blunders.due", as: [BlunderRow].self)
    }

    /// `getDueCount` (plan Train step, dashboard): positions due now, optionally excluding a kind.
    static func dueCount(excludeKind: DrillKind? = nil) async throws -> Int {
        try await rpc.call("blunders.dueCount", ["excludeKind": excludeKind.map { .string($0.rawValue) }], as: Int.self)
    }

    /// `getUpcomingBlunders` ("Practice ahead"): live, not-yet-due rows, soonest first (limit 1...200, default 10).
    static func upcomingBlunders(kind: DrillKind? = nil, excludeKind: DrillKind? = nil,
                                 phase: BlunderPhase? = nil, limit: Int = 10) async throws -> [BlunderRow] {
        try await rpc.call("blunders.upcoming", [
            "kind": kind.map { .string($0.rawValue) },
            "excludeKind": excludeKind.map { .string($0.rawValue) },
            "phase": phase.map { .string($0.rawValue) },
            "limit": .int(limit),
        ], as: [BlunderRow].self)
    }

    /// `getBlundersByIds` (focus sessions: Vault, course drills, fresh blunders): live rows, due or not.
    static func blundersByIds(_ ids: [String]) async throws -> [BlunderRow] {
        guard !ids.isEmpty else { return [] }
        return try await rpc.call("blunders.byIds", ["ids": .strings(ids)], as: [BlunderRow].self)
    }

    /// `getAllLiveBlunders` (Vault Blunders/Mastered): every live row, newest first.
    static func allLiveBlunders() async throws -> [BlunderRow] {
        try await rpc.call("blunders.allLive", as: [BlunderRow].self)
    }

    /// `getDrillsOfKind` (plan Openings step, mastery views): live drills of one kind. Only `.opening` / `.endgame`.
    static func drillsOfKind(_ kind: DrillKind) async throws -> [BlunderRow] {
        try await rpc.call("blunders.drillsOfKind", ["kind": .string(kind.rawValue)], as: [BlunderRow].self)
    }

    /// `updateBlunderAfterDrill`: the first attempt's SR fields (server re-checks them with `guardSrPatch`).
    /// `solved`/`missed` (a first-try solve or miss) decide the gold; the answer is what it paid.
    @discardableResult
    static func updateBlunderAfterDrill(id: String, patch: BlunderDrillPatch, solved: Bool = false, missed: Bool = false) async throws -> DrillGold? {
        try await rpc.call("blunders.updateAfterDrill", [
            "id": .string(id), "patch": .of(patch), "solved": .bool(solved), "missed": .bool(missed),
        ], as: DrillWriteReply?.self)?.gold
    }

    /// `deleteBlunder` (the drill's ⋯ menu): removes one of the player's positions; rows removed.
    @discardableResult
    static func deleteBlunder(id: String) async throws -> Int {
        try await rpc.call("blunders.delete", ["id": .string(id)], as: Int.self)
    }

    /// `getBlundersForGames` (game review, Vault): tactic rows of these games (sort by move_number client-side).
    static func blundersForGames(_ gameIds: [String]) async throws -> [BlunderRow] {
        guard !gameIds.isEmpty else { return [] }
        return try await rpc.call("blunders.forGames", ["gameIds": .strings(gameIds)], as: [BlunderRow].self)
    }

    /// `getLiveBlunderIdsForGames` (FreshBlundersCard "Train them now"): live tactic/endgame ids; ≤200 games.
    static func liveBlunderIdsForGames(_ gameIds: [String]) async throws -> [String] {
        guard !gameIds.isEmpty else { return [] }
        return try await rpc.call("blunders.liveIdsForGames", ["gameIds": .strings(Array(gameIds.prefix(200)))],
                                  as: [String].self)
    }

    /// `getBlunderCountsByGame` (Vault Games tab): game id → tactic count.
    static func blunderCountsByGame() async throws -> [String: Int] {
        try await rpc.call("blunders.countsByGame", as: [String: Int].self)
    }

    /// `insertBlunders` (sync analysis): deduped by (fen, kind) and chunked by 500 like the web; conflicts are skipped.
    /// `revive` = a player saving by hand (game review): a retired row comes back, due now.
    static func insertBlunders(_ rows: [BlunderInsert], revive: Bool = false) async throws {
        var seen = Set<String>()
        let deduped = rows.filter { seen.insert("\($0.fen)|\($0.kind ?? "tactic")").inserted }
        for start in stride(from: 0, to: deduped.count, by: 500) {
            let chunk = Array(deduped[start..<min(start + 500, deduped.count)])
            var args: RPCArgs = ["blunders": .of(chunk)]
            if revive { args["revive"] = .bool(true) }
            try await rpc.send("blunders.insert", args)
        }
    }

    // MARK: - Training sessions

    /// `createTrainingSession` (start of /training): a new row for `localDate` (YYYY-MM-DD).
    static func createSession(localDate: String) async throws -> TrainingSessionRow? {
        try await rpc.call("sessions.create", ["localDate": .string(localDate)], as: TrainingSessionRow?.self)
    }

    /// `updateTrainingSession` (after each drill / at the end): counts and `ended_at`.
    static func updateSession(id: String, patch: SessionPatch) async throws {
        try await rpc.send("sessions.update", ["id": .string(id), "patch": .of(patch)])
    }

    /// `hasTrainingSessionToday` (streak / "completed today"): a session on `localDate` with ≥1 correct drill.
    static func hasSessionToday(localDate: String) async throws -> Bool {
        try await rpc.call("sessions.hasToday", ["localDate": .string(localDate)], as: Bool?.self) ?? false
    }

    /// `getTrainingSessionsSince` (drills today, streak grid, weekly chips): sessions with local_date >= sinceDate, newest first.
    static func sessionsSince(_ sinceDate: String) async throws -> [TrainingSessionRow] {
        try await rpc.call("sessions.since", ["sinceDate": .string(sinceDate)], as: [TrainingSessionRow].self)
    }

    /// `getRecentTrainingSessions` (dashboard): newest first, limit 1...1000 (default 10).
    static func recentSessions(limit: Int = 10) async throws -> [TrainingSessionRow] {
        try await rpc.call("sessions.recent", ["limit": .int(limit)], as: [TrainingSessionRow].self)
    }

    // MARK: - Games

    /// `getGames` (Vault Games, review list): list columns (no pgn/clocks), newest first.
    static func games() async throws -> [GameRow] {
        try await rpc.call("games.list", as: [GameRow].self)
    }

    /// `getGame` (review screen): one full row incl. pgn; 404 `not_found` when it isn't yours.
    static func game(id: String) async throws -> GameRow {
        try await rpc.call("games.get", ["id": .string(id)], as: GameRow.self)
    }

    /// `getTotalGameCount` (`useGameCount`: first-run check, Vault card).
    static func totalGameCount() async throws -> Int {
        try await rpc.call("games.totalCount", as: Int.self)
    }

    /// `getGamesPlayedSince` (plan Play step): played_at of games played since `since` (≤500).
    static func gamesPlayedSince(_ since: Date) async throws -> [Date] {
        let raw = try await rpc.call("games.playedSince", ["since": .string(ISODate.format(since))], as: [String?].self)
        return raw.compactMap { $0.flatMap(ISODate.parse) }
    }

    /// `getExistingExternalGameIds` (sync dedupe): the site game ids already stored for a platform.
    static func externalGameIds(platform: String) async throws -> Set<String> {
        let ids = try await rpc.call("games.externalIds", ["platform": .string(platform)], as: [String?].self)
        return Set(ids.compactMap { $0 })
    }

    /// `insertGames` (sync, PGN upload): chunked by 200 like the web; returns only rows actually inserted (full shape).
    static func insertGames(_ rows: [GameInsert]) async throws -> [GameRow] {
        var inserted: [GameRow] = []
        for start in stride(from: 0, to: rows.count, by: 200) {
            let chunk = Array(rows[start..<min(start + 200, rows.count)])
            inserted += try await rpc.call("games.insert", ["games": .of(chunk)], as: [GameRow].self)
        }
        return inserted
    }

    /// `games.deleteMany`: their positions, notes and scenarios go with them.
    static func deleteGames(ids: [String]) async throws {
        for start in stride(from: 0, to: ids.count, by: 100) {
            let chunk = Array(ids[start..<min(start + 100, ids.count)])
            let _: Int? = try await RPCClient.shared.call("games.deleteMany", ["ids": .strings(chunk)])
        }
    }

    /// `markGameAnalyzed` (sync analysis): stamp `analyzed_at` = now.
    static func markGameAnalyzed(gameId: String) async throws {
        try await rpc.send("games.markAnalyzed", ["gameId": .string(gameId)])
    }

    /// `getUnanalyzedGameIds` (sync analysis): this platform + username's games with no analyzed_at, newest first.
    static func unanalyzedGameIds(platform: String, username: String) async throws -> [String] {
        try await rpc.call("games.unanalyzedIds", ["platform": .string(platform), "username": .string(username)],
                           as: [String].self)
    }

    // MARK: - Dashboard stats

    /// One keyset page of `stats.blunderRows` (by id; ≤5000).
    static func blunderStatRows(afterId: String = "", limit: Int = 5000) async throws -> [BlunderStatRow] {
        try await rpc.call("stats.blunderRows", ["afterId": .string(afterId), "limit": .int(limit)],
                           as: [BlunderStatRow].self)
    }

    /// One keyset page of `stats.gameRows` (by id; ≤5000).
    static func gameStatRows(afterId: String = "", limit: Int = 5000) async throws -> [GameStatRow] {
        try await rpc.call("stats.gameRows", ["afterId": .string(afterId), "limit": .int(limit)],
                           as: [GameStatRow].self)
    }

    /// `fetchAllStatRows('stats.blunderRows')` (src/services/db/statRows.ts): every page until a short one.
    static func allBlunderStatRows() async throws -> [BlunderStatRow] {
        var out: [BlunderStatRow] = []
        var after = ""
        while true {
            let page = try await blunderStatRows(afterId: after, limit: 5000)
            out += page
            guard page.count == 5000, let last = page.last else { return out }
            after = last.id
        }
    }

    /// `fetchAllStatRows('stats.gameRows')`: every page until a short one.
    static func allGameStatRows() async throws -> [GameStatRow] {
        var out: [GameStatRow] = []
        var after = ""
        while true {
            let page = try await gameStatRows(afterId: after, limit: 5000)
            out += page
            guard page.count == 5000, let last = page.last else { return out }
            after = last.id
        }
    }

    /// `getBlunderMotifCounts` (MotifWeaknessCard, course recommendations).
    static func motifCounts() async throws -> MotifCounts {
        try await rpc.call("stats.motifCounts", as: MotifCounts?.self) ?? MotifCounts()
    }

    // MARK: - Openings

    /// `getOpeningDeviations` (/openings report): every non-skipped deviation row, newest first.
    static func openingDeviations() async throws -> [OpeningDeviationRow] {
        try await rpc.call("openings.list", as: [OpeningDeviationRow].self)
    }

    /// `getRepertoire` (opening drills, Vault Repertoire tab).
    static func repertoire() async throws -> [RepertoireMoveRow] {
        try await rpc.call("repertoire.list", as: [RepertoireMoveRow].self)
    }

    /// `addToRepertoire` ("Add to repertoire"): one move per (color, epd); `epd` = the first four FEN fields (`bookEpd`).
    static func upsertRepertoire(color: String, epd: String, uci: String, san: String) async throws -> RepertoireMoveRow {
        try await rpc.call("repertoire.upsert", [
            "color": .string(color), "epd": .string(epd), "uci": .string(uci), "san": .string(san),
        ], as: RepertoireMoveRow.self)
    }

    /// `deleteRepertoireMove` (Vault Repertoire tab).
    static func deleteRepertoire(id: String) async throws {
        try await rpc.send("repertoire.delete", ["id": .string(id)])
    }

    // MARK: - Endgames

    /// `getEndgameScenarios` (/endgames, plan Endgames step): live scenarios, newest first.
    static func endgameScenarios() async throws -> [EndgameScenarioRow] {
        try await rpc.call("endgameScenarios.list", as: [EndgameScenarioRow].self)
    }

    // MARK: - Supporter, leaderboard

    /// `getMySupporterStatus` (`useSupporter`): nil = never supported and no grant.
    static func mySupporterStatus() async throws -> SupporterStatus? {
        try await rpc.call("supporters.mine", as: SupporterStatus?.self)
    }

    /// `getLeaderboard` (/leaderboards): top `limit` (1...100) plus your own row.
    static func leaderboard(metric: LeaderboardMetric, window: LeaderboardWindow = .all,
                            limit: Int = 20) async throws -> Leaderboard {
        try await rpc.call("leaderboard.get", [
            "metric": .string(metric.rawValue), "window": .string(window.rawValue), "limit": .int(limit),
        ], as: Leaderboard.self)
    }
}
