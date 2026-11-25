import Foundation

// Port of src/services/chessApiService.ts: Chess.com monthly archives and the
// Lichess PGN export, with the same filters, caps, ids and live progress.
// Fetches stay on the device (per-user IP), like the web app: never proxy them.

/// The four trainable time-control categories (`TimeControlCategory`), in display order.
enum TimeControlCategory: String, CaseIterable, Sendable {
    case bullet, blitz, rapid, classical

    /// `parseTimeControls` in src/models/userProfile.ts: known values only, deduped, order kept.
    static func parseList(_ raw: [String]?) -> [TimeControlCategory] {
        var out: [TimeControlCategory] = []
        for item in raw ?? [] {
            if let c = TimeControlCategory(rawValue: item), !out.contains(c) { out.append(c) }
        }
        return out
    }

    /// `categoryForTimeControl`: base seconds of a raw TC header ("600+5",
    /// chess.com daily "1/259200") → category; nil when unparseable.
    static func of(_ rawTc: String?) -> TimeControlCategory? {
        guard let rawTc, let base = baseSeconds(rawTc) else { return nil }
        if base < 180 { return .bullet }
        if base < 600 { return .blitz }
        if base < 1800 { return .rapid }
        return .classical
    }

    /// `baseSecondsOf`: `rawTc.split('+')[0].split('/').pop()` through `parseInt`.
    private static func baseSeconds(_ rawTc: String) -> Int? {
        let beforePlus = rawTc.split(separator: "+", omittingEmptySubsequences: false).first.map(String.init) ?? ""
        let last = beforePlus.split(separator: "/", omittingEmptySubsequences: false).last.map(String.init) ?? ""
        return jsParseInt(last)
    }
}

/// `parseInt(s, 10)`: optional leading whitespace and sign, then the leading digits.
func jsParseInt(_ s: String) -> Int? {
    var chars = Substring(s).drop(while: { $0 == " " || $0 == "\t" || $0 == "\n" || $0 == "\r" })
    var sign = 1
    if let first = chars.first, first == "-" || first == "+" {
        if first == "-" { sign = -1 }
        chars = chars.dropFirst()
    }
    let digits = chars.prefix(while: { $0.isASCII && $0.isNumber })
    guard !digits.isEmpty, let n = Int(digits) else { return nil }
    return sign * n
}

/// One game as fetched from a site, before dedupe/classification (`ImportedGame`).
struct ImportedGame: Hashable, Sendable {
    /// `chess.com` | `lichess` (the `games.platform` value).
    var platform: String
    var username: String
    var opponent: String
    var pgn: String
    var timeControl: String?
    var rated: Bool
    /// chess.com: the player's own result code (`win`, `resigned`, `timeout`,
    /// `checkmated`, `agreed`, `repetition`, …). Lichess: the PGN `Result`
    /// header (`1-0`, `0-1`, `1/2-1/2`). Exactly what the web stores.
    var result: String?
    /// ISO timestamp string as the web sends it (chess.com: `toISOString()` of
    /// `end_time`; Lichess: `YYYY-MM-DDTHH:MM:SSZ` from UTCDate/UTCTime).
    var playedAt: String?
    var externalGameId: String
    /// `white` | `black`, by the players' names; nil when neither matches.
    var userColor: String?
}

/// Live fetch progress (`FetchProgress`).
struct FetchProgress: Equatable, Sendable {
    /// Games kept so far (after the rated / time-control filters).
    var fetched: Int
    /// The game cap of a backlog import, or nil when open-ended (incremental sync).
    var target: Int?
    /// chess.com only: monthly archives read so far.
    var monthsDone: Int?
    /// chess.com only: archives in an incremental sync's window (nil on a backlog import).
    var monthsTotal: Int?
}

