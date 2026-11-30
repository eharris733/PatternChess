import XCTest
@testable import PatternChess

/// The bot ladder and Maia on device. Mirrors src/bots/maia.test.ts (styles,
/// sampling) and checks lc0 on the phone against the policy the web encoder
/// reproduces (tests/fixtures/maia-parity.json, made by lc0 0.32.1).
final class BotTests: XCTestCase {
    private let roster = BotRoster.shared

    func testRosterParsesWithEightVillainsEndingOnTheClown() {
        XCTAssertEqual(roster.hero.name, "Bishopman")
        XCTAssertEqual(roster.bots.count, 8)
        XCTAssertEqual(roster.bots.last?.id, "clown-with-the-crown")
        XCTAssertEqual(roster.bots.map(\.elo), [1100, 1200, 1300, 1400, 1500, 1600, 1700, 1900])
        for bot in roster.bots {
            XCTAssertNotNil(MaiaEngine.weightsURL(bot.net), "missing net \(bot.net): run scripts/maia/download.sh")
            XCTAssertFalse(bot.quote(.greet).isEmpty)
        }
    }

    func testLadder() {
        let ids = roster.bots.map(\.id)
        XCTAssertTrue(roster.isUnlocked(ids[0], beaten: [], supporter: false))
        XCTAssertTrue(roster.isUnlocked(ids[1], beaten: [], supporter: false))
        XCTAssertFalse(roster.isUnlocked(ids[2], beaten: [], supporter: false))
        XCTAssertTrue(roster.isUnlocked(ids[2], beaten: [ids[1]], supporter: false))
        XCTAssertTrue(roster.isUnlocked(ids[7], beaten: [], supporter: true))
        XCTAssertEqual(roster.next(beaten: [ids[0]])?.id, ids[1])
        XCTAssertNil(roster.next(beaten: Set(ids)))
    }

    func testParsesLc0VerboseLines() {
        let line = "e1h1 (103 ) N: 0 (+ 0) (P: 12.34%) (WL: -.-----) (D: -.---)"
        let parsed = MaiaPolicy.parseVerbose(line)
        XCTAssertEqual(parsed?.uci, "e1g1") // king-takes-rook → UCI castling
        XCTAssertEqual(parsed?.p ?? 0, 0.1234, accuracy: 1e-9)
        XCTAssertNil(MaiaPolicy.parseVerbose("node  (  29) N: 1 (+ 0) (P:  0.00%)"))
        XCTAssertEqual(MaiaPolicy.parseVerbose("b7b8n (1428) N: 0 (P:  3.10%)")?.uci, "b7b8n")
    }

    func testStylesReweightAndDropTinyMoves() {
        let moves = [
            MaiaPolicy.LegalMove(uci: "g1f3", piece: "n", capture: false, check: false),
            MaiaPolicy.LegalMove(uci: "e2e4", piece: "p", capture: false, check: false),
            MaiaPolicy.LegalMove(uci: "h2h4", piece: "p", capture: false, check: false),
        ]
        let d = MaiaPolicy.styled(["g1f3": 0.6, "e2e4": 0.398, "h2h4": 0.002], moves: moves,
                                  style: BotStyle(sharpness: 1, piece: ["p": 2]))
        XCTAssertNil(d["h2h4"])
        XCTAssertGreaterThan(d["e2e4"]!, d["g1f3"]!)
        XCTAssertEqual(d.values.reduce(0, +), 1, accuracy: 1e-9)
    }

    func testSamplesByCumulativeProbability() {
        let d = ["a": 0.25, "b": 0.75]
        XCTAssertEqual(MaiaPolicy.sample(d, rand: 0.1), "a")
        XCTAssertEqual(MaiaPolicy.sample(d, rand: 0.5), "b")
    }

    /// lc0 on the phone (chesskit's 0.31.1) gives the same odds as lc0 0.32.1 did for the fixture.
    func testLc0OnDeviceMatchesTheFixture() async throws {
        struct Case: Decodable {
            let net: Int
            let startFen: String?
            let moves: [String]
            let policy: [String: Entry]
            struct Entry: Decodable { let move: String; let p: Double }
        }
        struct Fixture: Decodable { let cases: [Case] }
        let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "maia-parity", withExtension: "json"))
        let fixture = try JSONDecoder().decode(Fixture.self, from: Data(contentsOf: url))
        // Positions from the start (the app always plays from the start position).
        let cases = fixture.cases.filter { $0.startFen == nil }.prefix(6)
        XCTAssertFalse(cases.isEmpty)
        for c in cases {
            let odds = try await MaiaEngine.shared.policy(net: c.net, moves: c.moves)
            var maxDiff = 0.0
            for entry in c.policy.values {
                let ours = (odds[MaiaPolicy.standardUci(entry.move)] ?? 0) * 100
                maxDiff = max(maxDiff, abs(ours - entry.p))
            }
            XCTAssertEqual(odds.count, c.policy.count, "moves after \(c.moves)")
            XCTAssertLessThan(maxDiff, 0.5, "after \(c.moves) (net \(c.net))")
        }
    }
}
