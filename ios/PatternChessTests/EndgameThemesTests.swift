import XCTest
@testable import PatternChess

/// Cases copied from src/lib/endgameThemes.test.ts, endgameRecord.test.ts,
/// src/chess/endgameOfGame.test.ts, src/services/practiceEndgames.test.ts and
/// endgameBot.test.ts.
final class EndgameThemesTests: XCTestCase {
    private func row(_ id: String, _ fen: String, deserved: String = "win", verify: Int? = nil,
                     attempted: Int = 0, failed: Bool = false, next: String? = nil, played: String? = nil) throws -> EndgameScenarioRow {
        func s(_ v: String?) -> String { v.map { "\"\($0)\"" } ?? "null" }
        let json = """
        {"id":"\(id)","game_id":"g-\(id)","start_fen":"\(fen)","user_color":"white","deserved_result":"\(deserved)","actual_result":"loss","status":"pending",
         "verified_at":\(s(verify == nil ? nil : "2026-12-01T00:00:00.000Z")),"verify_eval_cp":\(verify.map(String.init) ?? "null"),
         "times_attempted":\(attempted),"last_drill_failed":\(failed),"next_drill_at":\(s(next)),"last_played_at":\(s(played))}
        """
        return try JSONDecoder().decode(EndgameScenarioRow.self, from: Data(json.utf8))
    }

    private let rookFen = "8/5pk1/6p1/1P6/8/6P1/r4PK1/1R6 w - - 0 1"
    private let pawnFen = "8/8/4k3/4p3/3PP3/4K3/8/8 w - - 0 1"

    // MARK: themeFor

    func testThemeFor() {
        let cases: [(String, BoardSide, Adjudication.Target, EndgameTheme)] = [
            ("1K1k4/1P6/8/8/8/8/r7/2R5 w - - 0 1", .white, .win, .lucena),
            ("1K6/1P1k4/8/8/8/8/r7/2R5 w - - 0 1", .white, .win, .lucena),
            // A pawn up with pawns on both sides is an ordinary rook ending.
            ("8/5pk1/6p1/1P6/8/6P1/r4PK1/1R6 w - - 0 40", .white, .win, .rook),
            ("8/5pk1/6p1/1P6/8/6P1/r4PK1/1R6 w - - 0 40", .black, .draw, .rook),
            ("8/8/8/4k3/4p3/R7/4K3/r7 w - - 0 40", .white, .draw, .philidor),
            ("8/8/8/4k3/7p/R7/4K3/r7 w - - 0 40", .white, .draw, .vancura),
            ("8/8/4k3/P7/8/5pp1/5P2/6K1 w - - 0 1", .white, .win, .outsidePawn),
            ("8/8/4k3/8/3PK3/8/8/8 w - - 0 1", .white, .win, .kingLeads),
            ("8/8/4k3/8/3PK3/8/8/8 w - - 0 1", .black, .draw, .kingInFront),
            ("8/8/4k3/4p3/3PP3/4K3/8/8 w - - 0 1", .white, .win, .pawn),
            ("3q4/5pk1/8/8/8/8/5PK1/3Q4 w - - 0 1", .white, .win, .queen),
            ("8/5p2/4kb2/8/8/3BK3/5PP1/8 w - - 0 1", .white, .win, .oppositeBishops),
            ("8/5p2/4kn2/8/8/3BK3/5PP1/8 w - - 0 1", .white, .win, .minor),
            ("8/5p2/4kn2/8/8/3RK3/5PP1/8 w - - 0 1", .white, .win, .rookMinor),
            ("8/8/4k3/8/8/3RK3/8/8 w - - 0 1", .white, .win, .rookMate),
            ("3qr3/5pk1/8/8/8/8/5PK1/3QR3 w - - 0 1", .white, .win, .mixed),
        ]
        for (fen, color, target, want) in cases {
            XCTAssertEqual(EndgameTheme.of(fen: fen, userColor: color, target: target), want, fen)
        }
    }

