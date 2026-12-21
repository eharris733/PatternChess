#if DEBUG
import SwiftUI

/// Debug builds only: the drill screen on seeded positions, no account or
/// backend (`PC_DEBUG_SHEET=drillfixture`). `PC_DEBUG_DRILL=<state>` plays the
/// moves that lead to a state for screenshots: `miss`, `reveal`, `answer`,
/// `solved`, `opening`, `openingmiss`, `walk` (with `PC_DEBUG_WALK_STEP=1…4`),
/// `end`. Nothing is written anywhere.
enum DrillFixture {
    /// Set while the fixture screen is up: DrillView drills these instead of the queue.
    @MainActor static var items: [BlunderRow]?
    static var state: String? { DebugLaunch.env["PC_DEBUG_DRILL"] }
    static var walkStep: Int { DebugLaunch.env["PC_DEBUG_WALK_STEP"].flatMap(Int.init) ?? 1 }

    static func row(_ json: String) -> BlunderRow {
        try! JSONDecoder().decode(BlunderRow.self, from: Data(json.utf8))
    }

    /// A queen left en prise (Nxd5), a missed mate in one (Qxf7#), and an
    /// opening exit with its book moves.
    static let seed: [BlunderRow] = [
        row(#"""
        {"id":"fx-fork","game_id":"fx-game-1","fen":"r3k2r/ppp2ppp/2n5/3q4/8/2N5/PPP2PPP/R2QKB1R w KQkq - 0 10",
         "move_number":10,"played_move":"f1e2","side_to_move":"white","kind":"tactic","phase":"middlegame",
         "eval_before":950,"eval_after":-60,"eval_swing":45,
         "correct_moves":[{"move":"c3d5","eval":950}],
         "solution_line":{"pv":["c3d5","e8c8","d5e3"],"playedPv":["d5a5","e1g1"]}}
        """#),
        row(#"""
        {"id":"fx-mate","game_id":"fx-game-2","fen":"r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4",
         "move_number":4,"played_move":"h2h3","side_to_move":"white","kind":"tactic","phase":"opening",
         "eval_before":9999,"eval_after":250,"eval_swing":60,
         "correct_moves":[{"move":"h5f7","eval":9999}],
         "solution_line":{"pv":["h5f7"],"playedPv":["f6h5","d1h5"]}}
        """#),
        row(#"""
        {"id":"fx-opening","fen":"rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2",
         "move_number":2,"played_move":"f7f6","side_to_move":"black","kind":"opening","phase":"opening",
         "eval_before":-30,"eval_after":150,
         "correct_moves":[{"move":"b8c6","eval":-30},{"move":"g8f6","eval":-35},{"move":"d7d6","eval":-60}],
         "drill_data":{"openingFamily":"King's Pawn Game","openingName":"King's Pawn Game","source":"book",
           "theoryMoves":[{"uci":"b8c6","san":"Nc6","games":5120,"share":71,"tier":"otb"},
                          {"uci":"g8f6","san":"Nf6","games":1290,"share":18,"tier":"otb"},
                          {"uci":"d7d6","san":"d6","games":560,"share":8,"tier":"otb"}],"v":2}}
        """#),
    ]

    /// `PC_DEBUG_DRILL_SEED=lines`: positions whose answer takes several moves
    /// (the opponent's replies play in between), from real games.
    static let lineSeed: [BlunderRow] = [
        row(#"""
        {"id":"fx-line-mate","game_id":"fx-game-3","fen":"1b2r2r/pp3k1p/2p2p1n/3p1N2/8/1P1P1BP1/P1PK4/4R3 w - - 0 25",
         "move_number":25,"played_move":"f5h6","side_to_move":"white","kind":"tactic","phase":"middlegame",
         "eval_before":9998,"eval_after":200,"eval_swing":50,
         "correct_moves":[{"move":"f3h5","eval":9998}],
         "solution_line":{"pv":["f3h5","f7g8","e1e8"],"playedPv":["f7g6","e1h1"]}}
        """#),
        row(#"""
        {"id":"fx-line-black","game_id":"fx-game-4","fen":"6k1/pp3ppp/1b4q1/1Q6/3N4/N1Pn2P1/1P2r2P/5RK1 b - - 0 30",
         "move_number":30,"played_move":"d3f2","side_to_move":"black","kind":"tactic","phase":"middlegame",
         "eval_before":1150,"eval_after":0,"eval_swing":40,
         "correct_moves":[{"move":"g6e4","eval":1150}],
         "solution_line":{"pv":["g6e4","b5c6","b7c6"]}}
        """#),
        row(#"""
        {"id":"fx-line-long","game_id":"fx-game-5","fen":"3r2r1/1p4k1/5p2/p2Rp2Q/P3q3/2PR1n1P/1P6/5N1K w - - 0 35",
         "move_number":35,"played_move":"h5h6","side_to_move":"white","kind":"tactic","phase":"middlegame",
         "eval_before":9997,"eval_after":-900,"eval_swing":90,
         "correct_moves":[{"move":"d5d7","eval":9997}],
         "solution_line":{"pv":["d5d7","d8d7","d3d7","g7f8","h5f7"]}}
        """#),
        // Two stored answers: Re8+ starts the line, Qh5+ is the other one.
        row(#"""
        {"id":"fx-line-alt","game_id":"fx-game-6","fen":"2b2r1k/p5p1/1qn2p2/3Q4/8/2P1R3/P4PPP/3R2K1 w - - 5 25",
         "move_number":25,"played_move":"e3e1","side_to_move":"white","kind":"tactic","phase":"middlegame",
         "eval_before":517,"eval_after":0,"eval_swing":35,
         "correct_moves":[{"move":"e3e8","eval":517},{"move":"d5h5","eval":500}],
         "solution_line":{"pv":["e3e8","f8e8","d5h5","h8g8","h5e8"]}}
        """#),
    ]

    /// Plays the moves for `state` once the session is up.
    @MainActor
    static func script(_ s: DrillSession, walkthrough: WalkthroughState) async {
        func pause(_ ms: Int) async { try? await Task.sleep(for: .milliseconds(ms)) }
        func play(_ uci: String) { if let m = UCIMove(uci) { s.play(m) } }
        func waitFor(_ ok: () -> Bool) async {
            for _ in 0..<100 where !ok() { await pause(100) }
        }
        await pause(900)
        switch state {
        case "miss":
            s.autoSlideBack = false
            play("f1c4")
            await waitFor { s.phase == .incorrect }
        case "reveal", "answer":
            s.autoSlideBack = false
            s.useEngine = false
            for _ in 0..<DrillCopy.tries {
                play("f1e2")
                await pause(300)
                s.retry()
                await pause(300)
            }
            if state == "answer" {
                await pause(600)
                play("c3d5")
            }
        case "solved":
            play("c3d5")
        case "opening", "openingmiss":
            s.useEngine = false
            play("c3d5"); await pause(400); s.next()
            play("h5f7"); await pause(400); s.next()
            await pause(600)
            if state == "opening" {
                play("b8c6")
            } else {
                s.autoSlideBack = false
                play("a7a6")
            }
        case "walk":
            for _ in 1..<walkStep { walkthrough.next() }
        case "end":
            s.useEngine = false
            s.autoSlideBack = false
            play("c3d5"); await pause(400); s.next()
            play("h2h3"); await pause(400); s.retry(); await pause(300)
            play("h5f7"); await pause(400); s.next()
            play("b8c6"); await pause(400); s.next()
            // The missed one is back: solve it clean.
            await pause(400)
            play("h5f7"); await pause(400); s.next()
        default:
            break
        }
    }
}

/// The fixture screen: DrillView with a signed-out model, as a full-screen drill.
struct DrillFixtureView: View {
    @State private var app = AppModel(signedOut: true)
    @State private var router = AppRouter()
    @State private var sync = SyncCoordinator()

    /// `PC_DEBUG_SIZE=375x581`: the room a smaller phone has (an iPhone SE, with the tab bar).
    private static let size: CGSize? = {
        let n = (DebugLaunch.env["PC_DEBUG_SIZE"] ?? "").split(separator: "x").compactMap { Double($0) }
        return n.count == 2 ? CGSize(width: n[0], height: n[1]) : nil
    }()

    init() {
        DrillFixture.items = DebugLaunch.env["PC_DEBUG_DRILL_SEED"] == "lines" ? DrillFixture.lineSeed : DrillFixture.seed
        if DrillFixture.state == "walk" { DrillWalkthrough.markPending() }
    }

    var body: some View {
        NavigationStack {
            DrillView(focus: .due)
                .frame(width: Self.size?.width, height: Self.size?.height)
        }
        .environment(app)
        .environment(router)
        .environment(sync)
    }
}
#endif
