import XCTest
@testable import PatternChess

// Ports src/state/learnDrillStore.test.ts, src/learn/lessonRuns.test.ts,
// src/learn/describeRefutation.test.ts and src/learn/commentLines.test.ts,
// plus a walk through every line of the French course's day 1 and 2 lessons.

private let start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"

/// A node from `fen` by SAN (the tests' stand-in for the PGN importer).
private func n(_ fen: String, _ san: String, comment: String? = nil, ts: Double? = nil, nags: [Int]? = nil,
               _ children: (String) -> [LearnNode] = { _ in [] }) -> LearnNode {
    guard let move = ChessLogic.uci(fromSAN: san, in: fen), let applied = ChessLogic.apply(move, to: fen) else {
        fatalError("illegal \(san) in \(fen)")
    }
    return LearnNode(id: "\(san)@\(fen.prefix(20))", san: applied.san, uci: move.uci, fen: applied.fen,
                     comment: comment, nags: nags, ts: ts, children: children(applied.fen))
}

private func chapter(_ fen: String = start, side: String = "white", intro: String? = nil, introTs: Double? = nil,
                     _ moves: (String) -> [LearnNode]) -> LearnChapter {
    LearnChapter(id: "c", name: "c", orientation: side, startFen: fen, intro: intro, introTs: introTs, moves: moves(fen))
}

/// Answers by FEN.
private struct FakeEngine: LessonEngine {
    var answer: @Sendable (String) -> LessonEval
    func analyse(fen: String) async throws -> LessonEval { answer(fen) }
}

// MARK: Beats

/// White learner. Intro beat; 1.e4 (quiz, with a sound comment-only sideline
/// 1.d4 and a marked trap 1.f3); 1...c5 commented (beat); 2.Nf3 (quiz, note).
private let beats = chapter(intro: "Welcome.", introTs: 5) { f in [
    n(f, "e4") { f in [
        n(f, "c5", comment: "The Sicilian.", ts: 60) { f in [
            n(f, "Nf3", comment: "Develop.") { f in [n(f, "Nc6") { f in [n(f, "d4")] }] },
        ] },
    ] },
    n(f, "d4", comment: "Fine too."),
    n(f, "f3", comment: "Weakens the king.", nags: [6]),
] }

@MainActor
final class LessonDrillBeatsTests: XCTestCase {
    private var d: LessonDrill!

    override func setUp() async throws {
        d = LessonDrill(timing: .instant)
        d.start(beats)
    }

    func testCountsIntroLearnerMovesAndCommentedOpponentMoves() {
        XCTAssertEqual(LessonDrill.countMoments(beats), 5)
    }

    func testOpensOnTheIntroAndWaitsForContinue() {
        XCTAssertEqual(d.phase, .explain)
        XCTAssertEqual(d.message, "Welcome.")
        XCTAssertEqual(d.messageTs, 5)
        d.play("e2e4")
        XCTAssertTrue(d.path.isEmpty)
        d.next()
        XCTAssertEqual(d.phase, .yourMove)
        XCTAssertEqual(d.momentsDone, 1)
    }

    func testNudgesASoundCommentOnlySidelineWithoutAMiss() {
        d.next()
        d.play("d2d4")
        XCTAssertEqual(d.phase, .yourMove)
        XCTAssertTrue(d.path.isEmpty)
        XCTAssertEqual(d.totalMisses, 0)
        XCTAssertEqual(d.message, "Fine too.")
        XCTAssertEqual(d.aside, "Good move. Now find the main move.")
    }

    func testRejectsAMarkedTrapWithItsComment() {
        d.next()
        d.play("f2f3")
        XCTAssertEqual(d.totalMisses, 1)
        XCTAssertEqual(d.message, "Weakens the king.")
    }

    func testPausesOnACommentedOpponentMoveThenOnTheLearnerNote() {
        d.next()
        d.play("e2e4")
        XCTAssertEqual(d.momentsDone, 2)
        XCTAssertEqual(d.phase, .explain)
        XCTAssertEqual(d.message, "The Sicilian.")
        XCTAssertEqual(d.messageTs, 60)
        d.next()
        XCTAssertEqual(d.momentsDone, 3)
        d.play("g1f3")
        XCTAssertEqual(d.phase, .explain)
        XCTAssertEqual(d.message, "Develop.")
        d.next()
        XCTAssertEqual(d.momentsDone, 4) // the note doesn't count twice
        d.play("d2d4")
        XCTAssertEqual(d.phase, .done)
        XCTAssertEqual(d.momentsDone, 5)
    }
}

