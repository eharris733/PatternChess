import Foundation

// Port of the import half of src/services/syncService.ts (`syncProvider`) and
// the profile stamp from src/state/syncStore.ts (`resolveSince`,
// `updateProfileLastSynced`). Analysis is NOT part of this: inserted games keep
// `analyzed_at` NULL, so the web's sync/leftover analysis picks them up.
//
// Sync invariants (CLAUDE.md): already-synced games are never re-fetched into
// the table (dedupe on the site's game id via `games.externalIds`, and the
// server's ON CONFLICT DO NOTHING), and the cursor advances from the newest
// game SEEN, not just the newest inserted, so an all-dupes sync still moves it.

/// What one import did.
struct ImportResult: Sendable {
    /// Ids of the rows the server actually inserted.
    var insertedGameIds: [String]
    /// The inserted rows (full shape, as `games.insert` returns them).
    var inserted: [GameRow]
    /// Games the site returned (after the rated / time-control filters).
    var fetched: Int
    /// Fetched games that were already stored (dedupe + server-side conflicts).
    var skipped: Int
    /// Newest `played_at` among the fetched games: the new `last_synced_*_at`.
    var latestPlayedAt: Date?
    /// The incremental cursor this run used; nil = a backlog import (first sync).
    var since: Date?
}

enum GameImportError: LocalizedError {
    case noUsername(ChessPlatform)

    var errorDescription: String? {
        switch self {
        case .noUsername(let p): return "No \(p.label) username on your profile."
        }
    }
}

extension ChessPlatform {
    /// The `games.platform` value (`Platform` in syncService.ts).
    var gamesPlatform: String { self == .lichess ? "lichess" : "chess.com" }
}

struct GameImporter {
    var client: ChessSiteClient = .shared
    /// The opening book; the bundled copy by default. A failure inserts
    /// without classification, like the web (the dashboard backfill catches up).
    var loadBook: @Sendable () throws -> OpeningBook = { try OpeningBook.bundled() }

    init(client: ChessSiteClient = .shared,
         loadBook: @escaping @Sendable () throws -> OpeningBook = { try OpeningBook.bundled() }) {
        self.client = client
        self.loadBook = loadBook
    }

    /// Fetch the profile's games on `platform`, drop the ones already stored,
    /// classify openings, insert, and stamp `last_synced_<platform>_at`.
    /// `onProgress` runs on the main actor; the work itself runs off it.
    /// `maxGames` caps a backlog import; `backlog` forces one (no `since`), for
    /// the second half of a pipelined first import (SyncCoordinator); `wide`
    /// ignores the rated / time-control filters (a slim first import, ImportDefaults).
    func importGames(
        profile: ProfileRow,
        platform: ChessPlatform,
        maxGames: Int = 200,
        backlog: Bool = false,
        wide: Bool = false,
        onFetched: @MainActor ([String]) -> Void = { _ in },
        onProgress: @MainActor (SyncProgress) -> Void
    ) async throws -> ImportResult {
        let raw = platform == .lichess ? profile.lichessUsername : profile.chesscomUsername
        let username = raw?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        guard !username.isEmpty else { throw GameImportError.noUsername(platform) }
        let platformKey = platform.gamesPlatform

        await onProgress(SyncProgress(phase: .fetching))
        let since = backlog ? nil : await resolveSince(platform: platform, username: username, profile: profile)
        let options = ChessSiteFetchOptions(
            maxGames: maxGames,
            ratedOnly: wide ? false : (profile.preferredRatedOnly ?? true),
            timeControls: wide ? [] : TimeControlCategory.parseList(profile.preferredTimeControls),
            since: since
        )

        let fetched: [ImportedGame]
        do {
            switch platform {
            case .lichess:
                fetched = try await client.fetchLichess(username: username, options: options) { p in
                    onProgress(SyncProgress(fetching: p))
                }
            case .chesscom:
                fetched = try await client.fetchChessCom(username: username, options: options) { p in
                    onProgress(SyncProgress(fetching: p))
                }
            }
        } catch {
            await onProgress(SyncProgress(phase: .error, error: error.localizedDescription,
                                          rateLimited: (error as? ChessSiteError)?.isRateLimited ?? false))
            throw error
        }

        await onProgress(SyncProgress(phase: .inserting, fetched: fetched.count, total: fetched.count))
        await onFetched(fetched.prefix(30).map(\.pgn))

        var inserted: [GameRow] = []
        do {
            let existing = try await API.externalGameIds(platform: platformKey)
            let newOnly = fetched.filter { !existing.contains($0.externalGameId) }
            if !newOnly.isEmpty {
                let book: OpeningBook?
                do { book = try loadBook() } catch {
                    #if DEBUG
                    print("[openings] book load failed; inserting without classification", error)
                    #endif
                    book = nil
                }
                let rows = Self.insertRows(for: newOnly, book: book)
                inserted = try await API.insertGames(rows)
            }
        } catch {
            await onProgress(SyncProgress(phase: .error, fetched: fetched.count, total: fetched.count,
                                          error: error.localizedDescription))
            throw error
        }

        let latest = Self.latestPlayedAt(fetched)
        if let latest {
            let field: ProfileField = platform == .lichess ? .lastSyncedLichessAt : .lastSyncedChesscomAt
            do {
                try await API.updateProfile([field: .string(ISODate.format(latest))])
            } catch {
                // Like the web: a failed stamp only means the next sync re-reads a window.
                #if DEBUG
                print("[sync] failed to persist last_synced timestamp", error)
                #endif
            }
        }

        await onProgress(SyncProgress(phase: .done, fetched: fetched.count, inserted: inserted.count, total: fetched.count))
        return ImportResult(
            insertedGameIds: inserted.map(\.id),
            inserted: inserted,
            fetched: fetched.count,
            skipped: fetched.count - inserted.count,
            latestPlayedAt: latest,
            since: since
        )
    }

