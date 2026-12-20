import XCTest
@testable import PatternChess

/// The numbers behind "Your game", the tournaments row and the course match.
final class YourGameTests: XCTestCase {
    private func decode<T: Decodable>(_ json: String) throws -> T { try JSONDecoder().decode(T.self, from: Data(json.utf8)) }

    /// Blitz 3+0: the player is White. Blunder on move 4 with 12s left; move 5 takes 40s.
    private func rows() throws -> (blunders: [BlunderStatRow], games: [GameStatRow]) {
        let games: [GameStatRow] = try decode(#"""
        [{"id":"g1","opening_family":"Caro-Kann Defense","user_color":"white","result":"1-0","platform":"lichess","time_control":"180+0",
          "clock_per_ply":[18000,18000,17000,17000,1200,16000,900,15000],"rated":true,"user_rating":1500,"played_at":"2026-12-01T00:00:00.000Z"},
         {"id":"g2","user_color":"black","result":"1-0","time_control":"600+0","clock_per_ply":[60000,60000,59000,40000],"rated":false,"user_rating":3000}]
        """#)
        let blunders: [BlunderStatRow] = try decode(#"""
        [{"id":"b1","kind":"tactic","phase":"endgame","game_id":"g1","eval_before":500,"move_number":4,"side_to_move":"white","times_attempted":0},
         {"id":"b2","kind":"tactic","phase":"opening","game_id":"g1","eval_before":0,"move_number":1,"side_to_move":"white","times_attempted":3,"cycle_number":1,"last_drill_failed":false},
         {"id":"b3","kind":"tactic","phase":"middlegame","game_id":"g2","eval_before":-600,"move_number":2,"side_to_move":"black","times_attempted":5,"cycle_number":4,"last_drill_failed":false},
         {"id":"b4","kind":"opening","phase":"opening","game_id":"g2","times_attempted":1,"cycle_number":0,"last_drill_failed":true}]
        """#)
        return (blunders, games)
    }

    func testFacts() throws {
        let r = try rows()
        let f = GameFacts.from(blunders: r.blunders, games: r.games, motifs: nil)
        XCTAssertEqual(f.states, [.missedWin: ["b1"], .roughlyEqual: ["b2"], .alreadyLosing: ["b3"]])
        XCTAssertEqual(f.phaseTotal, 3, "opening drills are not blunders")
        XCTAssertEqual(f.clocked, 3)
        XCTAssertEqual(f.lowTime, ["b1"])
        XCTAssertEqual(f.lowTimeByPhase, [.endgame: 1])
        // Black's second move took 200 of 600 seconds.
        XCTAssertEqual(f.longThinks, ["b3"])
        XCTAssertEqual(f.ladder, [.new: 1, .learning: 1, .mastered: 1, .tryAgain: 1])
        // Only rated games set the band, and it has a benchmark in the bundle.
        XCTAssertEqual(f.band, "1400-1799")
        XCTAssertEqual(try XCTUnwrap(f.benchmark).values.reduce(0, +), 1, accuracy: 0.001)
        XCTAssertFalse(f.showsTactics)
        XCTAssertFalse(f.showsOpenings)
        XCTAssertFalse(f.showsWinning)
    }

    func testEmptyFactsOnlyShowProgress() {
        let f = GameFacts.from(blunders: [], games: [], motifs: nil)
        XCTAssertFalse(f.showsTactics || f.showsOpenings || f.showsEndgames || f.showsWinning || f.showsTime)
        XCTAssertNil(f.benchmark)
    }

    func testEndgameFact() {
        XCTAssertEqual(GameFacts.Endgames(wins: 3, draws: 2, openWins: 1, openDraws: 2).fact, "1 win to take back")
        XCTAssertEqual(GameFacts.Endgames(wins: 3, draws: 2, openWins: 0, openDraws: 2).fact, "2 draws to take back")
        XCTAssertEqual(GameFacts.Endgames(wins: 3, draws: 2, openWins: 0, openDraws: 0).fact, "Every dropped point won back")
        XCTAssertEqual(GameFacts.Endgames(wins: 3, draws: 2, openWins: 1, openDraws: 2).rescued, 2)
    }

    func testStartIncrementAndBands() {
        XCTAssertEqual(GameStats.startIncrement("180+2")?.start, 18_000)
        XCTAssertEqual(GameStats.startIncrement("180+2")?.inc, 200)
        XCTAssertEqual(GameStats.startIncrement("60")?.inc, 0)
        XCTAssertNil(GameStats.startIncrement("1/86400"))
        XCTAssertNil(GameStats.startIncrement("-"))
        XCTAssertEqual([1399, 1400, 1800, 2200].map { GameStats.band(Double($0)) }, ["<1400", "1400-1799", "1800-2199", "2200+"])
    }

    func testMotifsMostCommonFirst() {
        let m = GameStats.motifs(["missedFork": 3, "nonsense": 90])
        XCTAssertTrue(m.allSatisfy { $0.count == 3 })
        var f = GameFacts()
        f.motifs = [.init(motif: .defensiveMistake, count: 40), .init(motif: .missedMate, count: 4)]
        XCTAssertEqual(f.topMotif?.motif, .missedMate)
    }

    func testOpeningToFix() throws {
        func exit(_ id: Int, _ family: String, _ uci: String, _ cls: String?) -> String {
            let c = cls.map { #","chances_lost":18,"classification":"\#($0)""# } ?? ""
            return #"{"id":"d\#(id)","game_id":"g\#(id)","status":"user_left","user_color":"black","opening_family":"\#(family)","epd_before":"e","played_uci":"\#(uci)"\#(c)}"#
        }
        let rows: [OpeningDeviationRow] = try decode("[" + [
            exit(1, "Caro-Kann Defense", "a7a6", "mistake"), exit(2, "Caro-Kann Defense", "a7a6", "mistake"),
            exit(3, "Caro-Kann Defense", "h7h6", "good"), exit(4, "Caro-Kann Defense", "g7g6", nil),
            exit(5, "Sicilian Defense", "b7b5", "blunder"),
        ].joined(separator: ",") + "]")
        XCTAssertEqual(GameStats.openingToFix(rows), .init(family: "Caro-Kann Defense", side: .black, moves: 2))
        XCTAssertNil(GameStats.openingToFix([]))
    }

    func testPath() {
        let p = PathProgress(trained: 60)
        XCTAssertEqual(p.next, PathProgress.rungs[p.reached])
        XCTAssertEqual(p.remaining, (p.next ?? 0) - 60)
        XCTAssertNil(PathProgress(trained: 1_000_000).next)
        XCTAssertFalse(PathProgress.rungs.allSatisfy { PathProgress.rewards(at: $0).isEmpty })
    }

    // MARK: Tournaments

    func testWeeklySeriesAndBlocks() {
        let weekly = OtbEvents.expand(start: "2026-09-03", end: "2026-09-24")
        XCTAssertEqual(weekly.map(\.date), ["2026-09-03", "2026-09-10", "2026-09-17", "2026-09-24"])
        XCTAssertEqual(weekly[1].round, 2)
        XCTAssertEqual(weekly[1].totalRounds, 4)
        XCTAssertEqual(OtbEvents.expand(start: "2026-09-04", end: "2026-09-06").count, 1)
        XCTAssertEqual(OtbEvents.dateRange("2026-09-03", "2026-09-03"), "Sep 3")
        XCTAssertEqual(OtbEvents.dateRange("2026-08-05", "2026-08-26"), "Aug 5–26")
        XCTAssertEqual(OtbEvents.dateRange("2026-08-30", "2026-09-02"), "Aug 30 – Sep 2")
    }

    func testRegionsWithListings() {
        XCTAssertFalse(OtbEvents.hasListings(nil))
        XCTAssertFalse(OtbEvents.hasListings(EventsRegion(country: "US", state: nil)))
        XCTAssertTrue(OtbEvents.hasListings(EventsRegion(country: "US", state: "MA")))
        XCTAssertEqual(OtbEvents.apiURL(EventsRegion(country: "US", state: "MA"))?.query?.contains("state=MA"), true)
    }
}
