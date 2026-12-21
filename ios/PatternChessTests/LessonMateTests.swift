import XCTest
@testable import PatternChess

// Ports "learnDrillStore mates the lesson did not write down"
// (src/state/learnDrillStore.test.ts).

private let kqk = "6k1/Q7/6K1/8/8/8/8/8 w - - 0 1"

private struct MateEngine: LessonEngine {
    /// Score after 1.Qe7 (Black to move).
    var afterQe7: Int
    func analyse(fen: String) async throws -> LessonEval {
        if fen.hasPrefix("6k1/Q7/") { return LessonEval(cp: 9998, pv: []) }
        if fen.hasPrefix("6k1/1Q6/") { return LessonEval(cp: -9999, pv: []) }
        return LessonEval(cp: afterQe7, pv: [])
    }
}

private func node(_ fen: String, _ san: String, _ children: (String) -> [LearnNode] = { _ in [] }) -> LearnNode {
    guard let move = ChessLogic.uci(fromSAN: san, in: fen), let a = ChessLogic.apply(move, to: fen) else {
        fatalError("illegal \(san) in \(fen)")
    }
    return LearnNode(id: "\(san)@\(fen)", san: a.san, uci: move.uci, fen: a.fen, children: children(a.fen))
}

/// The lesson plays 1.Qb7 Kf8 2.Qf7#.
private func mateInTwo() -> LearnChapter {
    LearnChapter(id: "m2", name: "m2", orientation: "white", startFen: kqk, intro: nil, introTs: nil,
                 moves: [node(kqk, "Qb7") { f in [node(f, "Kf8") { f in [node(f, "Qf7#")] }] }])
}

/// The lesson plays 1.Qg7#; 1.Qa8# mates too.
private func mateInOne() -> LearnChapter {
    LearnChapter(id: "m1", name: "m1", orientation: "white", startFen: kqk, intro: nil, introTs: nil,
                 moves: [node(kqk, "Qg7#")])
}

@MainActor
final class LessonMateTests: XCTestCase {
    func testAnUnwrittenMateInOneIsTheLearnersOwnMove() {
        let d = LessonDrill(timing: .instant)
        d.start(mateInOne(), runs: true, refute: true)
        d.play("a7a8")
        XCTAssertEqual(d.phase, .done)
        XCTAssertEqual(d.path.last?.san, "Qa8#")
        XCTAssertEqual(d.totalMisses, 0)
        XCTAssertEqual(d.decisionLog.map(\.result), [.ok])
    }

    func testAMateAsFastAsTheLessonsSaysSoThenPlaysTheLessonsMove() async {
        let d = LessonDrill(timing: .instant, engine: MateEngine(afterQe7: -9999))
        d.start(mateInTwo(), runs: true, refute: true)
        d.play("a7e7")
        await d.settle()
        XCTAssertEqual(d.refutation?.good, true)
        XCTAssertEqual(d.feedback, .good(san: "Qe7", main: "Qb7", mateIn: 2))
        XCTAssertEqual(d.totalMisses, 0)
        d.retry()
        XCTAssertEqual(d.path.first?.san, "Qb7")
    }

    func testASlowerMateIsGoodTooWithoutTheMateWording() async {
        let d = LessonDrill(timing: .instant, engine: MateEngine(afterQe7: -9998))
        d.start(mateInTwo(), runs: true, refute: true)
        d.play("a7e7")
        await d.settle()
        XCTAssertEqual(d.feedback, .good(san: "Qe7", main: "Qb7"))
    }
}