    /// `resolveSince`: the profile's cursor, unless this platform + username has
    /// no stored games (first sync or after a wipe) → nil, a full backlog import.
    func resolveSince(platform: ChessPlatform, username: String, profile: ProfileRow) async -> Date? {
        let stamp = platform == .lichess ? profile.lastSyncedLichessAt : profile.lastSyncedChesscomAt
        guard let ts = stamp.flatMap(ISODate.parse) else { return nil }
        do {
            let count = try await RPCClient.shared.call(
                "games.count",
                ["platform": .string(platform.gamesPlatform), "username": .string(username)],
                as: Int.self
            )
            if count == 0 { return nil }
        } catch {
            // Fall back to the profile timestamp, like the web.
        }
        return ts
    }

    /// The `games.insert` rows the web builds: the fetched fields, the board
    /// classification (`classifyGameRowsForInsert`; `opening_classified_at` is
    /// stamped even when unclassifiable so the backfill never retries it) and,
    /// beyond the web's insert, the players' ratings from `WhiteElo`/`BlackElo`
    /// (what the analysis-time metadata parse writes; it still runs, since
    /// `parsed_metadata_at` stays NULL). With no book nothing opening-related is set.
    static func insertRows(for games: [ImportedGame], book: OpeningBook?, classifiedAt: Date = Date()) -> [GameInsert] {
        let stamp = ISODate.format(classifiedAt)
        return games.map { g in
            var row = GameInsert(
                platform: g.platform,
                username: g.username,
                opponent: g.opponent,
                pgn: g.pgn,
                externalGameId: g.externalGameId,
                timeControl: g.timeControl,
                rated: g.rated,
                result: g.result,
                playedAt: g.playedAt,
                userColor: g.userColor
            )
            let headers = ChessSiteClient.pgnHeaders(g.pgn)
            let whiteElo = parseElo(headers["WhiteElo"])
            let blackElo = parseElo(headers["BlackElo"])
            switch g.userColor {
            case "white": row.userRating = whiteElo; row.opponentRating = blackElo
            case "black": row.userRating = blackElo; row.opponentRating = whiteElo
            default: break
            }
            if let book {
                let open = OpeningClassifier.classify(pgn: g.pgn, book: book)
                row.eco = open?.eco
                row.openingName = open?.name
                row.openingFamily = open?.family
                row.openingClassifiedAt = stamp
            }
            row.endgame = EndgameOfGame.of(pgn: g.pgn, userColor: g.userColor)
            return row
        }
    }

    /// `parseElo` (pgnParserService.ts): a positive integer, else nil ("?" on Lichess for unrated bots).
    static func parseElo(_ v: String?) -> Int? {
        guard let v, let n = jsParseInt(v), n > 0 else { return nil }
        return n
    }

    static func latestPlayedAt(_ games: [ImportedGame]) -> Date? {
        games.compactMap { $0.playedAt.flatMap(ISODate.parse) }.max()
    }
}

// MARK: - Progress

/// Per-platform import progress (`ProviderProgress` minus the analysis fields).
struct SyncProgress: Equatable, Sendable {
    enum Phase: String, Sendable { case idle, fetching, inserting, done, error }

    var phase: Phase
    /// Games fetched so far (live while `fetching`).
    var fetched: Int = 0
    var inserted: Int = 0
    /// While `fetching`: the game cap of a backlog import (nil when open-ended,
    /// an incremental sync). From `inserting` on: the games fetched.
    var total: Int?
    /// chess.com while `fetching`: monthly archives read so far.
    var monthsDone: Int?
    /// chess.com while `fetching`: archives in an incremental sync's window (nil on a backlog import).
    var monthsTotal: Int?
    var error: String?
    /// The error was a provider 429 (tell the player to wait a minute).
    var rateLimited: Bool = false

