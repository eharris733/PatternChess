#if DEBUG
import SwiftUI

/// Debug-only: Today and the plan hand-off on made-up numbers, for
/// screenshots without a local API (`PC_DEBUG_FIXTURE`, see ios/README.md).
///
/// - `today`: the plan in progress (Blunders 4/10 next, Play locked)
/// - `today-done`: the finished plan with New today, Explore and Change my plan
/// - `today-change`: the same with Change my plan open
/// - `handoff`: the hand-off after the Blunders step
/// - `reward` / `rewards`: Today with one reward (Use it now, Later) or several
struct TodayFixtureRoot: View {
    let mode: String
    @State private var app = AppModel()
    @State private var sync = SyncCoordinator()
    @State private var ready = false
    @Environment(AppRouter.self) private var router

    var body: some View {
        @Bindable var router = router
        Group {
            if !ready {
                Color.clear
            } else if mode == "handoff" {
                let plan = app.plan
                PlanInterstitialView(
                    doneLine: PlanRun.doneLine(.train, plan: plan),
                    nextTitle: PlanRun.copy(.openings, plan: plan).title,
                    icon: .openings,
                    action: PlanRun.copy(.openings, plan: plan).action,
                    onGo: {},
                    onStop: {}
                )
            } else {
                MainTabs(selection: $router.tab) { tab in
                    switch tab {
                    case .today: AnyView(NavigationStack { TodayView() })
                    default: AnyView(Color.clear.pcScreen())
                    }
                }
            }
        }
        .environment(app)
        .environment(sync)
        .onAppear(perform: load)
    }

    private func load() {
        guard !ready else { return }
        let done = mode.hasPrefix("today-done") || mode == "today-change"
        let handoff = mode == "handoff"
        let today = LocalDate.localDate(tz: LocalDate.detectTimezone())
        // Trained yesterday: the streak is alive, today not yet counted.
        let yesterday = LocalDate.localDate(tz: LocalDate.detectTimezone(), date: Date().addingTimeInterval(-86_400))
        let profileJSON: [String: Any] = [
            "id": "fixture-\(mode)",
            "display_name": "Sam Carter",
            "lichess_username": "samcarter",
            "commitment_level": "regular",
            "daily_positions_goal": 10,
            "daily_games_goal": 1,
            "current_streak_days": done ? 6 : 5,
            "longest_streak_days": 12,
            "last_drill_local_date": done || handoff ? today : yesterday,
            "timezone": LocalDate.detectTimezone(),
            "streak_freezes": 1,
            "preferred_time_controls": ["blitz", "rapid"],
            "onboarding_answers": ["v": 1, "target": ["tc": "blitz", "rating": 1870, "from": 1720], "focus": ["openings", "endgames"]],
        ]
        guard let data = try? JSONSerialization.data(withJSONObject: profileJSON),
              let profile = try? JSONDecoder().decode(ProfileRow.self, from: data)
        else { return }
        let counts = TodayCounts(
            localDate: today, tz: LocalDate.detectTimezone(),
            resetsAt: DailyLimit.nextLocalMidnight(tz: LocalDate.detectTimezone()),
            positionsToday: done || handoff ? 10 : 4,
            openingReviewsToday: done ? 3 : 0,
            endgamePlayoutsToday: done ? 2 : 0,
            gamesPlayedToday: done ? 1 : 0,
            dueTrain: done ? 0 : 12, dueOpenings: done ? 0 : 2, dueEndgames: done ? 0 : 1,
            upcomingTrain: done ? 8 : nil,
            openingDrillCount: 6, endgameScenarioCount: 5,
            totalPositions: done ? 104 : 98
        )
        app.loadFixture(profile: profile, counts: counts, totals: TrainingTotals(minutes: 240, activeDays: 19, positions: counts.totalPositions), gameCount: 212)
        switch mode {
        case "reward": RewardRevealModel.shared.add(Rewards.all.filter { $0.id == "rung-100-tournament" })
        case "rewards": RewardRevealModel.shared.add(Rewards.all.filter { ["rung-25-chessnut", "rung-50-beanie", "rung-50-freeze"].contains($0.id) })
        default: break
        }
        ready = true
    }
}

extension TodayModel {
    /// The fixture's goal line, review and New today.
    func fillFixture(done: Bool) {
        fill(
            goalLine: GoalLine(tc: .blitz, platform: "lichess", current: 1742, target: 1870, weekChange: 22),
            review: done ? ReviewCandidate(gameId: "fixture", opponent: "Magnus_fan_88") : nil,
            weekRank: done ? 4 : nil,
            achievementsToday: done ? Achievements.all.filter { $0.id == "streak-7" } : []
        )
    }
}
#endif
