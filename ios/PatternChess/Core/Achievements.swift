import Foundation

/// Achievements: player-facing milestones on the training metrics the app
/// already tracks. A port of src/lib/achievements.ts (same ids, titles,
/// thresholds) plus the metric gathering in src/hooks/useAchievements.ts.
enum AchievementCategory: String, CaseIterable, Sendable {
    case setup, consistency, mastery, practice, openings, endgames, discovery, library, rating

    /// `ACHIEVEMENT_CATEGORY_LABEL`.
    var label: String {
        switch self {
        case .setup: "Getting set up"
        case .consistency: "Consistency"
        case .mastery: "Mastery"
        case .practice: "Practice"
        case .openings: "Openings"
        case .endgames: "Endgames"
        case .discovery: "Discovery"
        case .library: "Library"
        case .rating: "Rating"
        }
    }
}

/// `keyof AchievementMetrics`.
enum AchievementMetric: String, CaseIterable, Sendable {
    case reviewed, mastered, totalBlunders, gamesAnalyzed, currentStreakDays, longestStreakDays
    case connectedLichess, connectedChesscom, ratingGained, endgamesRescued, usedTrainingFilter
    case followedInstagram, followedTiktok, followedYoutube, joinedDiscord, sharesCount, referralsCount, minutesTrained, activeDays
    case openingReviewsOpened, openingSolved, openingMastered, bookDepthGames, learnChapters
    case endgamePlayouts, endgameSolved, endgameMastered
}

/// `AchievementIcon`: the tile picture (trophy when omitted).
enum AchievementIcon: Sendable {
    case trophy, opening, endgame, learn, clock, calendar
}

struct AchievementDef: Hashable, Sendable, Identifiable {
    var id: String
    var title: String
    var description: String
    var category: AchievementCategory
    var metric: AchievementMetric
    var threshold: Int
    /// A call to action while unearned (label, web path or absolute URL).
    var action: Action? = nil
    var icon: AchievementIcon = .trophy

    struct Action: Hashable, Sendable {
        var label: String
        var href: String
    }
}

/// One achievement against the player's metrics (`EvaluatedAchievement`).
struct EvaluatedAchievement: Hashable, Sendable, Identifiable {
    var def: AchievementDef
    var value: Int
    var earned: Bool
    var fraction: Double
    var id: String { def.id }
}

/// The metric bundle. A nil value is a metric the app couldn't read (a call
/// failed, or the web keeps it to itself): its achievements stay unearned and
/// are never reported as newly earned.
struct AchievementMetrics: Hashable, Sendable {
    var values: [AchievementMetric: Int] = [:]
    subscript(_ m: AchievementMetric) -> Int? {
        get { values[m] }
        set { values[m] = newValue }
    }
}

enum Achievements {
    static let instagramURL = "https://www.instagram.com/patternchess/"
    static let tiktokURL = "https://www.tiktok.com/@patternchess"
    static let youtubeURL = "https://www.youtube.com/channel/UC8FcImbyL8bp-lxk-g_C3hQ"
    static let discordURL = "https://discord.gg/hj6wkHB26V"

    /// `FOLLOW_ACHIEVEMENT_COLUMN`: the follow achievements unlock on the first
    /// click-through, which sets this profile column.
    static let followField: [AchievementMetric: ProfileField] = [
        .followedInstagram: .followedInstagram,
        .followedTiktok: .followedTiktok,
        .followedYoutube: .followedYoutube,
        .joinedDiscord: .joinedDiscord,
    ]

    private static func a(_ id: String, _ title: String, _ description: String, _ category: AchievementCategory,
                          _ metric: AchievementMetric, _ threshold: Int, icon: AchievementIcon = .trophy,
                          action: AchievementDef.Action? = nil) -> AchievementDef {
        AchievementDef(id: id, title: title, description: description, category: category, metric: metric,
                       threshold: threshold, action: action, icon: icon)
    }

