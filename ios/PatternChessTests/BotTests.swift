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

    func testPolicyTableMatchesLc0() {
        XCTAssertEqual(MaiaEncoder.policyMoves.count, 1858)
        XCTAssertEqual(MaiaEncoder.policyIndex("g1f3", blackToMove: false, castle: false), 159)
        XCTAssertEqual(MaiaEncoder.policyIndex("e7e5", blackToMove: true, castle: false),
                       MaiaEncoder.policyIndex("e2e4", blackToMove: false, castle: false))
        XCTAssertEqual(MaiaEncoder.policyMoves[1798], "b7a8q")
        XCTAssertEqual(MaiaEncoder.policyIndex("b7b8n", blackToMove: false, castle: false), 1428)
        XCTAssertEqual(MaiaEncoder.policyIndex("e8g8", blackToMove: true, castle: true), 103)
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

    /// The Swift encoder + the Core ML nets reproduce lc0's own policy (the fixture).
    func testEncoderAndCoreMLMatchLc0() async throws {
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
        XCTAssertEqual(fixture.cases.count, 24)
        for c in fixture.cases {
            var fen = c.startFen ?? "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
            var history = [fen]
            for m in c.moves {
                let applied = try XCTUnwrap(ChessLogic.apply(XCTUnwrap(UCIMove(m)), to: fen), "move \(m)")
                fen = applied.fen
                history.append(fen)
            }
            let odds = try await MaiaEngine.shared.policy(net: c.net, history: history)
            let black = ChessLogic.sideToMove(fen) == .black
            let legal = MaiaEngine.legalMoves(fen)
            XCTAssertEqual(legal.count, c.policy.count, "legal moves after \(c.moves) from \(c.startFen ?? "start")")
            var maxDiff = 0.0
            for m in legal {
                let idx = try XCTUnwrap(MaiaEncoder.policyIndex(m.uci, blackToMove: black, castle: m.castle))
                let want = try XCTUnwrap(c.policy[String(idx)], "no fixture entry for \(m.uci)").p
                maxDiff = max(maxDiff, abs((odds[m.uci] ?? 0) * 100 - want))
            }
            XCTAssertLessThan(maxDiff, 0.3, "after \(c.moves) from \(c.startFen ?? "start") (net \(c.net))")
        }
    }
}
