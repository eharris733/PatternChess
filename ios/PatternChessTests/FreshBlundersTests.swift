import XCTest
@testable import PatternChess

final class FreshBlundersTests: XCTestCase {
    func testLinesFillPlaceholders() {
        XCTAssertEqual(FreshBlundersCard.line(n: 1, games: 3, seed: 0), "One new blunder. Small, but it counts.")
        for seed in 0..<40 {
            let many = FreshBlundersCard.line(n: 7, games: 3, seed: seed)
            XCTAssertFalse(many.contains("{"), many)
            XCTAssertTrue(many.contains("7"), many)
            // A single new game never gets a "{games} games" line.
            let one = FreshBlundersCard.line(n: 4, games: 1, seed: seed)
            XCTAssertFalse(one.contains("1 games"), one)
        }
    }
}