/// `FetchOpts` minus the callback.
struct ChessSiteFetchOptions: Sendable {
    var maxGames: Int = 200
    var ratedOnly: Bool = false
    var timeControls: [TimeControlCategory] = []
    /// Only games strictly newer than this (incremental sync); nil = backlog import.
    var since: Date?
}

enum ChessSiteError: LocalizedError, Equatable {
    /// `RateLimitError`: a 429 that outlived every retry.
    case rateLimited(platform: String)
    /// The archive list / export answered non-OK.
    case fetchFailed(String)
    /// Every game in a Lichess export failed to parse (the export format moved).
    case unreadable(count: Int)

    var errorDescription: String? {
        switch self {
        case .rateLimited(let platform):
            return "\(platform) is rate-limiting requests right now. Wait a minute and sync again."
        case .fetchFailed(let message):
            return message
        case .unreadable(let count):
            return "Couldn't read any of the \(count) games Lichess returned"
        }
    }

    var isRateLimited: Bool { if case .rateLimited = self { return true } else { return false } }
}

final class ChessSiteClient: @unchecked Sendable {
    static let shared = ChessSiteClient()

    /// Same identifier the onboarding lookup sends (Lichess 404s anonymous crawler UAs).
    static let userAgent = "PatternChess-iOS/0.1 (+https://patternchess.com)"

    /// Minimum gap between streamed progress callbacks (`LICHESS_PROGRESS_MS`).
    static let progressInterval: TimeInterval = 0.2
    /// Spacing between chess.com month fetches (`CHESSCOM_ARCHIVE_SPACING_MS`).
    static let archiveSpacing: TimeInterval = 0.3

    let session: URLSession

    init(session: URLSession? = nil) {
        let config = URLSessionConfiguration.default
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.timeoutIntervalForRequest = 60
        config.httpShouldSetCookies = false
        self.session = session ?? URLSession(configuration: config)
    }

    // MARK: - Chess.com

