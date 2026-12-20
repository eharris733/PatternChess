import Foundation
import Observation

/// Import + first-pass analysis on the phone (the web's syncStore): fetch new
/// games from each linked site, insert them, then analyze unanalyzed games
/// newest first with on-device Stockfish so the first position is ready fast.
/// Runs at onboarding and quietly on each launch; one run at a time.
@MainActor
@Observable
final class SyncCoordinator {
    enum Phase: Equatable { case idle, importing, analyzing, done, failed }

    private(set) var phase: Phase = .idle
    private(set) var importProgress: SyncProgress = .idle
    private(set) var analysis: GameAnalyzer.Progress?
    private(set) var blundersFound = 0
    private(set) var newGames = 0
    private var newGameIds: [String] = []
    /// Positions found in this sync's new games (the web's FreshBlundersCard).
    private(set) var freshBlunderIds: [String] = []
    func dismissFresh() { freshBlunderIds = [] }
    /// The first position found this run (onboarding's "Solve it now").
    private(set) var firstBlunderId: String?
    private(set) var errorMessage: String?
    /// The onboarding scan board (ScanBoardView): the position the engine is on
    /// (read on a 300 ms tick), PGNs fetched this run, and blunders as they're found.
    private(set) var scanFen: String?
    private(set) var scanLastMove: String?
    private(set) var fetchedPgns: [String] = []
    /// Newest first, at most 12.
    private(set) var recentBlunders: [GameAnalyzer.FoundBlunder] = []
    /// Games analyzed this run (every round), for the first-position gate.
    private(set) var gamesAnalyzed = 0
    /// Where this run's blunders happened (the onboarding tiles).
    private(set) var tally = ScanTally()
    /// The rest of a first import is still downloading: the total isn't known yet.
    private(set) var backlogPending = false
    /// This run is a first import (pipelined, see `run`).
    private(set) var firstImport = false
    /// When the run started, for `guest_first_position_ready`.
    private(set) var startedAt: Date?
    /// Counts finished runs, so screens reload what a sync may have changed.
    private(set) var finishedRuns = 0
    private var backlogs: [Task<[String], Never>] = []
    private var task: Task<Void, Never>?
    private var reportedFound = 0

    var running: Bool { phase == .importing || phase == .analyzing }

    /// One line for the sync pill / import screen.
    var statusLine: String {
        switch phase {
        case .idle, .done:
            return newGames > 0 ? "\(newGames) new game\(newGames == 1 ? "" : "s") synced" : "Up to date"
        case .importing:
            return importProgress.line
        case .analyzing:
            guard let a = analysis else { return "Looking for blunders" }
            return "Checking game \(min(a.gameIndex + 1, a.gamesTotal)) of \(a.gamesTotal)"
        case .failed:
            return errorMessage ?? "Sync failed."
        }
    }

    func start(app: AppModel, analyzeLimit: Int = 200) {
        guard task == nil, let profile = app.profile else { return }
        task = Task { [weak self] in
            await self?.run(profile: profile, app: app, analyzeLimit: analyzeLimit)
            self?.finishedRuns += 1
            self?.task = nil
        }
    }

    /// The web syncs on every visit (at most every 5 minutes per tab); the app
    /// does the same each time it comes back to the foreground.
    nonisolated static var autoSyncInterval: TimeInterval { DebugLaunch.syncInterval ?? 5 * 60 }

    /// True when the last run started long enough ago (or there was none).
    nonisolated static func isStale(lastStart: Date?, now: Date, interval: TimeInterval = autoSyncInterval) -> Bool {
        guard let lastStart else { return true }
        return now.timeIntervalSince(lastStart) >= interval
    }

    /// Starts a quiet sync unless one ran in the last `autoSyncInterval`.
    func startIfStale(app: AppModel, now: Date = Date()) {
        guard Self.isStale(lastStart: startedAt, now: now) else { return }
        start(app: app, analyzeLimit: 20)
    }

    /// Games this run has to check; nil while a first import still downloads.
    var expectedGames: Int? { backlogPending || newGames == 0 ? nil : max(newGames, gamesAnalyzed) }

