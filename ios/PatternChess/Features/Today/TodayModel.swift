import Foundation
import Observation

/// One "New today" item on the plan-done line (`useNewToday`).
struct NewTodayItem: Identifiable, Equatable, Sendable {
    enum Kind: String, Sendable { case path, achievement, leaderboard }
    var id: String
    var kind: Kind
    var pill: String
    var line: String

    /// The details' left column (`NEW_LABEL`).
    var kindLabel: String {
        switch kind {
        case .path: "Path"
        case .achievement: PlanCopy.newTodayAchievement
        case .leaderboard: "Leaderboards"
        }
    }
}

/// Today's extras: path rungs, what's new today. Pure, so it's tested.
enum NewToday {
    /// `PATH_RUNGS` (src/lib/progression.ts).
    static let pathRungs = [10, 25, 50, 100, 200, 350, 500, 750, 1000]
    /// A leaderboard rank shows only inside this week's top 10 (`TOP_RANK`).
    static let topRank = 10

    /// The highest rung crossed today: `trained` lifetime positions, `today` of them today.
    static func rungCrossedToday(trained: Int, today: Int) -> Int? {
        let before = trained - today
        return pathRungs.last { $0 > before && $0 <= trained }
    }

    /// Achievements earned today on this device: the first read of a day keeps
    /// what was already earned as the baseline (`pc:ach-day:<uid>`), so only
    /// what is earned after it counts. Returns the record to store and the ids.
    static func achievementsToday(stored: DayBaseline?, today: String, earned: Set<String>) -> (record: DayBaseline, ids: Set<String>) {
        guard let stored, stored.date == today else { return (DayBaseline(date: today, ids: earned.sorted()), []) }
        return (stored, earned.subtracting(stored.ids))
    }

    struct DayBaseline: Codable, Equatable, Sendable {
        var date: String
        var ids: [String]
    }

    static func items(
        plan: DailyPlan, trained: Int?, achievementsToday: [AchievementDef], weekRank: Int?
    ) -> [NewTodayItem] {
        var out: [NewTodayItem] = []
        if let trained, let rung = rungCrossedToday(trained: trained, today: plan.drillsToday) {
            out.append(NewTodayItem(id: "path-\(rung)", kind: .path, pill: PlanCopy.pathPill(rung), line: PlanCopy.pathLine(rung)))
        }
        for a in achievementsToday {
            out.append(NewTodayItem(id: "ach-\(a.id)", kind: .achievement, pill: a.title, line: a.description))
        }
        if let rank = weekRank, rank <= topRank {
            out.append(NewTodayItem(id: "leaderboard", kind: .leaderboard, pill: PlanCopy.rankPill(rank), line: PlanCopy.rankLine(rank)))
        }
        return out
    }
}

/// What Today reads beyond the plan's counts: the goal line, the numbers
/// behind "Your game", a game to review, this week's leaderboard rank and the
/// achievements earned today.
@MainActor
@Observable
final class TodayModel {
    private(set) var goalLine: GoalLine?
    private(set) var goalLoaded = false
    private(set) var facts: GameFacts?
    /// The best course for the player's games, and the rating tournaments' sections go by.
    private(set) var courseMatch: Course?
    private(set) var otbRating: Int?
    private(set) var reviewCandidate: ReviewCandidate?
    private(set) var weekRank: Int?
    private(set) var achievementsToday: [AchievementDef] = []
    /// A Debug fixture filled it: never load over it.
    private(set) var fixed = false

    /// The goal line and "Your game". A failed read keeps what is on screen.
    func load(_ app: AppModel) async {
        guard !fixed, !app.isSignedOut, let profile = app.profile else { return }
        async let blunderRows = try? API.allBlunderStatRows()
        async let motifs = try? API.motifCounts()
        async let deviations = try? API.openingDeviations()
        async let scenarios = try? API.endgameScenarios()
        let games = try? await API.allGameStatRows()
        guard !fixed else { return }
        setGoal(games, profile: profile)
        let (b, m, d, s) = await (blunderRows, motifs, deviations, scenarios)
        guard !Task.isCancelled, !fixed else { return }
        guard let games, let b else {
            if facts == nil { facts = GameFacts() }
            return
        }
        let own = EndgameScenarioStore.shared.trainable(s ?? [])
        let preferred = TimeControlCategory.parseList(profile.preferredTimeControls)
        let exits = d ?? []
        let made = await Task.detached {
            GameFacts.from(blunders: b, games: games, motifs: m, deviations: exits, scenarios: own, preferred: preferred)
        }.value
        guard !Task.isCancelled, !fixed else { return }
        facts = made
        otbRating = Self.otbRating(games)
        courseMatch = matchCourse(app, games: games, counts: m, deviations: exits, scenarios: own)
    }

