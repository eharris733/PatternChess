import XCTest
@testable import PatternChess

/// Mirrors src/review/reviewLogic.test.ts.
final class ReviewLogicTests: XCTestCase {
    private let start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"

    private func ply(_ index: Int, _ before: Int, _ after: Int, fen: String? = nil, uci: String = "e2e4", san: String = "e4",
                     mover: BoardSide? = nil, best: String? = "e2e4", book: Bool = false, second: Int? = nil,
                     recapture: Bool = false, pv: [String] = [], replyPv: [String] = []) -> ReviewPly {
        ReviewPly(index: index, fenBefore: fen ?? start, fenAfter: start, san: san, uci: uci,
                  mover: mover ?? (index % 2 == 0 ? .white : .black), evalBefore: before, evalAfter: after, bestMove: best, book: book,
                  secondBestEval: second, recapture: recapture, pv: pv, replyPv: replyPv)
    }

    // Real positions, evals from native Stockfish 17 (depth 16–24).
    private let legal = "rn1qkbnr/ppp2p1p/3p2p1/4p3/2B1P1b1/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 0 5"
    private let kasparov = "b2r3r/k4p1p/p2q1np1/NppP4/3p1Q2/P4PPB/1PP4P/1K1RR3 w - - 0 24"
    private let shilling = "r1b1kbnr/pppp1Npp/8/6q1/2BnP3/8/PPPP1PPP/RNBQK2R b KQkq - 0 5"
    private let kp = "8/8/8/3k4/8/8/2KP4/8 w - - 0 1"
    private let bxf7 = "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR w KQkq - 2 3"

    func testExchangeEvaluation() {
        XCTAssertTrue(ReviewLogic.isSacrifice(fenBefore: bxf7, uci: "c4f7"))
        XCTAssertFalse(ReviewLogic.isSacrifice(fenBefore: "rnbqkb1r/pppp1ppp/5n2/4p3/4P3/2N5/PPPP1PPP/R1BQKBNR w KQkq - 2 3", uci: "c3d5"))
        XCTAssertFalse(ReviewLogic.isSacrifice(fenBefore: "rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2", uci: "e4e5"))
        XCTAssertEqual(ReviewLogic.materialSacrificed(fenBefore: kasparov, uci: "d1d4"), 3)
        // Nxe5 unpins and leaves the queen to Bxd1 (Kxd1).
        XCTAssertEqual(ReviewLogic.materialSacrificed(fenBefore: legal, uci: "f3e5"), 5)
        XCTAssertEqual(ReviewLogic.seeGain(fen: "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 2", square: "e5"), 1)
    }

    func testClassifyThresholds() {
        XCTAssertEqual(ReviewLogic.classify(ply(0, 0, 0)), .good)
        XCTAssertEqual(ReviewLogic.classify(ply(0, 0, 120)), .inaccuracy)
        XCTAssertEqual(ReviewLogic.classify(ply(0, 0, 200)), .mistake)
        XCTAssertEqual(ReviewLogic.classify(ply(0, 0, 400)), .blunder)
    }

    func testBrilliant() {
        let sac = ply(4, 30, -30, fen: bxf7, uci: "c4f7")
        XCTAssertEqual(ReviewLogic.classify(sac), .brilliant)
        XCTAssertEqual(ReviewLogic.classify(ply(4, 900, -900, fen: bxf7, uci: "c4f7")), .good)
        XCTAssertEqual(ReviewLogic.classify(ply(4, -250, 250, fen: bxf7, uci: "c4f7", best: "c4f7")), .good)
        // Real brilliancies: Legal's Nxe5 and Kasparov's Rxd4.
        XCTAssertEqual(ReviewLogic.classify(ply(8, 222, -235, fen: legal, uci: "f3e5", san: "Nxe5", best: "f3e5", second: 95)), .brilliant)
        XCTAssertEqual(ReviewLogic.classify(ply(46, -34, 32, fen: kasparov, uci: "d1d4", san: "Rxd4", best: "d1d4", second: -95)), .brilliant)
        XCTAssertEqual(ReviewLogic.classify(ply(46, -34, 90, fen: kasparov, uci: "d1d4", best: "d1d4")), .brilliant)
        XCTAssertEqual(ReviewLogic.classify(ply(46, -34, 120, fen: kasparov, uci: "d1d4", best: "a5c6")), .good)
    }