    /// How far the check is, 0...1. Until the total is known it's measured
    /// against a full first import, so the bar only ever moves forward.
    var scanFraction: Double {
        if phase == .done { return 1 }
        guard phase == .analyzing else { return 0 }
        let total = expectedGames ?? max(Self.firstSyncGames, newGames)
        var checked = Double(gamesAnalyzed)
        if let a = analysis, a.positionsTotal > 0 { checked += Double(a.positionIndex) / Double(a.positionsTotal) }
        return min(1, checked / Double(max(1, total)))
    }

    /// Stops the run and waits for it, then returns the ids of the games it
    /// added (the wrong username: the caller deletes them).
    func stop() async -> [String] {
        let running = task
        task?.cancel()
        backlogs.forEach { $0.cancel() }
        for b in backlogs { newGameIds += await b.value }
        backlogs = []
        await running?.value
        task = nil
        let ids = newGameIds
        newGameIds = []
        phase = .idle
        resetRun()
        return Array(Set(ids))
    }

    private func resetRun() {
        errorMessage = nil
        gamesAnalyzed = 0
        blundersFound = 0
        newGames = 0
        newGameIds = []
        freshBlunderIds = []
        firstBlunderId = nil
        scanFen = nil
        scanLastMove = nil
        fetchedPgns = []
        recentBlunders = []
        tally = ScanTally()
        analysis = nil
        importProgress = .idle
        backlogs = []
        backlogPending = false
    }

    /// A first import (`FIRST_SYNC_GAMES` in src/services/syncService.ts) reads
    /// 100 games, pipelined: the newest `firstBatchGames` are inserted and
    /// analyzed while the rest download; the server hands unanalyzed games back
    /// lost-first, and analysis re-runs (up to `maxRounds`) for the late ones.
    static let firstSyncGames = 100
    static let firstBatchGames = 20
    static let maxRounds = 4