    func testEveryNamedThemeHasItsPositionAndLesson() throws {
        for p in PracticeEndgames.positions {
            guard let theme = p.name.flatMap(EndgameTheme.init), theme != .backRank else { continue }
            let s = try XCTUnwrap(PracticeEndgames.scenarios().first { $0.practice?.positionId == p.id })
            XCTAssertEqual(EndgameTheme.of(s), theme, p.id)
        }
        for theme in EndgameTheme.named {
            let p = try XCTUnwrap(PracticeEndgames.positions.first { $0.name == theme.rawValue }, theme.rawValue)
            XCTAssertEqual(EndgameType.classify(fen: p.fen), theme.type, p.id)
            let study = try XCTUnwrap(EndgameLessonScreen.study(theme), "no lesson for \(theme.rawValue)")
            XCTAssertFalse(study.chapterData.isEmpty)
        }
        XCTAssertEqual(EndgameTheme.named.count, 14)
    }

    func testGroupsOwnFirstEasiestOnTop() throws {
        let own = [try row("r1", rookFen, verify: 320), try row("r2", rookFen, verify: 400), try row("p", pawnFen, verify: 450)]
        let practice = PracticeEndgames.scenarios()
        let groups = EndgameThemeEntry.group(own: own, practice: practice)
        XCTAssertEqual(groups.prefix(2).map(\.theme), [.pawn, .rook])
        XCTAssertEqual(groups.prefix(2).map(\.own.count), [1, 2])
        XCTAssertEqual(groups[1].own.first?.verifyEvalCp, 400)
        XCTAssertEqual(groups.first { $0.theme == .lucena }?.practice.count, 1)
        XCTAssertEqual(groups.reduce(0) { $0 + $1.practice.count }, PracticeEndgames.positions.count)
    }

    func testDecidedEndingsGoByFewestPieces() throws {
        let many = try row("a", rookFen, verify: 1500)
        let few = try row("b", "8/5pk1/8/8/8/8/r4PK1/1R6 w - - 0 1", verify: 1200)
        XCTAssertTrue(EndgameThemeEntry.easier(few, many))
        XCTAssertFalse(EndgameThemeEntry.easier(many, few))
    }

    // MARK: The record

    private func games(_ key: String?, _ results: String) -> [(endgame: String?, outcome: String?)] {
        results.map { (key, ["W": "win", "L": "loss", "D": "draw"][String($0)]) }
    }

    func testFacts() {
        let level = EndgameFact.facts(games("rook:level", "LLLLLLLLWWWDDDD"))[.rook]
        XCTAssertEqual(level, EndgameFact(kind: .levelLost, type: .rook, n: 8, of: 15))
        XCTAssertEqual(level?.text, "You lose 53% of level rook endgames (8 of 15).")
        let ahead = EndgameFact.facts(games("pawn:level", "LL") + games("pawn:ahead", "WWWWLD"))[.pawn]
        XCTAssertEqual(ahead, EndgameFact(kind: .aheadMissed, type: .pawn, n: 2, of: 6))
        XCTAssertEqual(ahead?.pct, 33)
        XCTAssertTrue(EndgameFact.facts(games("rook:level", "LLLL") + games("none", "LLLLLL") + games(nil, "LLLLLL")).isEmpty)
    }

    func testEndgameOfFens() {
        let rook = "8/5pk1/6p1/8/8/6P1/r4PK1/1R6 w - - 0 40"
        let rookUp = "8/5pk1/6p1/1P6/8/6P1/r4PK1/1R6 w - - 0 40"
        let middle = "r2q1rk1/ppp2ppp/2n5/8/8/2N5/PPP2PPP/R2Q1RK1 w - - 0 40"
        let six = { (f: String) in [middle] + Array(repeating: f, count: 6) }
        XCTAssertEqual(EndgameOfGame.of(fens: six(rook), userColor: .white), "rook:level")
        XCTAssertEqual(EndgameOfGame.of(fens: six(rookUp), userColor: .white), "rook:ahead")
        XCTAssertEqual(EndgameOfGame.of(fens: six(rookUp), userColor: .black), "rook:behind")
        XCTAssertEqual(EndgameOfGame.of(fens: Array(repeating: middle, count: 10), userColor: .white), "none")
        XCTAssertEqual(EndgameOfGame.of(fens: [middle, rook, rook], userColor: .white), "none", "a trade in progress")
    }