    /// `ACHIEVEMENTS`, in the web's order.
    static let all: [AchievementDef] = [
        // Getting set up
        a("connect-lichess", "Lichess Linked", "Connect your Lichess account.", .setup, .connectedLichess, 1),
        a("connect-chesscom", "Chess.com Linked", "Connect your Chess.com account.", .setup, .connectedChesscom, 1),
        a("follow-instagram", "Follow Along", "Follow @patternchess on Instagram for puzzles and updates.", .setup, .followedInstagram, 1,
          action: .init(label: "Follow @patternchess", href: instagramURL)),
        a("follow-tiktok", "Follow on TikTok", "Follow @patternchess on TikTok for daily puzzles.", .setup, .followedTiktok, 1,
          action: .init(label: "Follow @patternchess", href: tiktokURL)),
        a("follow-youtube", "Subscribe on YouTube", "Subscribe to PatternChess on YouTube for daily puzzles.", .setup, .followedYoutube, 1,
          action: .init(label: "Subscribe on YouTube", href: youtubeURL)),
        a("join-discord", "Join the Discord", "Talk chess, share your blunders and solve the daily puzzle on our Discord.", .setup, .joinedDiscord, 1,
          action: .init(label: "Join the Discord", href: discordURL)),
        // Consistency
        a("streak-3", "Getting Started", "Reach a 3-day training streak.", .consistency, .longestStreakDays, 3),
        a("streak-7", "Weekly Habit", "Reach a 7-day training streak.", .consistency, .longestStreakDays, 7),
        a("streak-14", "Fortnight", "Reach a 14-day training streak.", .consistency, .longestStreakDays, 14),
        a("streak-30", "Unstoppable", "Reach a 30-day training streak.", .consistency, .longestStreakDays, 30),
        a("streak-100", "Centennial", "Reach a 100-day training streak.", .consistency, .longestStreakDays, 100),
        a("active-days-30", "Showing Up", "Train on 30 different days.", .consistency, .activeDays, 30, icon: .calendar),
        a("active-days-100", "Clockwork", "Train on 100 different days.", .consistency, .activeDays, 100, icon: .calendar),
        a("time-10h", "Committed", "Put 10 hours into training.", .consistency, .minutesTrained, 600, icon: .clock),
        a("time-50h", "Grinder", "Put 50 hours into training.", .consistency, .minutesTrained, 3000, icon: .clock),
        // Mastery
        a("master-1", "First Mastery", "Master your first position.", .mastery, .mastered, 1),
        a("master-10", "Pattern Hunter", "Master 10 positions.", .mastery, .mastered, 10),
        a("master-25", "Sharp Eye", "Master 25 positions.", .mastery, .mastered, 25),
        a("master-50", "Pattern Master", "Master 50 positions.", .mastery, .mastered, 50),
        a("master-100", "Memory Palace", "Master 100 positions.", .mastery, .mastered, 100),
        a("master-150", "Total Recall", "Master 150 positions.", .mastery, .mastered, 150),
        a("master-300", "Grandmaster Memory", "Master 300 positions.", .mastery, .mastered, 300),
        // Practice
        a("review-1", "First Drill", "Complete your first drill.", .practice, .reviewed, 1),
        a("review-50", "Warmed Up", "Recall 50 positions.", .practice, .reviewed, 50),
        a("review-100", "Centurion", "Recall 100 positions.", .practice, .reviewed, 100),
        a("review-500", "Devoted", "Recall 500 positions.", .practice, .reviewed, 500),
        a("review-1000", "Woodpecker", "Recall 1,000 positions.", .practice, .reviewed, 1000),
        a("review-2500", "Relentless", "Recall 2,500 positions.", .practice, .reviewed, 2500),
        // Openings
        a("opening-review-1", "First Look", "Train one of your opening exits from the Openings tab.", .openings, .openingReviewsOpened, 1,
          icon: .opening, action: .init(label: "See your openings", href: "/openings")),
        a("opening-review-10", "Case Study", "Start opening training from the Openings tab 10 times.", .openings, .openingReviewsOpened, 10, icon: .opening),
        a("opening-drill-1", "Back in Book", "Solve an opening drill on the first try.", .openings, .openingSolved, 1, icon: .opening),
        a("opening-drill-25", "Theory Student", "Solve 25 opening drills.", .openings, .openingSolved, 25, icon: .opening),
        a("opening-drill-100", "Repertoire Builder", "Solve 100 opening drills.", .openings, .openingSolved, 100, icon: .opening),
        a("opening-master-10", "Well Prepared", "Master 10 opening positions.", .openings, .openingMastered, 10, icon: .opening),
        a("book-deep-10", "Booked Up", "Still be in theory at move 10 in 10 games.", .openings, .bookDepthGames, 10, icon: .opening),
        a("book-deep-50", "Deep Prep", "Still be in theory at move 10 in 50 games.", .openings, .bookDepthGames, 50, icon: .opening),
        a("learn-chapter-1", "Study Hall", "Finish a chapter in the Learn library.", .openings, .learnChapters, 1,
          icon: .learn, action: .init(label: "Open Learn", href: "/learn")),
        a("learn-chapter-10", "Bookworm", "Finish 10 Learn chapters.", .openings, .learnChapters, 10, icon: .learn),
        // Endgames
        a("endgame-rescue-1", "First Rescue", "Rescue a dropped point in the endgame trainer.", .endgames, .endgamesRescued, 1,
          icon: .endgame, action: .init(label: "Open endgames", href: "/endgames")),
        a("endgame-rescue-5", "Endgame Medic", "Rescue 5 dropped points in the endgame trainer.", .endgames, .endgamesRescued, 5, icon: .endgame),
        a("endgame-rescue-15", "Point Guard", "Rescue 15 dropped points in the endgame trainer.", .endgames, .endgamesRescued, 15, icon: .endgame),
        a("endgame-playout-10", "Endgame Regular", "Finish 10 endgame play-outs.", .endgames, .endgamePlayouts, 10, icon: .endgame),
        a("endgame-playout-50", "Technique Grinder", "Finish 50 endgame play-outs.", .endgames, .endgamePlayouts, 50, icon: .endgame),
        a("endgame-solved-25", "Converter", "Win or hold 25 endgame reviews.", .endgames, .endgameSolved, 25, icon: .endgame),
        a("endgame-master-1", "Clean Technique", "Master an endgame: clear every review on the ladder.", .endgames, .endgameMastered, 1, icon: .endgame),
        a("endgame-master-10", "Endgame Technician", "Master 10 endgames.", .endgames, .endgameMastered, 10, icon: .endgame),
        // Discovery
        a("filtered-training-1", "Focused Training", "Train a specific focus — an opening, pattern, phase, or situation — from the training picker.", .discovery, .usedTrainingFilter, 1),
        a("share-1", "First Share", "Share a puzzle, GIF or achievement from PatternChess.", .discovery, .sharesCount, 1),
        a("share-5", "Spreading the Word", "Share 5 times from PatternChess.", .discovery, .sharesCount, 5),
        a("share-25", "Ambassador", "Share 25 times from PatternChess.", .discovery, .sharesCount, 25),
        a("invite-1", "Recruiter", "Get a friend to join PatternChess with your invite link.", .discovery, .referralsCount, 1,
          action: .init(label: "Invite a friend", href: "/leaderboards")),
        a("invite-5", "Club Captain", "Bring 5 friends to PatternChess.", .discovery, .referralsCount, 5),
        // Library
        a("games-10", "Building a Vault", "Analyze 10 games.", .library, .gamesAnalyzed, 10),
        a("games-50", "Collector", "Analyze 50 games.", .library, .gamesAnalyzed, 50),
        a("games-100", "Archivist", "Analyze 100 games.", .library, .gamesAnalyzed, 100),
        a("games-250", "Curator", "Analyze 250 games.", .library, .gamesAnalyzed, 250),
        a("blunders-25", "Self-Aware", "Catalogue 25 blunders.", .library, .totalBlunders, 25),
        a("blunders-100", "Know Thy Enemy", "Catalogue 100 blunders.", .library, .totalBlunders, 100),
        a("blunders-250", "Mistake Museum", "Catalogue 250 blunders.", .library, .totalBlunders, 250),
        // Rating
        a("rating-10", "On the Up", "Gain 10 rating points.", .rating, .ratingGained, 10),
        a("rating-20", "Climbing", "Gain 20 rating points.", .rating, .ratingGained, 20),
        a("rating-50", "Breakthrough", "Gain 50 rating points.", .rating, .ratingGained, 50),
        a("rating-100", "Ascending", "Gain 100 rating points.", .rating, .ratingGained, 100),
        a("rating-200", "Soaring", "Gain 200 rating points.", .rating, .ratingGained, 200),
    ]

