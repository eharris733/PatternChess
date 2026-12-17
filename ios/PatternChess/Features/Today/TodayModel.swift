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
            out.append(NewTodayItem(id: "path-\(rung)", kind: .path, pill: PlanCopy.pathPill(rung), line: PlanCopy.pathPill(rung) + "."))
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

/// What Today reads beyond the plan's counts: the goal line, a game to
/// review, this week's leaderboard rank and the achievements earned today.
@MainActor
@Observable
final class TodayModel {
    private(set) var goalLine: GoalLine?
    private(set) var goalLoaded = false
    private(set) var reviewCandidate: ReviewCandidate?
    private(set) var weekRank: Int?
    private(set) var achievementsToday: [AchievementDef] = []
    /// A Debug fixture filled it: never load over it.
    private(set) var fixed = false

    func loadGoal(_ app: AppModel) async {
        guard !fixed, !app.isSignedOut, let profile = app.profile else { return }
        guard let rows = try? await API.allGameStatRows() else {
            goalLoaded = true
            return
        }
        goalLine = GoalLine.from(
            rows.map(GoalLineRow.init), target: profile.ratingTarget,
            preferred: TimeControlCategory.parseList(profile.preferredTimeControls)
        )
        goalLoaded = true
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
    func fill(goalLine: GoalLine?, review: ReviewCandidate?, weekRank: Int?, achievementsToday: [AchievementDef]) {
        fixed = true
        self.goalLine = goalLine
        goalLoaded = true
        reviewCandidate = review
        self.weekRank = weekRank
        self.achievementsToday = achievementsToday
    }
    #endif
}
