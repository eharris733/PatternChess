import XCTest
@testable import PatternChess

/// Mirrors src/review/reviewLogic.test.ts.
final class ReviewLogicTests: XCTestCase {
    private let start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"

    private func ply(_ index: Int, _ before: Int, _ after: Int, fen: String? = nil, uci: String = "e2e4", book: Bool = false) -> ReviewPly {
        ReviewPly(index: index, fenBefore: fen ?? start, fenAfter: start, san: "e4", uci: uci,
                  mover: index % 2 == 0 ? .white : .black, evalBefore: before, evalAfter: after, bestMove: "e2e4", book: book)
    }

    func testSacrifices() {
        XCTAssertTrue(ReviewLogic.isSacrifice(fenBefore: "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR w KQkq - 2 3", uci: "c4f7"))
        XCTAssertFalse(ReviewLogic.isSacrifice(fenBefore: "rnbqkb1r/pppp1ppp/5n2/4p3/4P3/2N5/PPPP1PPP/R1BQKBNR w KQkq - 2 3", uci: "c3d5"))
        XCTAssertFalse(ReviewLogic.isSacrifice(fenBefore: "rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2", uci: "e4e5"))
    }

    func testClassify() {
        XCTAssertEqual(ReviewLogic.classify(ply(0, 0, 0)), .good)
        XCTAssertEqual(ReviewLogic.classify(ply(0, 0, 120)), .inaccuracy)
        XCTAssertEqual(ReviewLogic.classify(ply(0, 0, 200)), .mistake)
        XCTAssertEqual(ReviewLogic.classify(ply(0, 0, 400)), .blunder)
        let sac = ply(4, 30, -30, fen: "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR w KQkq - 2 3", uci: "c4f7")
        XCTAssertEqual(ReviewLogic.classify(sac), .brilliant)
        var won = sac
        won.evalBefore = 900
        won.evalAfter = -900
        XCTAssertEqual(ReviewLogic.classify(won), .good)
    }

    func testPickKeyMoves() {
        var plies = (0..<4).map { ply($0, 20, -20) }
        plies += [
            ply(4, 20, -20, book: true),
            ply(5, 20, -10),
            ply(6, 10, 300),
            ply(7, 300, -300),
            ply(8, 20, -10),
            ply(9, 10, 400),
            ply(10, 400, -380),
            ply(11, 380, -390),
            ply(12, 390, -100),
            ply(13, 100, -90),
            ply(14, 90, -80),
        ]
        let keys = ReviewLogic.pickKeyMoves(plies, userColor: .white)
        XCTAssertEqual(keys.count, 5)
        XCTAssertEqual(keys.map(\.ply.index), keys.map(\.ply.index).sorted())
        XCTAssertFalse(keys.contains { $0.ply.index < 5 })
        let kinds = Dictionary(uniqueKeysWithValues: keys.map { ($0.ply.index, $0.kind) })
        XCTAssertEqual(kinds[6], .yourMistake)
        XCTAssertEqual(kinds[12], .yourMistake)
        XCTAssertEqual(kinds[10], .yourBest)
        XCTAssertEqual(keys.first { $0.ply.index == 6 }?.askBetter, true)
    }

    func testSkipsDecidedPositions() {
        var plies = (0..<4).map { ply($0, 20, -20) }
        plies += [ply(4, 900, -900), ply(5, 900, -900), ply(6, 10, 300)]
        XCTAssertEqual(ReviewLogic.pickKeyMoves(plies, userColor: .white).map(\.ply.index), [6])
    }

    func testScoringAndAccuracy() {
        XCTAssertEqual(ReviewLogic.scoreAnswer(.blunder, verdict: .blunder), 2)
        XCTAssertEqual(ReviewLogic.scoreAnswer(.mistake, verdict: .blunder), 1)
        XCTAssertEqual(ReviewLogic.scoreAnswer(.good, verdict: .blunder), 0)
        XCTAssertEqual(ReviewLogic.moveAccuracy(winBefore: 60, winAfter: 60), 100, accuracy: 0.5)
        XCTAssertLessThan(ReviewLogic.moveAccuracy(winBefore: 60, winAfter: 30), 30)
        let perfect = [ply(0, 0, 0), ply(1, 0, 0), ply(2, 0, 0)]
        XCTAssertGreaterThan(ReviewLogic.gameAccuracy(perfect, side: .white) ?? 0, 98)
        let series = ReviewLogic.evalSeries([ply(0, 0, -300), ply(1, -300, -300)])
        XCTAssertGreaterThan(series[0], 70)
        XCTAssertLessThan(series[1], 30)
    }
}