    /// Metrics the app never shows: Learn isn't released (`RELEASED.learn`), so
    /// its achievements stay hidden, like the web hides them from non-admins.
    static let hiddenMetrics: Set<AchievementMetric> = [.learnChapters]

    /// The achievements the app lists.
    static var shown: [AchievementDef] { all.filter { !hiddenMetrics.contains($0.metric) } }

    static func def(_ id: String) -> AchievementDef? { all.first { $0.id == id } }

    /// `evaluateAchievements`: an unknown metric counts as 0 and is never earned.
    static func evaluate(_ metrics: AchievementMetrics, defs: [AchievementDef] = shown) -> [EvaluatedAchievement] {
        defs.map { d in
            let value = metrics[d.metric] ?? 0
            let known = metrics[d.metric] != nil
            return EvaluatedAchievement(
                def: d, value: value, earned: known && value >= d.threshold,
                fraction: min(1, d.threshold > 0 ? Double(value) / Double(d.threshold) : 1)
            )
        }
    }

    private static func formatMinutes(_ minutes: Int) -> String {
        let total = max(0, minutes)
        let h = total / 60, m = total % 60
        if h == 0 { return "\(m)m" }
        return m == 0 ? "\(h)h" : "\(h)h \(m)m"
    }

    private static func grouped(_ n: Int) -> String {
        let f = NumberFormatter()
        f.numberStyle = .decimal
        f.locale = Locale(identifier: "en_US")
        return f.string(from: NSNumber(value: n)) ?? "\(n)"
    }