    func testPiecesLeftHanging() {
        let guarded = "4k3/8/4r3/4N3/3P4/8/8/4K3 w - - 0 1"
        XCTAssertEqual(ReviewLogic.materialSacrificed(fenBefore: guarded, uci: "d4d5"), 3)
        XCTAssertEqual(ReviewLogic.materialSacrificed(fenBefore: guarded, uci: "e1e2"), 0)
        XCTAssertEqual(ReviewLogic.materialSacrificed(fenBefore: "4k3/8/4r3/4N3/8/8/8/4K3 w - - 0 1", uci: "e1d2"), 0)
        let fen = "4k3/1b6/8/8/4P3/3P4/8/4K3 w - - 0 1"
        XCTAssertEqual(ReviewLogic.materialSacrificed(fenBefore: fen, uci: "d3d4"), 1)
        XCTAssertEqual(ReviewLogic.classify(ply(10, 40, -40, fen: fen, uci: "d3d4", best: "d3d4", second: -200)), .brilliant)
        XCTAssertEqual(ReviewLogic.classify(ply(10, 40, -40, fen: fen, uci: "d3d4", best: "d3d4", second: 30)), .good)
    }

    func testRevealWording() {
        XCTAssertEqual(ReviewLogic.revealLine(ply(10, 30, -30), verdict: .good, bestSan: "e4"), "This was the best move in the position.")
        XCTAssertEqual(ReviewLogic.revealLine(ply(10, 30, -20, best: "d2d4"), verdict: .good, bestSan: "d4"), "One of the best moves.")
        XCTAssertEqual(ReviewLogic.revealLine(ply(10, 30, 60, best: "d2d4"), verdict: .good, bestSan: "d4"), "A solid move. The engine preferred d4.")
        XCTAssertEqual(ReviewLogic.revealLine(ply(10, 30, -30), verdict: .brilliant, bestSan: "e4"), "Brilliant. A real sacrifice, and the best move.")
        XCTAssertEqual(ReviewLogic.revealLine(ply(10, 400, -400), verdict: .great, bestSan: "e4"), "This was the only move to keep the advantage.")
        XCTAssertEqual(ReviewLogic.revealLine(ply(10, 0, 0), verdict: .great, bestSan: "e4"), "This was the only move to keep the balance.")
        XCTAssertEqual(ReviewLogic.revealLine(ply(10, -300, 300), verdict: .great, bestSan: "e4"), "This was the only move to stay in the game.")
        XCTAssertEqual(ReviewLogic.revealLine(ply(10, 500, 0, best: "d2d4"), verdict: .blunder, bestSan: "d4"), "This threw away the win. d4 was the move.")
        XCTAssertEqual(ReviewLogic.revealLine(ply(10, 0, 500, best: "d2d4"), verdict: .blunder, bestSan: "d4"),
                       "This turned an equal position into a losing one. d4 was the move.")
        XCTAssertEqual(ReviewLogic.revealLine(ply(10, 150, 0, best: "d2d4"), verdict: .mistake, bestSan: "d4"), "This let your opponent back in. d4 was the move.")
        XCTAssertEqual(ReviewLogic.revealLine(ply(10, 150, 0, best: "d2d4"), verdict: .mistake, bestSan: "d4", mine: false), "This let you back in. d4 was the move.")
        XCTAssertEqual(ReviewLogic.moveQualityLabel(ply(10, 30, -30), verdict: .good), "Best")
        XCTAssertEqual(ReviewLogic.moveQualityLabel(ply(10, 30, -20, best: "d2d4"), verdict: .good), "Excellent")
        XCTAssertEqual(ReviewLogic.evalChangeText(ply(11, 50, -20, mover: .black)), "-0.5 → -0.2")
        XCTAssertEqual(ReviewLogic.evalChangeText(ply(10, 120, -90)), "+1.2 → +0.9")
    }