// MARK: Runs

/// White learner. Main: 1.e4 e5 2.Nf3 Nc6 3.Bb5 (last note). Opponent
/// sidelines: 1...c5 (commented, answered by 2.Nf3 with an accepted
/// alternative 2.Nc3 that runs on) and 2...d6 (commented, no continuation).
private let runsChapter = chapter { f in [
    n(f, "e4") { f in [
        n(f, "e5") { f in [
            n(f, "Nf3") { f in [
                n(f, "Nc6") { f in [n(f, "Bb5", comment: "The Spanish.", ts: 90)] },
                n(f, "d6", comment: "Philidor.", ts: 180),
            ] },
        ] },
        n(f, "c5", comment: "The Sicilian instead.", ts: 120) { f in [
            n(f, "Nf3") { f in [n(f, "d6") { f in [n(f, "d4")] }] },
            n(f, "Nc3") { f in [n(f, "Nc6") { f in [n(f, "g3") { f in [n(f, "g6") { f in [n(f, "Bg2")] }] }] }] },
        ] },
    ] },
] }

@MainActor
final class LessonDrillRunsTests: XCTestCase {
    private var d: LessonDrill!

    override func setUp() async throws {
        d = LessonDrill(timing: .instant)
        d.start(runsChapter, runs: true)
    }

    func testEnumeratesTheMainLineAndEachOpponentSideline() {
        XCTAssertEqual(d.runs.map { $0.path.map(\.san).joined(separator: " ") }, ["", "e4 c5", "e4 e5 Nf3 d6"])
        // Main: e4, Nf3, Bb5 = 3. Sicilian run: note + Nf3 + d4 = 3. Philidor: note = 1.
        XCTAssertEqual(LessonDrill.countChapterMoments(runsChapter, withRuns: true), 7)
        XCTAssertEqual(d.momentsTotal, 7)
    }

    private func playMain() {
        d.play("e2e4")
        d.play("g1f3")
        d.play("f1b5")
    }

    func testPausesOnTheFinalLearnerNoteBeforeDone() {
        playMain()
        XCTAssertEqual(d.phase, .explain)
        XCTAssertEqual(d.message, "The Spanish.")
        d.next()
        XCTAssertEqual(d.phase, .done)
        XCTAssertEqual(d.momentsDone, 3)
    }

    func testReplaysToASidelineShowsItsNoteThenDrillsTheAnswer() {
        playMain()
        d.next()
        XCTAssertTrue(d.nextRun())
        XCTAssertEqual(d.phase, .explain)
        XCTAssertEqual(d.message, "The Sicilian instead.")
        XCTAssertEqual(d.messageTs, 120)
        d.next()
        XCTAssertEqual(d.phase, .yourMove)
        XCTAssertEqual(d.momentsDone, 4)
        // The accepted alternative 2.Nc3 runs on (3.g3, 4.Bg2): one moment more than Nf3's line.
        d.play("b1c3")
        XCTAssertEqual(d.momentsTotal, 8)
        d.play("g2g3")
        d.play("f1g2")
        XCTAssertEqual(d.phase, .done)
        XCTAssertEqual(d.momentsDone, 7)
    }

    func testASidelineWithNoContinuationIsANoteThenTheRunIsDone() {
        d.nextRun()
        d.nextRun()
        XCTAssertEqual(d.message, "Philidor.")
        d.next()
        XCTAssertEqual(d.phase, .done)
        XCTAssertFalse(d.nextRun())
    }

    func testWithoutRunsAChapterIsJustItsMainLine() {
        d.start(runsChapter)
        XCTAssertEqual(d.runs.count, 1)
        XCTAssertFalse(d.nextRun())
    }

    func testReplayStepsInWithLiveTiming() async throws {
        let live = LessonDrill(timing: .init(opponentDelay: .milliseconds(5), replayStep: .milliseconds(5)))
        live.start(runsChapter, runs: true)
        live.nextRun()
        XCTAssertEqual(live.phase, .replay)
        for _ in 0..<200 where live.phase == .replay { try await Task.sleep(for: .milliseconds(5)) }
        XCTAssertEqual(live.phase, .explain)
        XCTAssertEqual(live.path.map(\.san), ["e4", "c5"])
    }
}

