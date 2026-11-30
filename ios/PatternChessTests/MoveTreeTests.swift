import XCTest
@testable import PatternChess

/// Mirrors src/review/moveTree.test.ts.
final class MoveTreeTests: XCTestCase {
    private let start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
    private let e4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"
    private let e4e5 = "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2"
    private let e4e5nf3 = "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2"
    private let e4c5 = "rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2"
    private let e4c5nf3 = "rnbqkbnr/pp1ppppp/8/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2"
    private let d4 = "rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq - 0 1"

    private func game() -> MoveTree {
        MoveTree(startFen: start, moves: [
            .init(uci: "e2e4", san: "e4", fen: e4),
            .init(uci: "e7e5", san: "e5", fen: e4e5),
            .init(uci: "g1f3", san: "Nf3", fen: e4e5nf3),
        ])
    }

    func testMainLine() {
        let t = game()
        XCTAssertEqual(MoveTree.mainNodeId(0), MoveTree.rootId)
        XCTAssertEqual(t[MoveTree.mainNodeId(3)]?.fen, e4e5nf3)
        XCTAssertEqual(t.next(MoveTree.rootId), "m1")
        XCTAssertEqual(t.prev("m2"), "m1")
        XCTAssertNil(t.prev(MoveTree.rootId))
        XCTAssertEqual(t.lineEnd(MoveTree.rootId), "m3")
        XCTAssertEqual(t.path(to: "m3"), [MoveTree.rootId, "m1", "m2", "m3"])
    }

    func testBranching() {
        var t = game()
        let before = t
        XCTAssertEqual(t.addMove(from: "m1", .init(uci: "e7e5", san: "e5", fen: e4e5)), "m2")
        XCTAssertEqual(t, before)
        let c5 = t.addMove(from: "m1", .init(uci: "c7c5", san: "c5", fen: e4c5))
        XCTAssertEqual(c5, "v1")
        XCTAssertEqual(t["v1"]?.main, false)
        XCTAssertEqual(t["v1"]?.ply, 2)
        XCTAssertEqual(t["m1"]?.children, ["m2", "v1"])
        XCTAssertEqual(t.addMove(from: "v1", .init(uci: "g1f3", san: "Nf3", fen: e4c5nf3)), "v2")
        XCTAssertEqual(t.next("v1"), "v2")
        XCTAssertEqual(t.lineEnd("v1"), "v2")
        XCTAssertEqual(t.path(to: "v2"), [MoveTree.rootId, "m1", "v1", "v2"])
        XCTAssertEqual(t.lineEnd(MoveTree.rootId), "m3")
    }

    func testNotation() {
        var t = game()
        t.addMove(from: "m1", .init(uci: "c7c5", san: "c5", fen: e4c5))
        t.addMove(from: "v1", .init(uci: "g1f3", san: "Nf3", fen: e4c5nf3))
        t.addMove(from: MoveTree.rootId, .init(uci: "d2d4", san: "d4", fen: d4))
        let lines = t.notationLines()
        XCTAssertEqual(lines.map(\.depth), [0, 1, 0, 1, 0])
        XCTAssertEqual(lines.map { $0.items.map(\.text).joined(separator: " ") }, ["1. e4", "1. d4", "1… e5", "1… c5 2. Nf3", "2. Nf3"])
        XCTAssertTrue(lines[0].items[0].main)
        XCTAssertFalse(lines[1].items[0].main)
    }

    func testDeleteVariation() {
        var t = game()
        t.addMove(from: "m1", .init(uci: "c7c5", san: "c5", fen: e4c5))
        t.addMove(from: "v1", .init(uci: "g1f3", san: "Nf3", fen: e4c5nf3))
        let snapshot = t
        XCTAssertEqual(t.deleteVariation("m2"), "m2")
        XCTAssertEqual(t, snapshot)
        XCTAssertEqual(t.deleteVariation("v1"), "m1")
        XCTAssertNil(t["v1"])
        XCTAssertNil(t["v2"])
        XCTAssertEqual(t["m1"]?.children, ["m2"])
    }
}