    func testGreat() {
        XCTAssertEqual(ReviewLogic.classify(ply(9, 705, -740, fen: shilling, uci: "g5g2", san: "Qxg2", mover: .black, best: "g5g2", second: -403)), .great)
        let kd3 = ply(60, 659, -685, fen: kp, uci: "c2d3", san: "Kd3", best: "c2d3", second: 0)
        XCTAssertEqual(ReviewLogic.classify(kd3), .great)
        var p = kd3; p.secondBestEval = 600
        XCTAssertEqual(ReviewLogic.classify(p), .good)
        p = kd3; p.recapture = true
        XCTAssertEqual(ReviewLogic.classify(p), .good)
        p = kd3; p.secondBestEval = nil
        XCTAssertEqual(ReviewLogic.classify(p), .good)
        p = kd3; p.evalBefore = -500; p.evalAfter = 500; p.secondBestEval = -900
        XCTAssertEqual(ReviewLogic.classify(p), .good)
    }

    func testNeedsSecondBest() {
        let p = ply(60, 659, -685, fen: kp, uci: "c2d3", best: "c2d3")
        XCTAssertTrue(ReviewLogic.needsSecondBest(p))
        var q = p; q.bestMove = "c2c3"; XCTAssertFalse(ReviewLogic.needsSecondBest(q))
        q = p; q.recapture = true; XCTAssertFalse(ReviewLogic.needsSecondBest(q))
        q = p; q.book = true; XCTAssertFalse(ReviewLogic.needsSecondBest(q))
        q = p; q.index = 2; XCTAssertFalse(ReviewLogic.needsSecondBest(q))
        q = p; q.evalBefore = 2500; XCTAssertFalse(ReviewLogic.needsSecondBest(q))
        XCTAssertFalse(ReviewLogic.needsSecondBest(ply(60, 0, 0, fen: "7k/8/8/8/8/8/6q1/7K w - - 0 1", uci: "h1g2", best: "h1g2")))
    }

    func testRecapture() {
        let prev = (fenBefore: "rnbqkb1r/pppp1ppp/5n2/4p3/4P3/2N5/PPPP1PPP/R1BQKBNR w KQkq - 2 3", uci: "c3d5")
        let dxd5 = (fenBefore: "rnbqkb1r/pppp1ppp/5n2/3Np3/4P3/8/PPPP1PPP/R1BQKBNR b KQkq - 3 3", uci: "f6d5")
        XCTAssertFalse(ReviewLogic.isRecapture(prev: prev, dxd5))
        let nxd5 = (fenBefore: "rnbqkb1r/ppp2ppp/5n2/3pp3/4P3/2N5/PPPP1PPP/R1BQKBNR w KQkq - 0 4", uci: "e4d5")
        let reply = (fenBefore: "rnbqkb1r/ppp2ppp/5n2/3Pp3/8/2N5/PPPP1PPP/R1BQKBNR b KQkq - 0 4", uci: "f6d5")
        XCTAssertTrue(ReviewLogic.isRecapture(prev: nxd5, reply))
        XCTAssertFalse(ReviewLogic.isRecapture(prev: nil, reply))
    }

    private func gamePlies() -> [ReviewPly] {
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
        return plies
    }

    func testPickKeyMoves() {
        let keys = ReviewLogic.pickKeyMoves(gamePlies(), userColor: .white)
        XCTAssertEqual(keys.count, 5)
        XCTAssertEqual(keys.map(\.ply.index), keys.map(\.ply.index).sorted())
        XCTAssertFalse(keys.contains { $0.ply.index < 5 })
        let kinds = Dictionary(uniqueKeysWithValues: keys.map { ($0.ply.index, $0.kind) })
        XCTAssertEqual(kinds[6], .yourMistake)
        XCTAssertEqual(kinds[12], .yourMistake)
        XCTAssertEqual(kinds[10], .yourBest)
        XCTAssertEqual(keys.first { $0.ply.index == 6 }?.mine, true)
    }