    /// `fetchChessComGames`: archives newest first, each month's games newest
    /// first, until the cap (200 for a backlog import, max(200, 500) when `since` is set).
    func fetchChessCom(
        username: String,
        options: ChessSiteFetchOptions = .init(),
        onProgress: @MainActor (FetchProgress) -> Void = { _ in }
    ) async throws -> [ImportedGame] {
        let since = options.since
        let sinceMs = since.map { ($0.timeIntervalSince1970 * 1000).rounded() }
        let sinceMonthKey = since.map(Self.archiveKey(from:))

        let archivesURL = URL(string: "https://api.chess.com/pub/player/\(Self.pathEncode(username))/games/archives")!
        let archivesRes = try await fetchWithRetry(archivesURL, accept: "application/json", platform: "Chess.com")
        guard archivesRes.isOK else {
            archivesRes.bytes.task.cancel()
            throw ChessSiteError.fetchFailed("Failed to fetch chess.com archives for \(username)")
        }
        struct Archives: Decodable { let archives: [String]? }
        let archivesData = try await Self.collect(archivesRes.bytes)
        let archives = ((try? JSONDecoder().decode(Archives.self, from: archivesData))?.archives ?? [])
            .sorted(by: >)

        var out: [ImportedGame] = []
        let cap = since != nil ? max(options.maxGames, 500) : options.maxGames
        // The months this fetch may read: newest first, back to the `since` month.
        let window = sinceMonthKey.map { key in
            archives.filter { url in
                guard let k = Self.archiveKey(fromURL: url) else { return true }
                return k >= key
            }
        } ?? archives
        let target: Int? = since == nil ? cap : nil
        let monthsTotal: Int? = since == nil ? nil : window.count
        var monthsDone = 0
        var lastEmitted: (Int, Int)? = nil
        func shouldEmit(_ fetched: Int) -> Bool {
            if let last = lastEmitted, last == (fetched, monthsDone) { return false }
            lastEmitted = (fetched, monthsDone)
            return true
        }
        if shouldEmit(0) {
            await onProgress(FetchProgress(fetched: 0, target: target, monthsDone: 0, monthsTotal: monthsTotal))
        }

        // The same filters the month loop applies, so the live count while a
        // month downloads only counts games this fetch will keep.
        let keepable: (ChessComGame) -> Bool = { game in
            guard game.pgn != nil else { return false }
            if options.ratedOnly && game.rated != true { return false }
            if !options.timeControls.isEmpty,
               !options.timeControls.contains(where: { TimeControlCategory.of(game.timeControl ?? "") == $0 }) {
                return false
            }
            if let sinceMs {
                guard let end = game.endTime else { return false }
                if end * 1000 <= sinceMs { return false }
            }
            return true
        }

        var fetchedAnyMonth = false
        for archive in window {
            if out.count >= cap { break }
            try Task.checkCancellation()
            if fetchedAnyMonth { try await Task.sleep(nanoseconds: UInt64(Self.archiveSpacing * 1e9)) }
            guard let monthURL = URL(string: archive) else { continue }
            let monthRes = try await fetchWithRetry(monthURL, accept: "application/json", platform: "Chess.com")
            fetchedAnyMonth = true
            monthsDone += 1
            // A genuine non-OK (e.g. 404) skips the month instead of failing the sync.
            guard monthRes.isOK else {
                monthRes.bytes.task.cancel()
                if shouldEmit(out.count) {
                    await onProgress(FetchProgress(fetched: out.count, target: target, monthsDone: monthsDone, monthsTotal: monthsTotal))
                }
                continue
            }
            // A month can be several MB: count games as the body streams.
            let base = out.count
            let room = cap - base
            let monthsSoFar = monthsDone
            let body = try await Self.readChessComMonth(monthRes.bytes, keep: keepable) { kept in
                let fetched = base + min(room, kept)
                if shouldEmit(fetched) {
                    await onProgress(FetchProgress(fetched: fetched, target: target, monthsDone: monthsSoFar, monthsTotal: monthsTotal))
                }
            }
            struct Month: Decodable { let games: [ChessComGame]? }
            let month = (try? JSONDecoder().decode(Month.self, from: body))?.games ?? []
            let games = month.sorted { ($0.endTime ?? 0) > ($1.endTime ?? 0) }

            for game in games {
                if out.count >= cap { break }
                guard keepable(game), let pgn = game.pgn else { continue }
                let white = game.white?.username ?? ""
                let black = game.black?.username ?? ""
                let isWhite = white.lowercased() == username.lowercased()
                guard let externalId = Self.chesscomGameId(url: game.url, pgn: pgn) else {
                    #if DEBUG
                    print("[sync] chess.com game has no extractable id, skipping", game.url ?? "")
                    #endif
                    continue
                }
                out.append(ImportedGame(
                    platform: "chess.com",
                    username: username,
                    opponent: isWhite ? black : white,
                    pgn: pgn,
                    timeControl: game.timeControl,
                    rated: game.rated ?? false,
                    result: isWhite ? game.white?.result : game.black?.result,
                    playedAt: game.endTime.map { ISODate.format(Date(timeIntervalSince1970: $0)) },
                    externalGameId: externalId,
                    userColor: Self.sideOf(username, white: white, black: black)
                ))
            }
            if shouldEmit(out.count) {
                await onProgress(FetchProgress(fetched: out.count, target: target, monthsDone: monthsDone, monthsTotal: monthsTotal))
            }
        }
        return out
    }

    // MARK: - Lichess

