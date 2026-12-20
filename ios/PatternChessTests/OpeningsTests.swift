import XCTest
@testable import PatternChess

/// openingPicks.test.ts, openingFocus.test.ts, openingTable.test.ts and the
/// openings screen's report.
final class OpeningsTests: XCTestCase {
    private func drill(_ id: String, _ family: String?, _ turn: String, due: TimeInterval = 0, cycle: Int = 0) -> BlunderRow {
        let data = family.map { #"{"openingFamily":"\#($0)"}"# } ?? "null"
        return try! JSONDecoder().decode(BlunderRow.self, from: Data(#"""
        {"id":"\#(id)","kind":"opening","fen":"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR \#(turn) KQkq - 0 1","played_move":"e2e4","move_number":1,"side_to_move":"white",
         "cycle_number":\#(cycle),"times_attempted":\#(cycle),"times_correct":\#(cycle),
         "drill_data":\#(data),"next_drill_at":"\#(ISODate.format(Date(timeIntervalSince1970: due)))"}
        """#.utf8))
    }

    private func row(_ key: String, _ games: Int) -> OpeningTable.Row { .init(key: key, games: games, wins: games / 2) }

    // MARK: openingPicks

    func testTheSessionsOpening() {
        XCTAssertEqual(OpeningPicks.sessionKey([drill("a", "French Defense", "b"), drill("b", "French Defense", "b")]), "French Defense|b")
        XCTAssertNil(OpeningPicks.sessionKey([drill("a", "French Defense", "b"), drill("b", "English Opening", "w")]))
        XCTAssertNil(OpeningPicks.sessionKey([drill("a", "French Defense", "b"), drill("b", "French Defense", "w")]))
        XCTAssertNil(OpeningPicks.sessionKey([drill("a", nil, "b")]))
        XCTAssertNil(OpeningPicks.sessionKey([]))
    }

    func testPicksListOpeningsWithDrillsMostPlayedFirst() {
        let drills = [drill("a", "English Opening", "w"), drill("b", "French Defense", "b"), drill("c", "French Defense", "b")]
        XCTAssertEqual(OpeningPicks.picks(drills, rows: [row("French Defense|b", 22), row("English Opening|w", 18), row("Scotch Game|w", 40)]), [
            .init(key: "French Defense|b", games: 22, wonPct: 50, drills: 2),
            .init(key: "English Opening|w", games: 18, wonPct: 50, drills: 1),
        ])
        XCTAssertEqual(OpeningPicks.picks([drill("a", "Bird Opening", "w"), drill("b", "French Defense", "b")],
                                          rows: [row("French Defense|b", 3)]).map(\.key), ["French Defense|b", "Bird Opening|w"])
    }

    func testKeepGoingStaysOnTheOpening() {
        let drills = [drill("played", "French Defense", "b", due: 1), drill("late", "French Defense", "b", due: 50),
                      drill("soon", "French Defense", "b", due: 10), drill("other", "English Opening", "w")]
        let s = OpeningPicks.session(drills, key: "French Defense|b", justPlayed: ["played"])
        XCTAssertEqual(s?.ids, ["soon", "late", "played"])
        XCTAssertEqual(s?.label, "French Defense")
        let many = (0..<30).map { drill("d\($0)", "French Defense", "b", due: Double($0)) }
        XCTAssertEqual(OpeningPicks.session(many, key: "French Defense|b", justPlayed: [])?.ids.count, OpeningPicks.sessionSize)
        XCTAssertNil(OpeningPicks.session(many, key: "English Opening|w", justPlayed: []))
    }

    // MARK: openingFocus

    private func focus(_ json: String) throws -> OpeningFocus { try JSONDecoder().decode(OpeningFocus.self, from: Data(json.utf8)) }

    func testSanitizeKeepsValidKeys() throws {
        XCTAssertEqual(try focus(#"{"working":["Caro-Kann Defense|b","Caro-Kann Defense|b","|w","x|z","nobar",3],"out":["Vienna Game|w"]}"#),
                       OpeningFocus(working: ["Caro-Kann Defense|b"], out: ["Vienna Game|w"]))
        XCTAssertEqual(try focus(#"{"working":["A|w","B|b"],"out":["A|w"]}"#), OpeningFocus(working: ["B|b"], out: ["A|w"]))
        let many = (0..<100).map { JSONValue.string("Opening \($0)|w") }
        XCTAssertEqual(OpeningFocus.sanitize(working: many, out: []).working.count, OpeningFocus.maxKeys)
        XCTAssertEqual(try focus(#"{"working":["\#(String(repeating: "x", count: 200))|w"]}"#), OpeningFocus())
        XCTAssertThrowsError(try focus("[\"A|w\"]"))
    }

    func testLeavingAnOpeningOutAndBack() {
        var f = OpeningFocus.setting(OpeningFocus(working: ["A|w"]), key: "A|w", leftOut: true)
        XCTAssertEqual(f, OpeningFocus(out: ["A|w"]))
        XCTAssertTrue(f.isLeftOut("A|w"))
        XCTAssertEqual(OpeningFocus(rpc: f.rpcValue), f, "the patch applied locally is what was sent")
        f = .setting(f, key: "A|w", leftOut: false)
        XCTAssertEqual(f, OpeningFocus())
    }

    func testAProfileWithAnOddFocusStillLoads() throws {
        let p = try JSONDecoder().decode(ProfileRow.self, from: Data(#"{"id":"u","opening_focus":"junk"}"#.utf8))
        XCTAssertNil(p.openingFocus)
    }

    func testPlanDrillsDropLeftOutAndPutTheMostPlayedFirst() {
        XCTAssertEqual(OpeningKey.of(drill("1", "Caro-Kann Defense", "b")), "Caro-Kann Defense|b")
        XCTAssertNil(OpeningKey.of(drill("1", nil, "w")))
        let list = [drill("vienna", "Vienna Game", "w"), drill("sicilian", "Sicilian Defense", "b"), drill("caro", "Caro-Kann Defense", "b"),
                    drill("unknown", nil, "w"), drill("caro2", "Caro-Kann Defense", "b")]
        let games = ["Caro-Kann Defense|b": 31, "Vienna Game|w": 9, "Sicilian Defense|b": 50]
        XCTAssertEqual(OpeningKey.planDrills(list, focus: .init(working: ["Vienna Game|w"], out: ["Sicilian Defense|b"]), games: games).map(\.id),
                       ["caro", "caro2", "vienna", "unknown"])
        let two = [drill("a", "Sicilian Defense", "b"), drill("b", "Vienna Game", "w")]
        XCTAssertEqual(OpeningKey.planDrills(two, focus: nil).map(\.id), ["a", "b"])
        XCTAssertEqual(OpeningKey.planDrills(two, focus: .init(out: ["Sicilian Defense|w"])).map(\.id), ["a", "b"])
    }

    // MARK: openingTable

    private func g(_ family: String?, _ side: BoardSide, _ outcome: String?, _ cat: TimeControlCategory? = .rapid, day: Int = 0) -> OpeningTable.Game {
        .init(family: family, side: side, category: cat, outcome: outcome, playedAt: Date(timeIntervalSince1970: Double(day) * 86_400))
    }

    func testTheTableGroupsByFamilyAndColour() {
        let t = OpeningTable.make([
            g("Caro-Kann Defense", .black, "loss"), g("Caro-Kann Defense", .black, "win"), g("Caro-Kann Defense", .black, "draw"),
            g("Caro-Kann Defense", .white, "win"), g("Vienna Game", .white, "win"), g("Vienna Game", .white, "win"),
            g(nil, .white, "win"), g("Vienna Game", .white, nil),
        ], preferred: [])
        XCTAssertNil(t.timeControls)
        XCTAssertEqual(t.rows.map(\.key), ["Caro-Kann Defense|b", "Vienna Game|w", "Caro-Kann Defense|w"])
        XCTAssertEqual(t.rows.map { [$0.games, $0.wins, $0.draws, $0.losses] }, [[3, 1, 1, 1], [2, 2, 0, 0], [1, 1, 0, 0]])
        XCTAssertEqual(OpeningTable.wonPct(games: 3, wins: 1), 33)
        XCTAssertNil(OpeningTable.wonPct(games: 0, wins: 0))
    }

    func testTheLastTenResultsOldestFirst() {
        let games = (0..<12).map { g("Sicilian Defense", .black, $0 < 2 ? "draw" : $0 % 2 == 1 ? "win" : "loss", day: 30 - $0) }
        let recent = OpeningTable.make(games, preferred: []).rows[0].recent
        XCTAssertEqual(recent.count, 10)
        XCTAssertEqual(Array(recent.suffix(2)), ["D", "D"])
    }

    func testTheTableNarrowsToThePickedTimeControls() {
        let games = [g("A", .white, "win", .blitz), g("B", .white, "win"), g("B", .white, "loss", nil)]
        let rapid = OpeningTable.make(games, preferred: [.rapid])
        XCTAssertEqual(rapid.timeControls, [.rapid])
        XCTAssertEqual(rapid.rows.map(\.key), ["B|w"])
        XCTAssertNil(OpeningTable.make(games, preferred: [.classical]).timeControls)
        XCTAssertNil(OpeningTable.make(games, preferred: TimeControlCategory.allCases).timeControls)
        XCTAssertEqual(OpeningTable.words([.blitz, .rapid]), "blitz and rapid")
    }

    // MARK: The report

    private func exit(_ id: String, _ uci: String, lost: Double?, cls: String?, day: Int, blunder: String? = nil, status: String = "user_left") throws -> OpeningDeviationRow {
        try JSONDecoder().decode(OpeningDeviationRow.self, from: Data(#"""
        {"id":"\#(id)","game_id":"g\#(id)","status":"\#(status)","user_color":"black","move_number":4,"opening_family":"French Defense",
         "fen_before":"rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 4","epd_before":"epd","played_uci":"\#(uci)","played_san":"h6",
         "reason":"not_in_book","chances_lost":\#(lost.map { "\($0)" } ?? "null"),"classification":\#(cls.map { "\"\($0)\"" } ?? "null"),
         "evaluated_at":\#(lost == nil ? "null" : "\"2026-01-01T00:00:00.000Z\""),"blunder_id":\#(blunder.map { "\"\($0)\"" } ?? "null"),
         "created_at":"2026-01-0\#(day)T00:00:00.000Z"}
        """#.utf8))
    }

    func testTheSameExitCountsOnceWithItsGames() throws {
        let rows = [
            try exit("1", "h7h6", lost: 20, cls: "mistake", day: 1, blunder: "d1"),
            try exit("2", "h7h6", lost: 10, cls: "inaccuracy", day: 2),
            try exit("3", "a7a6", lost: 2, cls: "good", day: 3),
            try exit("4", "b7b6", lost: nil, cls: nil, day: 4),
            try exit("5", "h7h6", lost: 10, cls: "mistake", day: 5, status: "skipped"),
        ]
        let s = OpeningReport.summarize(rows)
        XCTAssertEqual(s.map(\.key), ["French Defense|b"])
        XCTAssertEqual(s[0].games, 4)
        XCTAssertEqual(s[0].pendingEvals, 1)
        let top = s[0].leaks[0]
        XCTAssertEqual([top.count, Int(top.avgChancesLost ?? 0)], [2, 15])
        XCTAssertEqual(top.worst, .mistake)
        XCTAssertEqual(top.blunderId, "d1")
        XCTAssertEqual(top.moveLabel, "4...h6")

        let table = OpeningTable.Table(rows: [.init(key: "English Opening|w", games: 9, wins: 3), .init(key: "French Defense|b", games: 4, wins: 1)])
        let entries = OpeningReport.entries(deviations: rows, drills: [drill("d1", "French Defense", "b")], table: table)
        XCTAssertEqual(entries.map(\.key), ["English Opening|w", "French Defense|b"])
        XCTAssertEqual(entries[0].state, "nothing to fix")
        XCTAssertEqual(entries[1].leaks.count, 2, "a sound exit isn't listed")
        XCTAssertEqual(entries[1].state, "1 to fix")
        XCTAssertEqual(entries[1].summary, "You played it in 4 games. You won 25% of them. 1 move to fix.")
        let done = OpeningReport.entries(deviations: rows, drills: [drill("d1", "French Defense", "b", cycle: 4)], table: table)[1]
        XCTAssertEqual(done.state, "1/1 mastered")
        XCTAssertEqual(done.toDrill.map(\.id), ["d1"], "all mastered: drill them all again")
    }

    func testEveryCardHasItsOpeningsBoard() {
        XCTAssertGreaterThan(OpeningReport.boards.count, 100)
        XCTAssertNotEqual(OpeningReport.boardFen("French Defense"), OpeningReport.boardFen("no such opening"))
    }
}

/// solutionLine.test.ts: the drill stops once the position is won.
final class SettledLineTests: XCTestCase {
    private let queen = "rnb1kbnr/ppp1pppp/8/3q4/8/2N5/PPPP1PPP/R1BQKBNR w KQkq - 0 1"

    func testWinningTheQueenEndsTheDrill() {
        XCTAssertEqual(DrillLine.compute(fen: queen, pv: ["c3d5", "e7e6", "d5c7"], evalBefore: 350).userMoveCount, 1)
    }

    func testAMateKeepsGoing() {
        XCTAssertEqual(DrillLine.compute(fen: queen, pv: ["c3d5", "e7e6", "d5c7"], evalBefore: 9996).userMoveCount, 2)
    }

    func testACaptureThatGivesThePieceBackIsNotSettled() {
        let fen = "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 1"
        XCTAssertEqual(DrillLine.compute(fen: fen, pv: ["c4f7", "e8f7", "f3g5"], evalBefore: 350).userMoveCount, 2)
    }
}
