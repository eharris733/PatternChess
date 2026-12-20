#if DEBUG
import SwiftUI

/// Debug-only: Today and the plan hand-off on made-up numbers, for
/// screenshots without a local API (`PC_DEBUG_FIXTURE`, see ios/README.md).
///
/// - `today`: the plan in progress (the focus, openings, next)
/// - `today-done`: the finished plan with New today and Recommended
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
        func ids(_ n: Int) -> [String] { (0..<n).map { "fixture-\($0)" } }
        var f = GameFacts()
        f.motifs = [.init(motif: .missedFork, count: 24), .init(motif: .leftPieceHanging, count: 19), .init(motif: .allowedPin, count: 11),
                    .init(motif: .missedMate, count: 7), .init(motif: .backRankWeakness, count: 4)]
        f.tagged = 80
        f.phases = [.opening: ids(18), .middlegame: ids(61), .endgame: ids(34)]
        f.band = "1400-1799"
        f.benchmark = GameStats.phaseBenchmark(band: f.band)
        f.openings = [.init(key: "Caro-Kann Defense|b", games: 41, wins: 22, draws: 4, losses: 15),
                      .init(key: "Italian Game|w", games: 33, wins: 15, draws: 2, losses: 16)]
        f.openingToFix = .init(family: "Caro-Kann Defense", side: .black, moves: 4)
        f.endgames = .init(wins: 9, draws: 4, openWins: 6, openDraws: 3)
        f.endgameType = (.rook, 7)
        f.states = [.missedWin: ids(23), .roughlyEqual: ids(58), .alreadyLosing: ids(32)]
        f.clocked = 113
        f.lowTime = ids(17)
        f.lowTimeByPhase = [.middlegame: 6, .endgame: 11]
        f.longThinks = ids(5)
        f.pace = [.opening: 4, .middlegame: 11, .endgame: 6]
        f.timedMoves = 900
        f.ladder = [.new: 62, .learning: 31, .tryAgain: 8, .mastered: 12]
        fill(
            facts: f,
            goalLine: GoalLine(tc: .blitz, platform: "lichess", current: 1742, target: 1870, weekChange: 22),
            review: done ? ReviewCandidate(gameId: "fixture", opponent: "Magnus_fan_88") : nil,
            weekRank: done ? 4 : nil,
            achievementsToday: done ? Achievements.all.filter { $0.id == "streak-7" } : []
        )
    }
}
#endif