    /// `fetchLichessGames`: `/api/games/user/{u}` as PGN (`max`, `clocks`,
    /// `evals`, `opening`, plus `rated`, `perfType`, `since` when set).
    func fetchLichess(
        username: String,
        options: ChessSiteFetchOptions = .init(),
        onProgress: @MainActor (FetchProgress) -> Void = { _ in }
    ) async throws -> [ImportedGame] {
        let since = options.since
        let effectiveMax = since != nil ? max(options.maxGames, 200) : options.maxGames
        var items = [
            URLQueryItem(name: "max", value: String(effectiveMax)),
            URLQueryItem(name: "clocks", value: "true"),
            URLQueryItem(name: "evals", value: "true"),
            URLQueryItem(name: "opening", value: "true"),
        ]
        if options.ratedOnly { items.append(URLQueryItem(name: "rated", value: "true")) }
        if !options.timeControls.isEmpty {
            items.append(URLQueryItem(name: "perfType", value: options.timeControls.map(\.rawValue).joined(separator: ",")))
        }
        if let since { items.append(URLQueryItem(name: "since", value: String(Int64((since.timeIntervalSince1970 * 1000).rounded())))) }
        var comps = URLComponents(string: "https://lichess.org/api/games/user/\(Self.pathEncode(username))")!
        comps.queryItems = items
        // URLComponents leaves "," alone; URLSearchParams encodes it. Lichess reads both.
        let res = try await fetchWithRetry(comps.url!, accept: "application/x-chess-pgn", platform: "Lichess")
        guard res.isOK else {
            res.bytes.task.cancel()
            throw ChessSiteError.fetchFailed("Failed to fetch lichess games for \(username)")
        }
        let target: Int? = since == nil ? effectiveMax : nil
        await onProgress(FetchProgress(fetched: 0, target: target))
        let data = try await Self.readPGNStream(res.bytes) { games in
            await onProgress(FetchProgress(fetched: games, target: target))
        }
        let text = String(decoding: data, as: UTF8.self)
        if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return [] }