// MARK: Refutations

/// White learner: 1.Rd1 is the move; 1.f4? hangs the queen to ...Bxg2+, and
/// the author wrote the refutation under it.
private let refuteFen = "4r1k1/pb3pp1/1p2p2p/2p3b1/8/5PP1/PPP3QP/2R4K w - - 0 1"
private let refuteChapter = chapter(refuteFen) { f in [
    n(f, "Rd1"),
    n(f, "f4", comment: "What you're missing is the sniper bishop on b7.", ts: 321, nags: [4]) { f in [
        n(f, "Bxg2+") { f in [n(f, "Kxg2")] },
    ] },
    n(f, "Rf1", nags: [2]),
] }

@MainActor
final class LessonDrillRefutationTests: XCTestCase {
    func testPlaysTheAuthoredRefutationUnderAMarkedMove() {
        let d = LessonDrill(timing: .instant)
        d.start(refuteChapter, runs: true, refute: true)
        d.play("f3f4")
        XCTAssertEqual(d.phase, .refute)
        XCTAssertEqual(d.totalMisses, 1)
        XCTAssertTrue(d.message?.contains("sniper bishop") ?? false)
        XCTAssertEqual(d.messageTs, 321)
        let r = try! XCTUnwrap(d.refutation)
        XCTAssertEqual(r.wrong.san, "f4")
        XCTAssertEqual(r.moves.map(\.san), ["Bxg2+", "Kxg2"])
        XCTAssertFalse(r.fromEngine)
        XCTAssertEqual(r.engineText, "Black wins the queen.")
        d.retry()
        XCTAssertEqual(d.phase, .yourMove)
        XCTAssertNil(d.refutation)
        XCTAssertEqual(d.shapes.first, LearnShape(orig: "f3", dest: "f4", brush: "red"))
    }

    func testAsksTheEngineAboutAMarkedMoveWithNoLineUnderIt() async {
        let engine = FakeEngine { fen in
            fen.hasPrefix("4r1k1/pb3pp1") && fen.contains(" w ") ? LessonEval(cp: 500, pv: ["c1d1"]) : LessonEval(cp: 300, pv: ["g5f4", "g3f4"])
        }
        let d = LessonDrill(timing: .instant, engine: engine)
        d.start(refuteChapter, runs: true, refute: true)
        d.play("c1f1")
        XCTAssertEqual(d.refutation?.pending, true)
        await d.settle()
        XCTAssertEqual(d.refutation?.fromEngine, true)
        XCTAssertEqual(d.refutation?.moves.map(\.san), ["Bf4", "gxf4"])
        XCTAssertEqual(d.totalMisses, 1)
    }

    func testAcceptsAnOffTreeMoveTheEngineRatesAsGood() async {
        let d = LessonDrill(timing: .instant, engine: FakeEngine { _ in LessonEval(cp: 0, pv: []) })
        d.start(refuteChapter, runs: true, refute: true)
        d.play("c1e1")
        await d.settle()
        XCTAssertEqual(d.phase, .yourMove)
        XCTAssertEqual(d.totalMisses, 0)
        XCTAssertEqual(d.aside?.hasPrefix("Good move too"), true)
    }

    func testRefutesABadOffTreeMoveWithTheEngineLineAndASentence() async {
        let engine = FakeEngine { fen in
            fen.contains(" w ") ? LessonEval(cp: 600, pv: ["c1d1"]) : LessonEval(cp: 900, pv: ["b7g2", "h1g2"])
        }
        let d = LessonDrill(timing: .instant, engine: engine)
        d.start(refuteChapter, runs: true, refute: true)
        d.play("g2f2") // Qf2: walks off, but say the engine hates it
        await d.settle()
        XCTAssertEqual(d.phase, .refute)
        XCTAssertEqual(d.totalMisses, 1)
        XCTAssertNil(d.message)
        let text = d.refutation?.engineText ?? ""
        XCTAssertTrue(text.contains("winning chances") || text.contains("wins"), text)
    }

