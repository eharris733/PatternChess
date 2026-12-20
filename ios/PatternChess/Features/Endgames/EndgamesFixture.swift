#if DEBUG
import SwiftUI

/// Debug-only: the Endgames screen on seeded scenarios with no backend
/// (`PC_ENDGAMES_FIXTURE=1`; add `PC_RESET_ENDGAMES_INTRO=1` to see the
/// first play-out's bubble again). Nothing is written anywhere: results stay on
/// the phone for this launch. The bot and the judge are the real ones.
enum EndgamesFixture {
    static var active: Bool { DebugLaunch.env["PC_ENDGAMES_FIXTURE"] == "1" }
    static let userId = "endgames-fixture"
    static let rating = 1500

    /// game id → opponent.
    static let opponents: [String: String] = ["g1": "temp17", "g2": "knightowl", "g3": "pawnstorm88", "g4": "Rookie_92"]

    static let facts = EndgameFact.facts(
        Array(repeating: ("rook:level", "loss"), count: 8) + Array(repeating: ("rook:level", "draw"), count: 7))
    static let learned: Set<String> = ["philidor"]

    static var rows: [EndgameScenarioRow] {
        let tomorrow = ISODate.format(Date().addingTimeInterval(86_400 * 2))
        let json = """
        [
          {"id":"fx-minor","game_id":"g4","start_fen":"8/8/4k3/8/2B5/4K3/4P3/8 w - - 0 1","user_color":"white",
           "deserved_result":"win","actual_result":"draw","status":"pending","created_at":"2026-12-01T10:00:00.000Z"},
          {"id":"fx-queen","game_id":"g1","start_fen":"7k/8/5K2/8/8/8/8/1Q6 w - - 0 1","user_color":"white",
           "deserved_result":"win","actual_result":"draw","status":"pending","created_at":"2026-12-02T10:00:00.000Z"},
          {"id":"fx-rook","game_id":"g2","start_fen":"8/5k2/8/4p3/8/4K3/r7/4R3 w - - 0 1","user_color":"white",
           "deserved_result":"draw","actual_result":"loss","status":"failed","attempts":1,"cycle_number":1,
           "times_attempted":1,"times_correct":0,"next_drill_at":"\(tomorrow)","created_at":"2026-12-03T10:00:00.000Z"},
          {"id":"fx-pawn","game_id":"g3","start_fen":"8/5k2/8/8/8/8/4PPK1/8 b - - 0 1","user_color":"black",
           "deserved_result":"draw","actual_result":"loss","status":"pending","created_at":"2026-12-04T10:00:00.000Z"}
        ]
        """
        return (try? JSONDecoder().decode([EndgameScenarioRow].self, from: Data(json.utf8))) ?? []
    }
}

/// The Endgames cover as SignedInRoot shows it, signed out and on the fixture.
struct EndgamesFixtureRoot: View {
    @State private var app = AppModel(signedOut: true)
    @State private var router = AppRouter()
    @State private var sync = SyncCoordinator()

    init() {
        if DebugLaunch.env["PC_RESET_ENDGAMES_INTRO"] == "1" { EndgamesIntro.reset(userId: EndgamesFixture.userId) }
    }

    var body: some View {
        EndgamesView()
        .environment(app)
        .environment(router)
        .environment(sync)
    }
}
#endif