        let pgns = Self.splitPgnGames(text)
        var out: [ImportedGame] = []
        for pgn in pgns {
            let headers = Self.pgnHeaders(pgn)
            let white = headers["White"] ?? ""
            let black = headers["Black"] ?? ""
            let isWhite = white.lowercased() == username.lowercased()
            guard let externalId = Self.lichessGameId(headers["Site"]) else {
                #if DEBUG
                print("[sync] lichess game has no extractable id, skipping", headers["Site"] ?? "")
                #endif
                continue
            }
            var playedAt: String?
            if let date = headers["UTCDate"], let time = headers["UTCTime"] {
                playedAt = "\(date.replacingOccurrences(of: ".", with: "-"))T\(time)Z"
            }
            out.append(ImportedGame(
                platform: "lichess",
                username: username,
                opponent: isWhite ? black : white,
                pgn: pgn,
                timeControl: headers["TimeControl"],
                rated: Self.isLichessRated(headers),
                result: headers["Result"],
                playedAt: playedAt,
                externalGameId: externalId,
                userColor: Self.sideOf(username, white: white, black: black)
            ))
        }
        // Every game unreadable means the export format moved (it did on
        // 2026-10-22). Fail loudly: [] would show "Up to date".
        if !pgns.isEmpty && out.isEmpty { throw ChessSiteError.unreadable(count: pgns.count) }
        await onProgress(FetchProgress(fetched: out.count, target: target))
        return out
    }

    // MARK: - HTTP with back-off

    struct StreamedResponse {
        let bytes: URLSession.AsyncBytes
        let status: Int
        var isOK: Bool { (200..<300).contains(status) }
    }

    /// `fetchWithRetry`: retries network errors, 429 and 5xx (3 retries,
    /// 1s × 2^attempt capped at 15s, `Retry-After` honoured up to the cap).
    /// A 429 that persists throws `rateLimited`; any other status is returned.
    func fetchWithRetry(
        _ url: URL,
        accept: String,
        platform: String,
        maxRetries: Int = 3,
        baseDelay: TimeInterval = 1,
        maxDelay: TimeInterval = 15
    ) async throws -> StreamedResponse {
        var request = URLRequest(url: url)
        request.setValue(accept, forHTTPHeaderField: "Accept")
        request.setValue(Self.userAgent, forHTTPHeaderField: "User-Agent")
        var last: StreamedResponse?
        for attempt in 0...maxRetries {
            try Task.checkCancellation()
            let backoff = min(baseDelay * pow(2, Double(attempt)), maxDelay)
            let bytes: URLSession.AsyncBytes
            let response: URLResponse
            do {
                (bytes, response) = try await session.bytes(for: request)
            } catch let error as URLError where error.code == .cancelled {
                throw CancellationError()
            } catch {
                if attempt == maxRetries { throw error }
                try await Task.sleep(nanoseconds: UInt64(backoff * 1e9))
                continue
            }
            let http = response as? HTTPURLResponse
            let status = http?.statusCode ?? 0
            let res = StreamedResponse(bytes: bytes, status: status)
            if status != 429 && status < 500 { return res }
            bytes.task.cancel()
            last = res
            if attempt == maxRetries { break }
            let retryAfter = http.flatMap { Self.retryAfter($0) }
            let wait = retryAfter.map { min($0, maxDelay) } ?? backoff
            try await Task.sleep(nanoseconds: UInt64(wait * 1e9))
        }
        if let last, last.status == 429 { throw ChessSiteError.rateLimited(platform: platform) }
        guard let last else { throw ChessSiteError.fetchFailed("\(platform) request failed") }
        return last
    }

    /// `parseRetryAfterMs`: seconds, or an HTTP date.
    static func retryAfter(_ res: HTTPURLResponse) -> TimeInterval? {
        guard let h = res.value(forHTTPHeaderField: "Retry-After")?.trimmingCharacters(in: .whitespaces), !h.isEmpty else { return nil }
        if let secs = Double(h) { return max(0, secs) }
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone(identifier: "GMT")
        f.dateFormat = "EEE, dd MMM yyyy HH:mm:ss zzz"
        guard let when = f.date(from: h) else { return nil }
        return max(0, when.timeIntervalSinceNow)
    }

    // MARK: - Streaming readers

    /// Reads bytes in chunks of this size between scans/progress checks.
    private static let chunk = 16 * 1024

    static func collect(_ bytes: URLSession.AsyncBytes) async throws -> Data {
        var buf = [UInt8]()
        for try await b in bytes { buf.append(b) }
        return Data(buf)
    }

    /// `readStreamWithProgress`: the whole PGN export, reporting how many games
    /// have fully arrived (a game is complete once the next `[Event ` starts),
    /// throttled to one callback per 200ms.
    static func readPGNStream(
        _ bytes: URLSession.AsyncBytes,
        onGames: (Int) async -> Void
    ) async throws -> Data {
        let marker = Array("[Event ".utf8)
        var buf = [UInt8]()
        buf.reserveCapacity(256 * 1024)
        var starts = 0
        var scanFrom = 0
        var lastReported = -1
        var lastAt = Date.distantPast
        var pending = 0

        func scan() {
            var i = scanFrom
            while i + marker.count <= buf.count {
                if (i == 0 || buf[i - 1] == 10) && buf[i] == marker[0] {
                    var match = true
                    for k in 1..<marker.count where buf[i + k] != marker[k] { match = false; break }
                    if match { starts += 1 }
                }
                i += 1
            }
            // Resume where a marker split across chunks is seen exactly once.
            scanFrom = max(scanFrom, buf.count - marker.count + 1)
        }

        for try await b in bytes {
            buf.append(b)
            pending += 1
            if pending >= chunk {
                pending = 0
                scan()
                let complete = max(0, starts - 1)
                let now = Date()
                if complete != lastReported && now.timeIntervalSince(lastAt) >= progressInterval {
                    lastReported = complete
                    lastAt = now
                    await onGames(complete)
                }
            }
        }
        return Data(buf)
    }

    /// `readChessComMonthWithProgress`: the month body (`{"games":[{…},…]}`),
    /// counting kept games as they stream by cutting each game object out with
    /// a string-aware brace scan. The caller still decodes the whole body, so a
    /// surprising body only loses the live count, never games.
    static func readChessComMonth(
        _ bytes: URLSession.AsyncBytes,
        keep: (ChessComGame) -> Bool,
        onKept: (Int) async -> Void
    ) async throws -> Data {
        var buf = [UInt8]()
        buf.reserveCapacity(1024 * 1024)
        var pos = 0
        var depth = 0
        var inString = false
        var escaped = false
        var itemStart = -1
        var kept = 0
        var lastReported = 0
        var lastAt = Date.distantPast
        var pending = 0
        let decoder = JSONDecoder()

        func scan() {
            while pos < buf.count {
                let ch = buf[pos]
                if inString {
                    if escaped { escaped = false }
                    else if ch == 92 { escaped = true }
                    else if ch == 34 { inString = false }
                    pos += 1
                    continue
                }
                if ch == 34 {
                    inString = true
                } else if ch == 123 || ch == 91 {
                    depth += 1
                    // {"games":[ puts each game object at depth 3.
                    if ch == 123 && depth == 3 { itemStart = pos }
                } else if ch == 125 || ch == 93 {
                    if ch == 125 && depth == 3 && itemStart >= 0 {
                        if let game = try? decoder.decode(ChessComGame.self, from: Data(buf[itemStart...pos])), keep(game) {
                            kept += 1
                        }
                        itemStart = -1
                    }
                    depth -= 1
                }
                pos += 1
            }
        }

        for try await b in bytes {
            buf.append(b)
            pending += 1
            if pending >= chunk {
                pending = 0
                scan()
                let now = Date()
                if kept != lastReported && now.timeIntervalSince(lastAt) >= progressInterval {
                    lastReported = kept
                    lastAt = now
                    await onKept(kept)
                }
            }
        }
        scan()
        if kept != lastReported { await onKept(kept) }
        return Data(buf)
    }

    // MARK: - Parsing helpers

    /// The fields of a chess.com archive game the import reads.
    struct ChessComGame: Decodable {
        struct Player: Decodable {
            let username: String?
            let result: String?
            let rating: Int?
        }
        let url: String?
        let pgn: String?
        let timeControl: String?
        let rated: Bool?
        let endTime: Double?
        let rules: String?
        let white: Player?
        let black: Player?

        enum CodingKeys: String, CodingKey {
            case url, pgn, rated, rules, white, black
            case timeControl = "time_control"
            case endTime = "end_time"
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            url = try? c.decodeIfPresent(String.self, forKey: .url)
            pgn = try? c.decodeIfPresent(String.self, forKey: .pgn)
            timeControl = try? c.decodeIfPresent(String.self, forKey: .timeControl)
            rated = try? c.decodeIfPresent(Bool.self, forKey: .rated)
            endTime = try? c.decodeIfPresent(Double.self, forKey: .endTime)
            rules = try? c.decodeIfPresent(String.self, forKey: .rules)
            white = try? c.decodeIfPresent(Player.self, forKey: .white)
            black = try? c.decodeIfPresent(Player.self, forKey: .black)
        }
    }

    /// `sideOf`: which side `username` played, case-insensitively.
    static func sideOf(_ username: String, white: String, black: String) -> String? {
        let u = username.lowercased()
        if white.lowercased() == u { return "white" }
        if black.lowercased() == u { return "black" }
        return nil
    }

    /// `isLichessRated`: Event starts with "rated", else a `*RatingDiff` header (arena games).
    static func isLichessRated(_ headers: [String: String]) -> Bool {
        if (headers["Event"] ?? "").range(of: #"^rated\b"#, options: [.regularExpression, .caseInsensitive]) != nil {
            return true
        }
        return headers["WhiteRatingDiff"] != nil || headers["BlackRatingDiff"] != nil
    }

    /// `extractLichessGameId`: accepts `lichess.org/<id>` and `lichess.org/game/<id>`
    /// (Lichess moved game pages on 2026-10-22).
    static func lichessGameId(_ site: String?) -> String? {
        guard let site else { return nil }
        return firstCapture(#"^https?://lichess\.org/(?:game/)?([A-Za-z0-9]{8})(?:/|$|[^A-Za-z0-9])"#, in: site)
    }

    /// `extractChesscomGameId`: from the game URL, else the PGN's `[Link]` header.
    static func chesscomGameId(url: String?, pgn: String) -> String? {
        if let url, let id = firstCapture(#"/game/(?:live|daily)/(\d+)"#, in: url) { return id }
        return firstCapture(#"\[Link "https?://www\.chess\.com/game/(?:live|daily)/(\d+)"\]"#, in: pgn)
    }

    /// `extractPgnHeaders`: every `[Tag "value"]` in the text (later tags win).
    static func pgnHeaders(_ pgn: String) -> [String: String] {
        var out: [String: String] = [:]
        guard let re = try? NSRegularExpression(pattern: #"\[(\w+)\s+"([^"]*)"\]"#) else { return out }
        let ns = pgn as NSString
        for m in re.matches(in: pgn, range: NSRange(location: 0, length: ns.length)) {
            out[ns.substring(with: m.range(at: 1))] = ns.substring(with: m.range(at: 2))
        }
        return out
    }

    /// `splitPgnGames`: a game ends at a non-header line ending in a result token.
    static func splitPgnGames(_ text: String) -> [String] {
        var games: [String] = []
        var buffer = ""
        let resultRe = try! NSRegularExpression(pattern: #"(1-0|0-1|1/2-1/2|\*)\s*$"#)
        for line in text.split(separator: "\n", omittingEmptySubsequences: false) {
            let l = String(line)
            buffer += l + "\n"
            let ns = l as NSString
            if !l.hasPrefix("["), resultRe.firstMatch(in: l, range: NSRange(location: 0, length: ns.length)) != nil {
                let trimmed = buffer.trimmingCharacters(in: .whitespacesAndNewlines)
                if !trimmed.isEmpty { games.append(trimmed) }
                buffer = ""
            }
        }
        let trail = buffer.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trail.isEmpty { games.append(trail) }
        return games
    }

    /// `archiveKeyFromUrl`: `…/YYYY/MM` → "YYYY-MM".
    static func archiveKey(fromURL url: String) -> String? {
        guard let re = try? NSRegularExpression(pattern: #"/(\d{4})/(\d{2})/?$"#) else { return nil }
        let ns = url as NSString
        guard let m = re.firstMatch(in: url, range: NSRange(location: 0, length: ns.length)) else { return nil }
        return "\(ns.substring(with: m.range(at: 1)))-\(ns.substring(with: m.range(at: 2)))"
    }

    /// `archiveKeyFromDate`: the UTC "YYYY-MM" of a date.
    static func archiveKey(from date: Date) -> String {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: "UTC")!
        let c = cal.dateComponents([.year, .month], from: date)
        return String(format: "%04d-%02d", c.year ?? 0, c.month ?? 0)
    }

    /// `encodeURIComponent` for a username path segment.
    static func pathEncode(_ s: String) -> String {
        let allowed = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.!~*'()")
        return s.addingPercentEncoding(withAllowedCharacters: allowed) ?? s
    }

    private static func firstCapture(_ pattern: String, in text: String) -> String? {
        guard let re = try? NSRegularExpression(pattern: pattern) else { return nil }
        let ns = text as NSString
        guard let m = re.firstMatch(in: text, range: NSRange(location: 0, length: ns.length)),
              m.numberOfRanges > 1, m.range(at: 1).location != NSNotFound else { return nil }
        return ns.substring(with: m.range(at: 1))
    }
}