    func testWithoutAnEngineStillAnswersAnOffTreeMissAndCountsIt() {
        let d = LessonDrill(timing: .instant)
        d.start(refuteChapter, runs: true, refute: true)
        d.play("c1e1")
        XCTAssertEqual(d.phase, .refute)
        XCTAssertEqual(d.refutation?.pending, false)
        XCTAssertEqual(d.totalMisses, 1)
    }

    func testTwoMissesShowTheMainMove() {
        let d = LessonDrill(timing: .instant)
        d.start(refuteChapter, runs: true, refute: true)
        d.play("f3f4")
        d.retry()
        d.play("c1f1")
        XCTAssertEqual(d.aside, "Try Rd1.")
        d.retry()
        XCTAssertEqual(d.shapes.last, LearnShape(orig: "c1", dest: "d1", brush: "green"))
    }
}

// MARK: Runs (lessonRuns.test.ts)

final class LessonRunsTests: XCTestCase {
    func testMakesARunOfEachOpponentSidelineWithANoteOrContinuation() {
        let ch = chapter { f in [
            n(f, "e4") { f in [
                n(f, "e5") { f in [n(f, "Nf3")] },
                n(f, "c5", comment: "The Sicilian") { f in [n(f, "Nf3")] },
            ] },
        ] }
        XCTAssertEqual(LessonRuns.chapterRuns(ch).map { $0.path.map(\.san).joined(separator: " ") }, ["", "e4 c5"])
    }

    func testNeverDrillsFromUnderALearnerMoveMarkedAsAMistake() {
        let ch = chapter { f in [
            n(f, "e4") { f in [n(f, "e5")] },
            n(f, "f3", nags: [2]) { f in [
                n(f, "e5") { f in [n(f, "g4")] },
                n(f, "d5", comment: "also strong") { f in [n(f, "g4")] },
            ] },
        ] }
        XCTAssertEqual(LessonRuns.chapterRuns(ch).map { $0.path.map(\.san).joined(separator: " ") }, [""])
    }

    func testBadMoveNagsMatchTheWeb() {
        XCTAssertEqual(Set(LearnNAG.badMove), [2, 4, 6])
    }
}

// MARK: describeRefutation

final class DescribeRefutationTests: XCTestCase {
    private func facts(_ fen: String, _ wrong: String, _ reply: [String], _ before: Int? = nil, _ after: Int? = nil) -> DescribeRefutation.Facts {
        let w = DescribeRefutation.lineFromUci(fen, [wrong])[0]
        return .init(fenBefore: fen, wrong: w, line: DescribeRefutation.lineFromUci(w.fen, reply), evalBefore: before, evalAfter: after)
    }

    func testNamesThePieceTheLineWins() {
        XCTAssertEqual(DescribeRefutation.describe(facts(refuteFen, "f3f4", ["b7g2", "h1g2", "g5f6", "b2b3"])), "Black wins the queen.")
    }

    func testReportsAMateTheOpponentNowHas() {
        XCTAssertEqual(DescribeRefutation.describe(facts(refuteFen, "f3f4", ["b7g2"], 600, 9998)), "Black has mate in 2.")
    }

    func testReportsAMateTheLearnerLetSlip() {
        let fen = "5bR1/3n1Q2/p5pk/1pqPp2p/7P/5BK1/5P2/1b6 w - - 0 1"
        XCTAssertEqual(DescribeRefutation.describe(facts(fen, "f7g6", ["b1g6"], 9999, 800)), "You had mate in 1.")
    }

    func testSaysWhenTheLineEndsInMate() {
        let fen = "rnbqkbnr/pppp1ppp/8/4p3/5P2/8/PPPPP1PP/RNBQKBNR w KQkq - 0 2"
        XCTAssertEqual(DescribeRefutation.describe(facts(fen, "g2g4", ["d8h4"])), "Black mates.")
    }

