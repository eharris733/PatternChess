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
            guard let a = analysis else { return "Hunting for blunders" }
            return "Analyzing game \(min(a.gameIndex + 1, a.gamesTotal)) of \(a.gamesTotal)"
        case .failed:
            return errorMessage ?? "Sync failed."
        }
    }

    func start(app: AppModel, analyzeLimit: Int = 200) {
        guard task == nil, let profile = app.profile else { return }
        task = Task { [weak self] in
            await self?.run(profile: profile, app: app, analyzeLimit: analyzeLimit)
            self?.task = nil
        }
    }

    func cancel() {
        task?.cancel()
        task = nil
        if running { phase = .idle }
    }

    private func run(profile: ProfileRow, app: AppModel, analyzeLimit: Int) async {
        errorMessage = nil
        blundersFound = 0
        newGames = 0
        newGameIds = []
        freshBlunderIds = []
        firstBlunderId = nil
        scanFen = nil
        scanLastMove = nil
        fetchedPgns = []
        recentBlunders = []
        var platforms: [(ChessPlatform, String)] = []
        if let u = profile.chesscomUsername, !u.isEmpty { platforms.append((.chesscom, u)) }
        if let u = profile.lichessUsername, !u.isEmpty { platforms.append((.lichess, u)) }
        guard !platforms.isEmpty else { return }

        // 1. Import.
        phase = .importing
        let importer = GameImporter()
        var latestProfile = profile
        for (platform, _) in platforms {
            do {
                let result = try await importer.importGames(
                    profile: latestProfile,
                    platform: platform,
                    onFetched: { [weak self] pgns in self?.fetchedPgns += pgns }
                ) { [weak self] p in
                    self?.importProgress = p
                }
                newGames += result.insertedGameIds.count
                newGameIds += result.insertedGameIds
                if let p = try? await API.getProfile() { latestProfile = p }
            } catch is CancellationError {
                return
            } catch {
                errorMessage = (error as? LocalizedError)?.errorDescription ?? "Sync failed."
            }
        }
        if newGames > 0 { await app.refresh() }

        // 2. Analyze whatever isn't analyzed yet (this run's games and leftovers).
        var ids: [String] = []
        for (platform, username) in platforms {
            ids += (try? await API.unanalyzedGameIds(platform: platform.gamesPlatform, username: username)) ?? []
        }
        ids = Array(ids.prefix(analyzeLimit))
        guard !ids.isEmpty else {
            phase = errorMessage == nil ? .done : .failed
            return
        }
        phase = .analyzing
        do {
            reportedFound = 0
            _ = try await GameAnalyzer.analyzeAndSave(gameIds: ids) { [weak self] progress in
                Task { @MainActor in
                    guard let self else { return }
                    self.analysis = progress
                    self.blundersFound = progress.blundersFound
                    if let fen = progress.fen {
                        self.scanFen = fen
                        self.scanLastMove = progress.lastMove
                    }
                    if !progress.newBlunders.isEmpty {
                        self.recentBlunders = Array((progress.newBlunders.reversed() + self.recentBlunders).prefix(12))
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
            if !newGameIds.isEmpty {
                freshBlunderIds = (try? await API.liveBlunderIdsForGames(newGameIds)) ?? []
            }
            phase = .done
            await app.refresh()
        } catch is CancellationError {
            phase = .idle
        } catch {
            errorMessage = "Analysis stopped. It picks up again next time."
            phase = .failed
        }
    }
}