    /// `achievementProgressLabel`: "12/50", time metrics with their unit ("9h 41m/10h").
    static func progressLabel(_ a: EvaluatedAchievement) -> String {
        let value = min(a.value, a.def.threshold)
        if a.def.metric == .minutesTrained { return "\(formatMinutes(value))/\(formatMinutes(a.def.threshold))" }
        return "\(grouped(value))/\(grouped(a.def.threshold))"
    }

    /// `RARE_PCT`: below this share an earned achievement is called rare.
    static let rarePct = 5.0

    /// `rarityLabel`: "12% of players", "<1% of players"; nil when unknown.
    static func rarityLabel(_ pct: Double?) -> String? {
        guard let pct else { return nil }
        if pct < 1 { return "<1% of players" }
        if pct >= 10 { return "\(Int(pct.rounded()))% of players" }
        let s = pct == pct.rounded() ? "\(Int(pct))" : String(format: "%.1f", pct)
        return "\(s)% of players"
    }
}

// MARK: - Metric gathering (src/hooks/useAchievements.ts)

/// Blunder-row totals (`getBlunderStats` in src/services/db/stats.ts).
struct BlunderStatTotals: Hashable, Sendable {
    var reviewed = 0
    var attempted = 0
    /// Through the ladder at ≥80% recall (`isMastered`).
    var mastered = 0
    var totalBlunders = 0
    var openingSolved = 0
    var openingMastered = 0
    var endgameSolved = 0
    var endgameMastered = 0

