import ChessKit
import XCTest
@testable import PatternChess

/// tests/fixtures/epd-parity.json: the same cases `cargo test` (book builder)
/// and Vitest assert. Book and repertoire lookups key on these EPDs, so the
/// app's moves must produce chess.js's exact strings.
final class EPDParityTests: XCTestCase {
    struct Case: Decodable { let name: String; let startFen: String?; let moves: [String]; let epd: String }

    func testEpdsMatchChessJs() throws {
        let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "epd-parity", withExtension: "json"))
        let cases = try JSONDecoder().decode([Case].self, from: Data(contentsOf: url))
        XCTAssertFalse(cases.isEmpty)
        for c in cases {
            var fen = c.startFen ?? Position.standard.fen
            for san in c.moves {
                let move = try XCTUnwrap(ChessLogic.uci(fromSAN: san, in: fen), "\(c.name): \(san)")
                fen = try XCTUnwrap(ChessLogic.apply(move, to: fen), "\(c.name): \(san)").fen
            }
            XCTAssertEqual(ChessLogic.epd(fen), c.epd, c.name)
        }
    }
}