    func testEndgameOfPgn() {
        XCTAssertNil(EndgameOfGame.of(pgn: "1. e4 e5 *", userColor: nil))
        XCTAssertEqual(EndgameOfGame.of(pgn: "1. e4 e5 *", userColor: "white"), "none")
        XCTAssertEqual(EndgameOfGame.of(pgn: "garbage (", userColor: "white"), "none")
    }

    func testBackfillStampsInBatchesAndStops() async throws {
        actor Server {
            var saved: [EndgameRecordBackfill.Stamp] = []
            var fetches = 0
            func fetch(_ n: Int) -> [EndgameRecordBackfill.Game] {
                fetches += 1
                let count = fetches == 1 ? n : 3
                return (0..<count).map { .init(id: "\(fetches)-\($0)", pgn: "1. e4 e5 *", userColor: "white") }
            }
            func save(_ rows: [EndgameRecordBackfill.Stamp]) -> Int { saved += rows; return rows.count }
        }
        let server = Server()
        let done = try await EndgameRecordBackfill.run(pause: .zero, fetch: { await server.fetch($0) }, save: { await server.save($0) })
        XCTAssertEqual(done, 103)
        let saved = await server.saved, fetches = await server.fetches
        XCTAssertEqual(fetches, 2, "a short batch is the last one")
        XCTAssertEqual(Set(saved.map(\.endgame)), ["none"])

        // A server that updates nothing must not be asked forever.
        let stuck = try await EndgameRecordBackfill.run(
            pause: .zero, fetch: { n in (0..<n).map { .init(id: "\($0)", pgn: "*", userColor: "white") } }, save: { _ in 0 })
        XCTAssertEqual(stuck, 0)
    }

    // MARK: Practice

    func testPracticePositionsArePlayableTypedAndUnique() {
        let all = PracticeEndgames.positions
        XCTAssertFalse(all.isEmpty)
        XCTAssertEqual(Set(all.map(\.id)).count, all.count)
        for s in PracticeEndgames.scenarios() {
            XCTAssertNil(Adjudication.playoutStartProblem(fen: s.startFen, userColor: s.side), s.id)
            XCTAssertNil(Adjudication.terminalState(fen: s.startFen, userColor: s.side), s.id)
        }
        for p in all { XCTAssertEqual(EndgameType.classify(fen: p.fen).rawValue, p.type, p.id) }
    }

    func testPracticeOrder() throws {
        let p = PracticeEndgames.positions
        let now = try XCTUnwrap(ISODate.parse("2026-12-19T12:00:00Z"))
        let stats = try JSONDecoder().decode([PracticeEndgames.Progress].self, from: Data("""
        [{"position_id":"\(p[0].id)","next_drill_at":"2026-12-25T00:00:00Z"},
         {"position_id":"\(p[2].id)","next_drill_at":"2026-12-18T00:00:00Z"}]
        """.utf8))
        let order = PracticeEndgames.order(PracticeEndgames.scenarios(stats), now: now).map { $0.practice?.positionId }
        XCTAssertEqual(order.first, p[2].id)
        XCTAssertEqual(order[1], p[1].id)
        XCTAssertEqual(order.last, p[0].id)
    }

    // MARK: The list's queue

    func testDueIsOnlyWhatWasPlayedFailedFirst() throws {
        let now = try XCTUnwrap(ISODate.parse("2026-12-19T12:00:00Z"))
        let new = try row("new", rookFen)
        let old = try row("old", rookFen, attempted: 1, next: "2026-12-10T00:00:00Z")
        let failed = try row("failed", rookFen, attempted: 1, failed: true, next: "2026-12-18T00:00:00Z")
        let later = try row("later", rookFen, attempted: 1, next: "2026-12-22T00:00:00Z")
        XCTAssertEqual(EndgameQueue.due([new, old, failed, later], now: now).map(\.id), ["failed", "old"])
        XCTAssertNil(EndgameQueue.soonest([old, later], now: now), "something is due")
        XCTAssertEqual(EndgameQueue.soonest([new, later], now: now)?.id, "later")
    }