    init(rows: [BlunderStatRow]) {
        for row in rows {
            let c = row.timesCorrect ?? 0
            let a = row.timesAttempted ?? 0
            let cycle = row.cycleNumber ?? 0
            let opening = row.kind == "opening", endgame = row.kind == "endgame"
            reviewed += c
            attempted += a
            totalBlunders += 1
            if opening { openingSolved += c }
            if endgame { endgameSolved += c }
            if cycle >= SpacedRepetition.ladderLength, a > 0, Double(c) / Double(a) >= 0.8 {
                mastered += 1
                if opening { openingMastered += 1 }
                if endgame { endgameMastered += 1 }
            }
        }
    }
}

/// `openings.bookDepthRows` row.
struct BookDepthRow: Codable, Hashable, Sendable {
    var status: String
    var reason: String?
    var ply: Int?
    var bookEndPly: Int?

    enum CodingKeys: String, CodingKey {
        case status, reason, ply
        case bookEndPly = "book_end_ply"
    }

    /// `BOOK_DEPTH_PLY`: move 10.
    static let bookDepthPly = 20

    /// `stayedInBookThrough`.
    func stayedInBook(through minPly: Int = BookDepthRow.bookDepthPly) -> Bool {
        switch status {
        case "in_book":
            return true
        case "user_left":
            let exit = reason == "past_book" ? bookEndPly : ply
            return exit.map { $0 >= minPly } ?? false
        case "theory_end", "opponent_left":
            return bookEndPly.map { $0 >= minPly } ?? true
        default:
            return false
        }
    }
}

/// One rated game for the rating-gain metric (from `games.list`).
struct RatedGamePoint: Hashable, Sendable {
    var platform: String
    var category: TimeControlCategory
    var playedAt: Date
    var rating: Int
}

enum AchievementMetricsBuilder {
    /// `ratingProgressFromGames` → the best net gain (latest − first) of any
    /// (time control × platform) series with ≥3 rated games since joining,
    /// limited to the preferred time controls when any are set.
    static func ratingGained(_ games: [RatedGamePoint], joinedAt: Date?, preferred: [TimeControlCategory]) -> Int {
        let allowed = Set(preferred)
        var buckets: [String: [RatedGamePoint]] = [:]
        for g in games {
            if let joinedAt, g.playedAt < joinedAt { continue }
            guard g.platform == "lichess" || g.platform == "chess.com" else { continue }
            if !allowed.isEmpty, !allowed.contains(g.category) { continue }
            buckets["\(g.category.rawValue)|\(g.platform)", default: []].append(g)
        }
        var best = 0
        for points in buckets.values where points.count >= 3 {
            let sorted = points.sorted { $0.playedAt < $1.playedAt }
            best = max(best, sorted[sorted.count - 1].rating - sorted[0].rating)
        }
        return best
    }

    static func ratedPoints(_ games: [GameRow]) -> [RatedGamePoint] {
        games.compactMap { g in
            guard g.rated == true, let r = g.userRating, let at = g.playedAt.flatMap(ISODate.parse),
                  let p = g.platform, let cat = TimeControlCategory.of(g.timeControl) else { return nil }
            return RatedGamePoint(platform: p, category: cat, playedAt: at, rating: r)
        }
    }

    /// The inputs the app reads; nil = that read failed (its metrics stay unknown).
    struct Inputs {
        var profile: ProfileRow?
        var statRows: [BlunderStatRow]?
        var games: [GameRow]?
        var scenarios: [EndgameScenarioRow]?
        var totals: TrainingTotals?
        var bookDepthRows: [BookDepthRow]?
    }

