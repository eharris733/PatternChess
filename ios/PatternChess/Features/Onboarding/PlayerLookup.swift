import Foundation

enum ChessPlatform: String, CaseIterable, Identifiable {
    case chesscom, lichess
    var id: String { rawValue }
    var label: String { self == .chesscom ? "Chess.com" : "Lichess" }
    var logo: String { self == .chesscom ? "logo-chesscom" : "logo-lichess" }
    var templateLogo: Bool { self == .lichess }
    var other: ChessPlatform { self == .chesscom ? .lichess : .chesscom }
    var profileField: ProfileField { self == .chesscom ? .chesscomUsername : .lichessUsername }
}

/// A player's public profile on Chess.com or Lichess: the onboarding player card.
struct PlayerLookup: Equatable {
    struct Rating: Equatable {
        var label: String
        var icon: PCIcon
        var rating: Int
    }

    /// "No such player" and "we couldn't ask" are different answers: only the
    /// first may say the name is wrong.
    enum Outcome: Equatable {
        case found(PlayerLookup)
        case notFound
        case unavailable

        var player: PlayerLookup? { if case .found(let p) = self { p } else { nil } }
    }

    var username: String
    var avatar: URL?
    var ratings: [Rating]
    var games: Int?
    /// Every category's rating with its game count (FeedbackDefaults.rating(fromPerfs:)).
    var perfs: [FeedbackDefaults.RatedPerf] = []
    /// Rating and games per time control, in the onboarding's order
    /// (`fetchPlayerRatings`): the time-control step's tiles.
    var timeControls: [TimeControlRating] = []