    func testFallsBackToWinningChancesAndToNothing() {
        XCTAssertNil(DescribeRefutation.describe(facts(start, "f2f3", ["e7e5"], 30, -10)))
        let text = DescribeRefutation.describe(facts(start, "f2f3", ["e7e5"], 300, 200)) ?? ""
        XCTAssertNotNil(text.range(of: #"^That gives away \d+% of your winning chances\.$"#, options: .regularExpression), text)
    }
}

// MARK: commentLines

final class CommentLinesTests: XCTestCase {
    /// After 1.e4 c5 2.Nf3 e6 3.d4 cxd4 4.Nxd4 Nf6 5.Nc3 Bb4 6.e5 (Black to move).
    private let afterE5 = "rnbqk2r/pp1p1ppp/4pn2/4P3/1b1N4/2N5/PPP2PPP/R1BQKB1R b KQkq - 0 6"

    private func links(_ text: String, _ fens: [String]) -> [String] {
        CommentLines.split(text, candidates: fens).filter { $0.line != nil }.map(\.text)
    }

    func testFindsANumberedLineFromTheInitialPosition() throws {
        let text = "We reach this after 1.e4 c5 2.Nf3 e6. Then..."
        let segs = CommentLines.split(text, candidates: [afterE5, start])
        let line = try XCTUnwrap(segs.first { $0.line != nil })
        XCTAssertEqual(line.text, "1.e4 c5 2.Nf3 e6")
        XCTAssertEqual(line.line?.moves.map(\.san), ["e4", "c5", "Nf3", "e6"])
        XCTAssertEqual(segs.map(\.text).joined(), text)
    }

    func testLinksALegalMoveWithDotsAndLeavesSquareNamesAlone() {
        XCTAssertEqual(links("...Ne4 loses, because c3 is hanging and g7 falls.", [afterE5]), ["...Ne4"])
    }

    func testSkipsRunsThatAreIllegalFromEveryCandidate() {
        XCTAssertEqual(links("Just like Bb5 in the Spanish.", [afterE5]), [])
    }

    func testRespectsTheMoveNumberWhenPickingTheStart() {
        XCTAssertEqual(links("4...Nf6 puts pressure on e4.", [afterE5, start]), [])
    }

    func testEndsARunAtSentencePunctuation() {
        XCTAssertEqual(links("It hits e4. 5.Nc3 defends.", ["rnbqkb1r/pp1p1ppp/4pn2/8/3NP3/8/PPP2PPP/RNBQKB1R w KQkq - 2 5"]), ["5.Nc3"])
    }
}

// MARK: The French course, every line

@MainActor
final class FrenchLessonWalkTests: XCTestCase {
    private func study(_ name: String) throws -> LearnStudy {
        let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: name, withExtension: "json"))
        return try JSONDecoder().decode(LearnStudy.self, from: Data(contentsOf: url))
    }

    /// Plays the authored main move at every learner node of every run (the
    /// main line, then each opponent sideline), in refute mode: never refuted,
    /// and every moment is counted.
    private func walk(_ name: String) throws -> (chapters: Int, runs: Int, moves: Int) {
        let s = try study(name)
        XCTAssertFalse(s.chapterData.isEmpty)
        XCTAssertEqual(s.speaker, "Metal Eagle")
        var runs = 0, moves = 0
        for ch in s.chapterData {
            // The lead-in reaches the chapter's start position.
            if let lead = ch.leadIn, let last = lead.last {
                let played = ChessLogic.playLine(lead.map(\.uci), from: LessonPlayerModel.standardFen)
                XCTAssertEqual(played.count, lead.count, "\(name) \(ch.name): illegal lead-in")
                XCTAssertEqual(Self.epd(last.fen), Self.epd(ch.startFen), "\(name) \(ch.name): lead-in ends elsewhere")
            }
            let d = LessonDrill(timing: .instant)
            d.start(ch, runs: true, refute: true)
            XCTAssertGreaterThanOrEqual(LessonRuns.chapterDecisions(ch), 1, "\(name) \(ch.name)")
            var run = 0
            while true {
                var guardSteps = 0
                while d.phase != .done {
                    guardSteps += 1
                    if guardSteps > 500 { XCTFail("\(name) \(ch.name) run \(run): stuck in \(d.phase)"); return (0, 0, 0) }
                    switch d.phase {
                    case .explain:
                        d.next()
                    case .yourMove:
                        let main = try XCTUnwrap(d.mainMove, "\(name) \(ch.name): no move to play")
                        // The authored move is legal where it stands.
                        XCTAssertNotNil(ChessLogic.apply(try XCTUnwrap(UCIMove(main.uci)), to: d.fen), "\(name) \(ch.name): \(main.san) illegal")
                        d.play(main.uci)
                        moves += 1
                        XCTAssertNotEqual(d.phase, .refute, "\(name) \(ch.name) run \(run): \(main.san) refuted")
                        XCTAssertEqual(d.totalMisses, 0)
                    case .refute:
                        XCTFail("\(name) \(ch.name): refuted"); return (0, 0, 0)
                    case .idle, .opponent, .replay:
                        XCTFail("\(name) \(ch.name): \(d.phase) with instant timing"); return (0, 0, 0)
                    case .done:
                        break
                    }
                }
                run += 1
                runs += 1
                if !d.nextRun() { break }
            }
            XCTAssertEqual(run, d.runs.count)
            XCTAssertEqual(d.momentsDone, d.momentsTotal, "\(name) \(ch.name): moments")
            XCTAssertEqual(d.momentsTotal, LessonDrill.countChapterMoments(ch, withRuns: true))
        }
        return (s.chapterData.count, runs, moves)
    }