    /// `useProxyRating`: the slowest time control the player actually plays, its best current rating.
    static func otbRating(_ games: [GameStatRow]) -> Int? {
        let rows = games.map(GoalLineRow.init).filter { $0.rated != false && $0.playedAt != nil && $0.userRating != nil }
        for tc in [TimeControlCategory.classical, .rapid, .blitz, .bullet] {
            let byPlatform = Dictionary(grouping: rows.filter { $0.category == tc }) { $0.platform ?? "" }
            let latest = byPlatform.values.compactMap { $0.max { $0.playedAt! < $1.playedAt! }?.userRating }
            if let best = latest.max() { return best }
        }
        return nil
    }

    private func matchCourse(
        _ app: AppModel, games: [GameStatRow], counts: MotifCounts?, deviations: [OpeningDeviationRow], scenarios: [EndgameScenarioRow]
    ) -> Course? {
        var input = CourseMatch.Input()
        let costly = Dictionary(grouping: deviations.filter { $0.status == "user_left" && $0.chancesLost != nil && $0.classification != "good" }) {
            "\($0.openingFamily ?? "")|\($0.userColor ?? "")"
        }
        input.openings = Dictionary(grouping: games.filter { $0.openingFamily != nil }) { "\($0.openingFamily ?? "")|\($0.userColor ?? "")" }
            .map { key, list in
                .init(family: list[0].openingFamily ?? "", color: list[0].userColor, games: list.count, costlyExits: costly[key]?.count ?? 0)
            }
        input.motifs = counts?.counts ?? [:]
        input.phases = (facts?.phases ?? [:]).mapValues(\.count)
        input.endgameTypes = Dictionary(grouping: scenarios) { EndgameType.classify(fen: $0.startFen) }.mapValues(\.count)
        input.finished = Set(app.courses.courses.filter { c in
            let done = app.courses.done(c.slug).count
            return done > 0 && done >= c.days.count
        }.map(\.slug))
        return CourseMatch.best(app.courses.courses, input)
    }

    private func setGoal(_ rows: [GameStatRow]?, profile: ProfileRow) {
        goalLoaded = true
        guard let rows else { return }
        goalLine = GoalLine.from(
            rows.map(GoalLineRow.init), target: profile.ratingTarget,
            preferred: TimeControlCategory.parseList(profile.preferredTimeControls)
        )
    }

    func loadReview() async {
        guard !fixed else { return }
        reviewCandidate = try? await API.reviewCandidate()
    }

    func loadRank() async {
        guard !fixed else { return }
        weekRank = (try? await API.leaderboard(metric: .solved, window: .week))?.me?.rank
    }

    /// Reads today's earned achievements against the day's baseline.
    func updateAchievementsToday(_ app: AppModel) {
        guard !fixed, let uid = app.profile?.id else { return }
        let ach = AchievementsModel.shared
        guard ach.ready, ach.userId == uid else { return }
        let key = "pc:ach-day:\(uid)"
        let stored = UserDefaults.standard.data(forKey: key).flatMap { try? JSONDecoder().decode(NewToday.DayBaseline.self, from: $0) }
        let result = NewToday.achievementsToday(stored: stored, today: app.plan.today, earned: ach.earnedIds)
        if result.record != stored, let data = try? JSONEncoder().encode(result.record) {
            UserDefaults.standard.set(data, forKey: key)
        }
        achievementsToday = Achievements.all.filter { result.ids.contains($0.id) }
    }

    #if DEBUG
    /// Screenshots without a backend (`PC_DEBUG_FIXTURE`).
    func fill(facts: GameFacts, goalLine: GoalLine?, review: ReviewCandidate?, weekRank: Int?, achievementsToday: [AchievementDef]) {
        fixed = true
        self.facts = facts
        self.goalLine = goalLine
        goalLoaded = true
        reviewCandidate = review
        self.weekRank = weekRank
        self.achievementsToday = achievementsToday
    }
    #endif
}