    func testPlanRunKeepsToTheKindAndSkipsToday() throws {
        let now = try XCTUnwrap(ISODate.parse("2026-12-19T12:00:00Z"))
        let first = try row("a", rookFen, verify: 400)
        let today = try row("b", rookFen, verify: 350, played: "2026-12-19T09:00:00Z")
        let other = try row("c", rookFen, verify: 320)
        let entry = EndgameThemeEntry(theme: .rook, own: [first, today, other], practice: [])
        XCTAssertEqual(EndgameQueue.run(from: first, in: entry, tz: "UTC", now: now).map(\.id), ["a", "c"])
        XCTAssertEqual(EndgameQueue.run(from: first, in: nil, tz: "UTC", now: now).map(\.id), ["a"])
    }

    // MARK: Opponents

    func testOpponents() throws {
        let def = try XCTUnwrap(EndgameOpponent.defaultFor(rating: 1520))
        XCTAssertEqual(def.elo, 1720)
        XCTAssertEqual(def.bot.id, "smothered-mate")
        XCTAssertEqual(EndgameOpponent.defaultFor(rating: 1000)?.bot.id, "rookler")
        let top = try XCTUnwrap(EndgameOpponent.defaultFor(rating: 2400))
        XCTAssertEqual(top.bot.id, "clown-with-the-crown")
        XCTAssertEqual(top.elo, 2600)
        XCTAssertEqual(EndgameOpponent.nearestRosterBot(1700)?.elo, 1800)
        XCTAssertEqual(EndgameOpponent.nearestRosterBot(100)?.id, BotRoster.shared.bots[0].id)

        let pick = try XCTUnwrap(EndgameOpponent.resolve(rating: 1520, pick: "two-knights"))
        XCTAssertEqual(pick.elo, 1400)
        XCTAssertFalse(pick.isDefault)
        XCTAssertEqual(EndgameOpponent.resolve(rating: 1520, pick: "smothered-mate"), def)
        XCTAssertEqual(EndgameOpponent.resolve(rating: 1520, pick: "nobody"), def)
    }

    func testRivalsAreStockfishTheCityAndTheStory() throws {
        let all = EndgameOpponent.rivals(rating: 1500)
        XCTAssertEqual(all.first?.rival.id, "stockfish")
        XCTAssertNil(all[0].elo)
        XCTAssertEqual(all.count, 1 + BotRoster.shared.bots.count + Story.shared.bots.count)
        XCTAssertEqual(all.first { $0.rival.id == "malluk" }?.elo, 1700)
        let fish = try XCTUnwrap(EndgameOpponent.resolve(rating: 1500, pick: "stockfish"))
        XCTAssertNil(fish.elo)
        XCTAssertFalse(fish.isDefault)
        XCTAssertEqual(fish.strength, "full strength")
        XCTAssertNil(fish.mover(), "the play-out's engine replies")
    }

    func testSavedPickPerAccount() throws {
        let d = try XCTUnwrap(UserDefaults(suiteName: "endgame-pick-tests"))
        d.removePersistentDomain(forName: "endgame-pick-tests")
        EndgameOpponent.savePick("stockfish", userId: "u1", defaults: d)
        EndgameOpponent.savePick("nobody", userId: "u2", defaults: d)
        XCTAssertEqual(EndgameOpponent.savedPick(userId: "u1", defaults: d), "stockfish")
        XCTAssertNil(EndgameOpponent.savedPick(userId: "u2", defaults: d))
        EndgameOpponent.savePick(nil, userId: "u1", defaults: d)
        XCTAssertNil(EndgameOpponent.savedPick(userId: "u1", defaults: d))
    }

    // MARK: Holding a level ending

    func testPracticeHoldFailsOnlyWhenItIsReallyGoing() {
        typealias A = Adjudication
        func fails(_ rules: A.Rules, _ pct: Double) -> Bool {
            A.judgeUserMove(target: .draw, userWinPctBefore: 48, userWinPctAfter: pct, heldStreak: 0, rules: rules).verdict == .fail
        }
        XCTAssertTrue(fails(A.finishRules, 42))
        XCTAssertFalse(fails(A.practiceHoldRules, 42), "the side holding reads slightly worse on the way")
        XCTAssertTrue(fails(A.practiceHoldRules, 30))
        XCTAssertEqual(A.practiceHoldRules.drawAcceptCp, 60)
        XCTAssertTrue(A.practiceHoldRules.toTheEnd)
    }
}