    func testBotGameAsksOnlyYourMoves() {
        let keys = ReviewLogic.pickKeyMoves(gamePlies(), userColor: .white, onlyMine: true)
        XCTAssertFalse(keys.isEmpty)
        XCTAssertTrue(keys.allSatisfy { $0.ply.mover == .white && $0.mine })
        XCTAssertFalse(keys.contains { $0.kind == .theirMiss })
        let kinds = Dictionary(uniqueKeysWithValues: keys.map { ($0.ply.index, $0.kind) })
        XCTAssertEqual(kinds[6], .yourMistake)
        XCTAssertEqual(kinds[12], .yourMistake)
    }

    func testGreatCountsAmongYourBest() {
        var plies = (0..<4).map { ply($0, 20, -20) }
        plies += [ply(4, 30, -30, second: -200), ply(5, 30, -30), ply(6, 30, -30)]
        let key = ReviewLogic.pickKeyMoves(plies, userColor: .white).first { $0.ply.index == 4 }
        XCTAssertEqual(key?.kind, .yourBest)
        XCTAssertEqual(key?.verdict, .great)
    }

    func testSkipsDecidedPositions() {
        var plies = (0..<4).map { ply($0, 20, -20) }
        plies += [ply(4, 900, -900), ply(5, 900, -900), ply(6, 10, 300)]
        XCTAssertEqual(ReviewLogic.pickKeyMoves(plies, userColor: .white).map(\.ply.index), [6])
    }

    func testAsksForAlternative() {
        let mine = ReviewLogic.KeyMove(ply: ply(4, 0, 0), kind: .critical, verdict: .good, mine: true)
        let theirs = ReviewLogic.KeyMove(ply: ply(5, 0, 0), kind: .critical, verdict: .blunder, mine: false)
        for c in ReviewClass.allCases {
            XCTAssertEqual(ReviewLogic.asksForAlternative(mine, answer: c), c == .inaccuracy || c == .mistake || c == .blunder)
            XCTAssertFalse(ReviewLogic.asksForAlternative(theirs, answer: c))
        }
    }

    private func judge(_ played: Double, _ alt: String, _ altLoss: Double) -> ReviewLogic.BetterJudgement {
        ReviewLogic.judgeBetter(playedUci: "e2e4", bestUci: "d2d4", altUci: alt, playedLoss: played, altLoss: altLoss)
    }

    func testJudgeBetter() {
        XCTAssertEqual(judge(20, "d2d4", 7).outcome, .best)
        XCTAssertEqual(judge(20, "d2d4", 7).altLoss, 0)
        XCTAssertEqual(judge(20, "g1f3", 4).outcome, .holds)
        XCTAssertTrue(judge(20, "g1f3", 4).ok)
        XCTAssertEqual(judge(20, "g1f3", 12).outcome, .better)
        XCTAssertEqual(judge(20, "g1f3", 30).outcome, .worse)
        XCTAssertEqual(judge(20, "e2e4", 0).outcome, .same)
        XCTAssertFalse(judge(20, "e2e4", 0).ok)
        XCTAssertEqual(judge(20, "e2e4", 0).altLoss, 20)
        XCTAssertTrue(judge(2, "e2e4", 0).ok)
        XCTAssertTrue(judge(2, "g1f3", 20).originalFine)
        XCTAssertEqual(judge(2, "g1f3", 20).outcome, .worse)
    }

    func testBetterMessage() {
        let m = { (j: ReviewLogic.BetterJudgement, alt: String) in ReviewLogic.betterMessage(j, altSan: alt, playedSan: "e4") }
        XCTAssertEqual(m(judge(2, "g1f3", 3), "Nf3"), "e4 was fine. Nf3 is also one of the best moves.")
        XCTAssertEqual(m(judge(2, "g1f3", 20), "Nf3"), "e4 was fine. Nf3 would be a mistake here.")
        XCTAssertEqual(m(judge(2, "e2e4", 0), "e4"), "e4 is the move you played, and it was fine.")
        XCTAssertEqual(m(judge(20, "d2d4", 0), "d4"), "d4 is the engine's move.")
        XCTAssertEqual(m(judge(20, "g1f3", 4), "Nf3"), "Nf3 is also one of the best moves.")
        XCTAssertEqual(m(judge(20, "g1f3", 12), "Nf3"), "Nf3 is better than e4, but the engine finds a stronger move.")
        XCTAssertEqual(m(judge(20, "g1f3", 30), "Nf3"), "Nf3 doesn't fix it either.")
    }