    private func run(profile: ProfileRow, app: AppModel, analyzeLimit: Int) async {
        resetRun()
        startedAt = Date()
        var platforms: [(ChessPlatform, String)] = []
        if let u = profile.chesscomUsername, !u.isEmpty { platforms.append((.chesscom, u)) }
        if let u = profile.lichessUsername, !u.isEmpty { platforms.append((.lichess, u)) }
        guard !platforms.isEmpty else { return }

        // 1. Import.
        phase = .importing
        let importer = GameImporter()
        var latestProfile = profile
        firstImport = false
        for (platform, _) in platforms {
            let stamp = platform == .lichess ? latestProfile.lastSyncedLichessAt : latestProfile.lastSyncedChesscomAt
            let first = stamp == nil
            if first { firstImport = true }
            do {
                var result = try await importer.importGames(
                    profile: latestProfile,
                    platform: platform,
                    maxGames: first ? Self.firstBatchGames : 200,
                    onFetched: { [weak self] pgns in self?.fetchedPgns += pgns }
                ) { [weak self] p in
                    self?.importProgress = p
                }
                newGames += result.insertedGameIds.count
                newGameIds += result.insertedGameIds
                // Slim pickings under the default filters (few rated non-bullet
                // games): take bullet and casual games too, and keep those filters.
                var wide = false
                if first, result.fetched < ImportDefaults.slimFirstImport,
                   ImportDefaults.isDefault(ratedOnly: latestProfile.preferredRatedOnly, timeControls: latestProfile.preferredTimeControls),
                   let widened = try? await importer.importGames(
                       profile: latestProfile, platform: platform, maxGames: Self.firstBatchGames, backlog: true, wide: true,
                       onFetched: { [weak self] pgns in self?.fetchedPgns += pgns }
                   ) { [weak self] p in self?.importProgress = p },
                   widened.fetched > result.fetched {
                    wide = true
                    result = widened
                    newGames += widened.insertedGameIds.count
                    newGameIds += widened.insertedGameIds
                    _ = try? await API.updateProfile(ImportDefaults.widenedPatch)
                }
                if let p = try? await API.getProfile() { latestProfile = p }
                if first {
                    // The rest of the first import downloads while analysis runs.
                    let snapshot = latestProfile
                    backlogPending = true
                    backlogs.append(Task { [weak self] in
                        let more = try? await importer.importGames(
                            profile: snapshot,
                            platform: platform,
                            maxGames: Self.firstSyncGames,
                            backlog: true,
                            wide: wide,
                            onFetched: { pgns in self?.fetchedPgns += pgns }
                        ) { p in
                            if self?.phase == .importing { self?.importProgress = p }
                        }
                        return more?.insertedGameIds ?? []
                    })
                }
            } catch is CancellationError {
                return
            } catch {
                errorMessage = (error as? LocalizedError)?.errorDescription ?? "Sync failed."
            }
        }
        if newGames > 0 { await app.refresh() }

        // 2. Analyze whatever isn't analyzed yet (this run's games and leftovers),
        // in rounds while a first import's backlog is still arriving.
        var analyzedAny = false
        for _ in 0..<Self.maxRounds {
            if Task.isCancelled { phase = .idle; return }
            var ids: [String] = []
            for (platform, username) in platforms {
                ids += (try? await API.unanalyzedGameIds(platform: platform.gamesPlatform, username: username)) ?? []
            }
            ids = Array(ids.prefix(analyzeLimit))
            if ids.isEmpty {
                guard !backlogs.isEmpty else { break }
                await collect(app: app)
                continue
            }
            phase = .analyzing
            analyzedAny = true
            do {
                try await analyze(ids, app: app)
            } catch is CancellationError {
                phase = .idle
                return
            } catch {
                errorMessage = "Analysis stopped. It picks up again next time."
                phase = .failed
                return
            }
            guard !backlogs.isEmpty else { break }
            await collect(app: app)
        }
        if !analyzedAny {
            phase = errorMessage == nil ? .done : .failed
            return
        }
        if !newGameIds.isEmpty {
            freshBlunderIds = (try? await API.liveBlunderIdsForGames(newGameIds)) ?? []
        }
        phase = .done
        await app.refresh()
    }

    /// Waits for a first import's backlog downloads and counts what they added.
    private func collect(app: AppModel) async {
        var added: [String] = []
        let waiting = backlogs
        for t in waiting { added += await t.value }
        if Task.isCancelled { return }
        backlogs = []
        backlogPending = false
        newGames += added.count
        newGameIds += added
        if !added.isEmpty { await app.refresh() }
    }

    private func analyze(_ ids: [String], app: AppModel) async throws {
        let base = gamesAnalyzed
        // Counts restart with each analyzeAndSave call; keep the run's total.
        let foundBase = blundersFound
        reportedFound = 0
        do {
            _ = try await GameAnalyzer.analyzeAndSave(gameIds: ids) { [weak self] progress in
                Task { @MainActor in
                    guard let self else { return }
                    self.analysis = progress
                    self.gamesAnalyzed = max(self.gamesAnalyzed, base + progress.gameIndex)
                    self.blundersFound = foundBase + progress.blundersFound
                    if let fen = progress.fen {
                        self.scanFen = fen
                        self.scanLastMove = progress.lastMove
                    }
                    if !progress.newBlunders.isEmpty {
                        self.recentBlunders = Array((progress.newBlunders.reversed() + self.recentBlunders).prefix(12))
                        for b in progress.newBlunders { self.tally.add(phase: b.phase, evalBefore: b.evalBefore) }
                    }
                    if progress.positionsTotal == 0, progress.blundersFound > self.reportedFound {
                        self.reportedFound = progress.blundersFound
                        if self.firstBlunderId == nil, progress.gameIndex > 0 {
                            let gameId = ids[progress.gameIndex - 1]
                            self.firstBlunderId = (try? await API.liveBlunderIdsForGames([gameId]))?.first
                        }
                        await app.refreshCounts()
                    }
                }
            }
            gamesAnalyzed = base + ids.count
        }
    }
}