    static let idle = SyncProgress(phase: .idle)

    init(phase: Phase, fetched: Int = 0, inserted: Int = 0, total: Int? = nil, monthsDone: Int? = nil,
         monthsTotal: Int? = nil, error: String? = nil, rateLimited: Bool = false) {
        self.phase = phase
        self.fetched = fetched
        self.inserted = inserted
        self.total = total
        self.monthsDone = monthsDone
        self.monthsTotal = monthsTotal
        self.error = error
        self.rateLimited = rateLimited
    }

    /// Live fetch progress (`onFetchProgress` in syncProvider).
    init(fetching p: FetchProgress) {
        self.init(phase: .fetching, fetched: p.fetched, total: p.target, monthsDone: p.monthsDone, monthsTotal: p.monthsTotal)
    }

    /// The full line (onboarding import screen): "Fetching games… 57 of 200 (3 months back)",
    /// then "Saving 12 games", "+12 games" / "Up to date", "Rate limited" / "Sync failed".
    var line: String {
        switch phase {
        case .idle: return ""
        case .fetching: return SyncProgressText.fetchingLine(SyncProgressText.summarize([self])!)
        default: return statusText
        }
    }

    /// The short form (sidebar pill): "Fetching 57 of 200".
    var headline: String {
        switch phase {
        case .idle: return ""
        case .fetching: return SyncProgressText.fetchingHeadline(SyncProgressText.summarize([self])!)
        default: return statusText
        }
    }

    private var statusText: String {
        switch phase {
        case .inserting: return "Saving \(total ?? fetched) \((total ?? fetched) == 1 ? "game" : "games")"
        case .done: return inserted > 0 ? "+\(inserted) games" : "Up to date"
        case .error: return rateLimited ? "Rate limited" : "Sync failed"
        default: return ""
        }
    }
}

/// English port of src/lib/syncProgress.ts.
enum SyncProgressText {
    struct FetchSummary: Equatable {
        var fetched: Int
        /// Combined game cap, or nil when any provider is open-ended.
        var target: Int?
        /// "month 2/3" or "3 months back"; nil when there is none.
        var months: String?
    }

    /// `monthDetail`: "month 2/3" on an incremental sync, "3 months back" on a backlog import.
    static func monthDetail(monthsDone: Int?, monthsTotal: Int?) -> String? {
        let done = monthsDone ?? 0
        if let total = monthsTotal, total > 0 {
            let at = min(max(done, 1), total)
            return "month \(at)/\(total)"
        }
        if done <= 0 { return nil }
        return "\(done) \(done == 1 ? "month" : "months") back"
    }

    /// `summarizeFetch`: the providers fetching right now, summed; nil when none is.
    static func summarize(_ providers: [SyncProgress]) -> FetchSummary? {
        let fetching = providers.filter { $0.phase == .fetching }
        guard !fetching.isEmpty else { return nil }
        let fetched = fetching.reduce(0) { $0 + $1.fetched }
        let target: Int? = fetching.allSatisfy { $0.total != nil } ? fetching.reduce(0) { $0 + ($1.total ?? 0) } : nil
        let withMonths = fetching.first { monthDetail(monthsDone: $0.monthsDone, monthsTotal: $0.monthsTotal) != nil }
        let months = withMonths.flatMap { monthDetail(monthsDone: $0.monthsDone, monthsTotal: $0.monthsTotal) }
        return FetchSummary(fetched: fetched, target: (target ?? 0) > 0 ? target : nil, months: months)
    }

    /// `fetchCount`: "57 of 200" (backlog import) or "57" (incremental).
    static func fetchCount(_ s: FetchSummary) -> String {
        guard let target = s.target else { return String(s.fetched) }
        return "\(min(s.fetched, target)) of \(target)"
    }

    private static func notStarted(_ s: FetchSummary) -> Bool { s.fetched == 0 && s.months == nil }

    /// `fetchingLine`: "Fetching games… 57 of 200 (3 months back)".
    static func fetchingLine(_ s: FetchSummary) -> String {
        if notStarted(s) { return "Fetching games…" }
        return "Fetching games… \(fetchCount(s))\(s.months.map { " (\($0))" } ?? "")"
    }

    /// `fetchingHeadline`: "Fetching 57 of 200".
    static func fetchingHeadline(_ s: FetchSummary) -> String {
        notStarted(s) ? "Fetching…" : "Fetching \(fetchCount(s))"
    }
}