    static func isValidName(_ name: String) -> Bool {
        name.range(of: #"^[A-Za-z0-9_-]{2,30}$"#, options: .regularExpression) != nil
    }

    /// Lookups made while typing, one per name.
    @MainActor private static let cache = LookupCache<Outcome> { $0 != .unavailable }

    /// `fetch`, from the lookup made while typing when there is one.
    @MainActor static func find(_ username: String, on platform: ChessPlatform) async -> Outcome {
        await cache.value(LookupCache<Outcome>.key(platform.rawValue, username)) { await fetch(username, on: platform) }
    }

    /// The tiles when the site didn't answer: they still work, without numbers.
    static func unknownTimeControls(_ platform: ChessPlatform) -> [TimeControlRating] {
        OnboardingPicks.timeControls(for: platform).map { TimeControlRating(tc: $0, rating: nil, games: 0, unknown: true) }
    }

    static func fetch(_ username: String, on platform: ChessPlatform) async -> Outcome {
        let name = username.trimmingCharacters(in: .whitespacesAndNewlines)
        guard isValidName(name) else { return .notFound }
        switch platform {
        case .chesscom: return await fetchChesscom(name)
        case .lichess: return await fetchLichess(name)
        }
    }

    private static func fetchChesscom(_ name: String) async -> Outcome {
        struct Player: Decodable { let username: String?; let url: String?; let avatar: String? }
        struct Stat: Decodable {
            struct Last: Decodable { let rating: Int? }
            struct Rec: Decodable { let win: Int?; let loss: Int?; let draw: Int? }
            let last: Last?
            let record: Rec?
        }
        struct Stats: Decodable { let chess_rapid: Stat?; let chess_blitz: Stat?; let chess_bullet: Stat?; let chess_daily: Stat? }
        func played(_ stat: Stat?) -> Int { (stat?.record?.win ?? 0) + (stat?.record?.loss ?? 0) + (stat?.record?.draw ?? 0) }
        let base = "https://api.chess.com/pub/player/\(name.lowercased())"
        let player: Player
        switch await getJSON(base, as: Player.self) {
        case .ok(let p): player = p
        case .missing: return .notFound
        case .failed: return .unavailable
        }
        var s: Stats?
        if case .ok(let stats) = await getJSON("\(base)/stats", as: Stats.self) { s = stats }
        var ratings: [Rating] = []
        var perfs: [FeedbackDefaults.RatedPerf] = []
        var games = 0
        let rows: [(String, PCIcon, Stat?)] = [
            ("Rapid", .rapid, s?.chess_rapid), ("Blitz", .blitz, s?.chess_blitz),
            ("Bullet", .bullet, s?.chess_bullet), ("Daily", .today, s?.chess_daily),
        ]
        for (label, icon, stat) in rows {
            let played = (stat?.record?.win ?? 0) + (stat?.record?.loss ?? 0) + (stat?.record?.draw ?? 0)
            if let r = stat?.last?.rating {
                ratings.append(Rating(label: label, icon: icon, rating: r))
                perfs.append(.init(rating: r, games: played))
            }
            games += played
        }
        let byTc: [TimeControlCategory: Stat?] = [.bullet: s?.chess_bullet, .blitz: s?.chess_blitz, .rapid: s?.chess_rapid]
        let timeControls = s == nil ? unknownTimeControls(.chesscom) : OnboardingPicks.timeControls(for: .chesscom).map { tc in
            TimeControlRating(tc: tc, rating: (byTc[tc] ?? nil)?.last?.rating, games: played(byTc[tc] ?? nil))
        }
        // The API lowercases `username`; the profile URL keeps the player's own spelling.
        let spelled = player.url.flatMap { $0.split(separator: "/").last.map(String.init) }
        return .found(PlayerLookup(
            username: spelled ?? player.username ?? name,
            avatar: player.avatar.flatMap(URL.init(string:)),
            ratings: Array(ratings.prefix(3)),
            games: s == nil ? nil : games,
            perfs: perfs,
            timeControls: timeControls
        ))
    }

    private static func fetchLichess(_ name: String) async -> Outcome {
        struct Perf: Decodable { let rating: Int?; let games: Int? }
        struct User: Decodable {
            struct Count: Decodable { let all: Int? }
            let username: String?
            let perfs: [String: Perf]?
            let count: Count?
            let disabled: Bool?
        }
        let u: User
        switch await getJSON("https://lichess.org/api/user/\(name)", as: User.self) {
        case .ok(let user): u = user
        case .missing: return .notFound
        case .failed: return .unavailable
        }
        if u.disabled == true { return .notFound }
        let keys: [(String, PCIcon)] = [("rapid", .rapid), ("blitz", .blitz), ("bullet", .bullet), ("classical", .today)]
        var ratings: [Rating] = []
        var perfs: [FeedbackDefaults.RatedPerf] = []
        for (key, icon) in keys {
            guard let p = u.perfs?[key], let r = p.rating, let g = p.games, g > 0 else { continue }
            ratings.append(Rating(label: key.capitalized, icon: icon, rating: r))
            perfs.append(.init(rating: r, games: g))
        }
        let timeControls = OnboardingPicks.timeControls(for: .lichess).map { tc in
            let p = u.perfs?[tc.rawValue]
            let games = p?.games ?? 0
            return TimeControlRating(tc: tc, rating: games > 0 ? p?.rating : nil, games: games)
        }
        return .found(PlayerLookup(
            username: u.username ?? name, avatar: nil, ratings: Array(ratings.prefix(3)), games: u.count?.all, perfs: perfs,
            timeControls: timeControls
        ))
    }

    /// `fetchLichessPercentile`: the share of active players this rating beats
    /// in one time control (0–100), or nil (provisional, too few games, failed).
    static func lichessPercentile(_ username: String, _ tc: TimeControlCategory) async -> Double? {
        struct Perf: Decodable { let percentile: Double? }
        let name = username.trimmingCharacters(in: .whitespacesAndNewlines)
        guard isValidName(name), case .ok(let body) = await getJSON("https://lichess.org/api/user/\(name)/perf/\(tc.rawValue)", as: Perf.self),
              let pct = body.percentile, pct > 0, pct < 100 else { return nil }
        return pct
    }

    private enum Fetched<T> { case ok(T), missing, failed }

    private static func getJSON<T: Decodable>(_ url: String, as type: T.Type) async -> Fetched<T> {
        guard let u = URL(string: url) else { return .missing }
        var req = URLRequest(url: u, timeoutInterval: 12)
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        req.setValue("PatternChess-iOS/0.1 (+https://patternchess.com)", forHTTPHeaderField: "User-Agent")
        guard let (data, resp) = try? await URLSession.shared.data(for: req) else { return .failed }
        switch (resp as? HTTPURLResponse)?.statusCode ?? 0 {
        case 200:
            guard let value = try? JSONDecoder().decode(T.self, from: data) else { return .failed }
            return .ok(value)
        case 404, 410: return .missing
        default: return .failed
        }
    }
}