    /// `useAchievements` metrics.
    static func metrics(_ input: Inputs) -> AchievementMetrics {
        var m = AchievementMetrics()
        if let p = input.profile {
            m[.currentStreakDays] = p.currentStreakDays ?? 0
            m[.longestStreakDays] = p.longestStreakDays ?? 0
            m[.connectedLichess] = (p.lichessUsername ?? "").isEmpty ? 0 : 1
            m[.connectedChesscom] = (p.chesscomUsername ?? "").isEmpty ? 0 : 1
            m[.usedTrainingFilter] = p.usedTrainingFilter == true ? 1 : 0
            m[.followedInstagram] = p.followedInstagram == true ? 1 : 0
            m[.followedTiktok] = p.followedTiktok == true ? 1 : 0
            m[.followedYoutube] = p.followedYoutube == true ? 1 : 0
            m[.joinedDiscord] = p.joinedDiscord == true ? 1 : 0
            m[.sharesCount] = p.sharesCount ?? 0
            m[.referralsCount] = p.referralsCount ?? 0
            m[.openingReviewsOpened] = p.openingReviewsOpened ?? 0
            m[.learnChapters] = p.learnChaptersDone?.count ?? 0
        }
        if let rows = input.statRows {
            let s = BlunderStatTotals(rows: rows)
            m[.reviewed] = s.reviewed
            m[.mastered] = s.mastered
            m[.totalBlunders] = s.totalBlunders
            m[.openingSolved] = s.openingSolved
            m[.openingMastered] = s.openingMastered
            if let scenarios = input.scenarios {
                m[.endgameSolved] = scenarios.reduce(0) { $0 + ($1.timesCorrect ?? 0) } + s.endgameSolved
                // Scenarios have no recall floor: mastered = through the ladder.
                let scenarioMastered = scenarios.filter {
                    SpacedRepetition.srBucket(timesAttempted: $0.timesAttempted ?? 0, lastDrillFailed: $0.lastDrillFailed ?? false,
                                              cycleNumber: $0.cycleNumber ?? 0) == .mastered
                }.count
                m[.endgameMastered] = scenarioMastered + s.endgameMastered
            }
        }
        if let scenarios = input.scenarios {
            m[.endgamesRescued] = scenarios.filter { $0.status == "passed" }.count
            m[.endgamePlayouts] = scenarios.reduce(0) { $0 + ($1.attempts ?? 0) }
        }
        if let games = input.games {
            m[.gamesAnalyzed] = games.count
            if let p = input.profile {
                m[.ratingGained] = ratingGained(
                    ratedPoints(games),
                    joinedAt: p.createdAt.flatMap(ISODate.parse),
                    preferred: TimeControlCategory.parseList(p.preferredTimeControls)
                )
            }
        }
        if let t = input.totals {
            m[.minutesTrained] = t.minutes
            m[.activeDays] = t.activeDays
        }
        if let rows = input.bookDepthRows {
            m[.bookDepthGames] = rows.filter { $0.stayedInBook() }.count
        }
        return m
    }
}

// MARK: - Ranks (src/lib/ranks.ts)

struct Rank: Hashable, Sendable {
    var name: String
    var threshold: Int
}

struct RankProgress: Hashable, Sendable {
    var current: Rank
    var next: Rank?
    var progressIntoTier: Int
    var remainingToNext: Int
    var fraction: Double
}

enum Ranks {
    /// Tiers by mastered positions; the threshold is the minimum to enter.
    static let all: [Rank] = [
        Rank(name: "Pawn", threshold: 0), Rank(name: "Knight", threshold: 10), Rank(name: "Bishop", threshold: 50),
        Rank(name: "Rook", threshold: 150), Rank(name: "Queen", threshold: 400), Rank(name: "Master", threshold: 1000),
        Rank(name: "Transcendent", threshold: 2500),
    ]

    /// `rankFor`.
    static func rankFor(_ mastered: Int) -> RankProgress {
        var idx = 0
        for (i, r) in all.enumerated() {
            if mastered >= r.threshold { idx = i } else { break }
        }
        let current = all[idx]
        guard idx + 1 < all.count else {
            return RankProgress(current: current, next: nil, progressIntoTier: mastered - current.threshold, remainingToNext: 0, fraction: 1)
        }
        let next = all[idx + 1]
        let span = next.threshold - current.threshold
        let into = mastered - current.threshold
        return RankProgress(current: current, next: next, progressIntoTier: into, remainingToNext: next.threshold - mastered,
                            fraction: span > 0 ? Double(into) / Double(span) : 0)
    }
}