    private static func epd(_ fen: String) -> String { fen.split(separator: " ").prefix(4).joined(separator: " ") }

    func testDay1EveryLine() throws {
        let r = try walk("french-complete-repertoire-d1")
        XCTAssertGreaterThan(r.moves, 3)
        print("french d1: \(r.chapters) chapters, \(r.runs) runs, \(r.moves) learner moves")
    }

    func testDay2EveryLine() throws {
        let r = try walk("french-complete-repertoire-d2")
        XCTAssertGreaterThan(r.moves, 3)
        print("french d2: \(r.chapters) chapters, \(r.runs) runs, \(r.moves) learner moves")
    }

    func testQuotesHaveTimestampsInsideTheVideo() throws {
        for name in ["french-complete-repertoire-d1", "french-complete-repertoire-d2"] {
            let s = try study(name)
            XCTAssertEqual(s.source.flatMap { YouTube.id(fromURL: $0.url) }, "v5O0qL4Z6KY")
            func visit(_ nodes: [LearnNode]) {
                for n in nodes {
                    if let ts = n.ts { XCTAssertTrue(ts >= 0 && ts < 3600, "\(n.san) \(ts)") }
                    visit(n.children)
                }
            }
            s.chapterData.forEach { visit($0.moves) }
        }
    }
}

// MARK: Catalog + course helpers

final class CourseCatalogTests: XCTestCase {
    private func catalog() throws -> CourseCatalog {
        let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "courses-catalog", withExtension: "json"))
        return try JSONDecoder().decode(CourseCatalog.self, from: Data(contentsOf: url))
    }

    func testDecodesTheGeneratedCatalog() throws {
        let c = try catalog()
        XCTAssertEqual(c.freeDays, 2)
        let french = try XCTUnwrap(c.course("french-complete-repertoire"))
        XCTAssertEqual(french.creator.name, "Metal Eagle Chess")
        XCTAssertEqual(french.days.count, 13)
        XCTAssertEqual(french.lessonCountLabel, "13 lessons")
        XCTAssertEqual(french.days[0].lesson, "french-complete-repertoire-d1")
        XCTAssertEqual(french.thumbnailVideo, "v5O0qL4Z6KY")
        XCTAssertTrue(french.kindLabel.hasPrefix("Opening"))
    }

    func testLabels() throws {
        let french = try XCTUnwrap(catalog().course("french-complete-repertoire"))
        XCTAssertEqual(CourseDrill.mistakesLabel(french, 1), "1 mistake in this opening")
        XCTAssertEqual(CourseDrill.mistakesLabel(french, 12), "12 mistakes in this opening")
        XCTAssertTrue(CourseDrill.emptyText(french).hasPrefix("None of your French Defense games as "))
        XCTAssertEqual(YouTube.clock(321), "5:21")
        XCTAssertEqual(YouTube.id(fromURL: "https://www.youtube.com/watch?v=v5O0qL4Z6KY"), "v5O0qL4Z6KY")
        XCTAssertEqual(YouTube.id(fromURL: "https://youtu.be/v5O0qL4Z6KY?t=3"), "v5O0qL4Z6KY")
    }

    @MainActor func testPlanTarget() {
        XCTAssertTrue(AppRouter.lessonTarget("/courses/french-complete-repertoire/3")! == ("french-complete-repertoire", 3))
        XCTAssertNil(AppRouter.lessonTarget("/courses"))
        XCTAssertNil(AppRouter.lessonTarget(nil))
    }
}