    func testSaveToTraining() {
        let mistake = ply(20, 50, 250, fen: "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR w KQkq - 2 13", uci: "c4f7",
                          best: "d2d3", pv: ["d2d3", "g8f6"], replyPv: ["e8f7", "d2d4"])
        XCTAssertTrue(ReviewLogic.canSaveToTraining(mistake, userColor: .white))
        XCTAssertFalse(ReviewLogic.canSaveToTraining(mistake, userColor: .black))
        var q = mistake; q.bestMove = "c4f7"; XCTAssertFalse(ReviewLogic.canSaveToTraining(q, userColor: .white))
        q = mistake; q.bestMove = nil; XCTAssertFalse(ReviewLogic.canSaveToTraining(q, userColor: .white))

        let row = ReviewLogic.trainingRow(mistake, gameId: "g1", depth: 12, now: "2026-11-29T00:00:00.000Z")
        XCTAssertEqual(row.gameId, "g1")
        XCTAssertEqual(row.fen, mistake.fenBefore)
        XCTAssertEqual(row.moveNumber, 13)
        XCTAssertEqual(row.playedMove, "c4f7")
        XCTAssertEqual(row.correctMoves, [CorrectMove(move: "d2d3", eval: 50)])
        XCTAssertEqual(row.evalSwing, 26)
        XCTAssertEqual(row.sideToMove, "white")
        XCTAssertEqual(row.phase, "middlegame")
        XCTAssertEqual(row.kind, "tactic")
        XCTAssertEqual(row.solutionLine, SolutionLine(pv: ["d2d3", "g8f6"], playedPv: ["e8f7", "d2d4"], v: 1))
        XCTAssertEqual(row.analysisDepth, 12)
        XCTAssertNil(row.deepenedAt)
        q = mistake; q.evalAfter = -30; q.pv = []
        let small = ReviewLogic.trainingRow(q, gameId: "g1", depth: 12, now: "2026-11-29T00:00:00.000Z")
        XCTAssertEqual(small.deepenedAt, "2026-11-29T00:00:00.000Z")
        XCTAssertEqual(small.solutionLine?.pv, ["d2d3"])
    }

    func testScoringAndAccuracy() {
        XCTAssertEqual(ReviewLogic.scoreAnswer(.blunder, verdict: .blunder), 2)
        XCTAssertEqual(ReviewLogic.scoreAnswer(.mistake, verdict: .blunder), 1)
        XCTAssertEqual(ReviewLogic.scoreAnswer(.good, verdict: .blunder), 0)
        XCTAssertEqual(ReviewLogic.scoreAnswer(.great, verdict: .brilliant), 1)
        XCTAssertEqual(ReviewLogic.scoreAnswer(.good, verdict: .brilliant), 0)
        XCTAssertEqual(ReviewLogic.moveAccuracy(winBefore: 60, winAfter: 60), 100, accuracy: 0.5)
        XCTAssertLessThan(ReviewLogic.moveAccuracy(winBefore: 60, winAfter: 30), 30)
        let perfect = [ply(0, 0, 0), ply(1, 0, 0), ply(2, 0, 0)]
        XCTAssertGreaterThan(ReviewLogic.gameAccuracy(perfect, side: .white) ?? 0, 98)
        let series = ReviewLogic.evalSeries([ply(0, 0, -300), ply(1, -300, -300)])
        XCTAssertGreaterThan(series[0], 70)
        XCTAssertLessThan(series[1], 30)
    }

    func testFormatEval() {
        XCTAssertEqual(ReviewLogic.formatEval(80, sideToMove: .white), "+0.8")
        XCTAssertEqual(ReviewLogic.formatEval(80, sideToMove: .black), "-0.8")
        XCTAssertEqual(ReviewLogic.formatEval(0, sideToMove: .white), "0.0")
        XCTAssertEqual(ReviewLogic.formatEval(9997, sideToMove: .white), "#3")
        XCTAssertEqual(ReviewLogic.formatEval(9998, sideToMove: .black), "#-2")
    }
}
