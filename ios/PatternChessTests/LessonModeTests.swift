import XCTest
@testable import PatternChess

// Ports the lesson mode of src/state/learnDrillStore.test.ts and
// src/lib/courseRecommend.test.ts, plus the player model's own rules
// (src/components/courses/LessonPlayer.tsx) and the saved place.

private let start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"

private func n(_ fen: String, _ san: String, _ comment: String? = nil, ts: Double? = nil, nags: [Int]? = nil,
               _ children: (String) -> [LearnNode] = { _ in [] }) -> LearnNode {
    guard let move = ChessLogic.uci(fromSAN: san, in: fen), let a = ChessLogic.apply(move, to: fen) else {
        fatalError("illegal \(san) in \(fen)")
    }
    return LearnNode(id: "\(san)@\(fen)", san: a.san, uci: move.uci, fen: a.fen, comment: comment, nags: nags, ts: ts, children: children(a.fen))
}

private func chapter(_ name: String = "c", intro: String? = nil, introTs: Double? = nil, _ moves: (String) -> [LearnNode]) -> LearnChapter {
    LearnChapter(id: name, name: name, orientation: "white", startFen: start, intro: intro, introTs: introTs, moves: moves(start))
}

/// 1.e4 (main; 1.d4 is the creator's other good move, 1.f3?! is covered and
/// not recommended) e5 2.Nf3 Nc6 3.Bb5; the sideline 1...c5 is its own line, answered by 2.Nf3.
private func lesson(_ name: String = "c") -> LearnChapter {
    chapter(name) { f in [
        n(f, "e4") { f in [
            n(f, "e5") { f in [n(f, "Nf3") { f in [n(f, "Nc6") { f in [n(f, "Bb5")] }] }] },
            n(f, "c5", "The Sicilian.", ts: 60) { f in [n(f, "Nf3")] },
        ] },
        n(f, "d4", "Fine too.") { f in [n(f, "d5")] },
        n(f, "f3", "Weakens the king.", nags: [6]) { f in [n(f, "e5")] },
    ] }
}

@MainActor
final class LessonModeTests: XCTestCase {
    private var d: LessonDrill!

    override func setUp() async throws {
        d = LessonDrill(timing: .instant)
        d.start(lesson(), runs: true, refute: true)
    }

    private func counts(_ todo: Int, _ missed: Int, _ correct: Int, file: StaticString = #filePath, line: UInt = #line) {
        let c = d.decisionCounts
        XCTAssertEqual([c.todo, c.missed, c.correct], [todo, missed, correct], file: file, line: line)
    }

    private func finishMain() { ["e2e4", "g1f3", "f1b5"].forEach { d.play($0) } }

    func testNotesNeverStopPlayTheyStayUntilYourNextMove() {
        finishMain()
        XCTAssertTrue(d.nextRun())
        XCTAssertEqual(d.phase, .yourMove)
        XCTAssertEqual(d.notes.map(\.text), ["The Sicilian."])
        d.play("g1f3")
        XCTAssertEqual(d.notes, [])
        XCTAssertEqual(d.phase, .done)
    }

    func testOpensAtThePlaceItWasLeft() {
        d.start(lesson(), runs: true, refute: true, found: 2)
        XCTAssertEqual(d.path.map(\.san), ["e4", "e5", "Nf3", "Nc6"])
        XCTAssertEqual(d.phase, .yourMove)
        counts(2, 0, 2)
        // Every move of the main line found: the Sicilian line is next.
        d.start(lesson(), runs: true, refute: true, found: 3)
        XCTAssertEqual(d.runIndex, 1)
        XCTAssertEqual(d.path.map(\.san), ["e4", "c5"])
        XCTAssertEqual(d.notes.map(\.text), ["The Sicilian."])
        // More than there is (the lesson was edited since): from the top.
        d.start(lesson(), runs: true, refute: true, found: 99)
        XCTAssertTrue(d.path.isEmpty)
        XCTAssertEqual(d.phase, .yourMove)
    }

    func testCountsTheDecisionsOfEveryLineAsToDo() {
        XCTAssertEqual(d.decisionsTotal, 4)
        counts(4, 0, 0)
    }

    func testAHintMakesTheDecisionMissed() {
        d.play("e2e4")
        counts(3, 0, 1)
        d.hint()
        counts(2, 1, 1)
        XCTAssertEqual(d.feedback, .hint(level: 1))
        XCTAssertEqual(d.shapes, [LearnShape(orig: "g1", brush: "yellow")])
        d.hint()
        XCTAssertEqual(d.feedback, .hint(level: 2))
        XCTAssertEqual(d.shapes, [LearnShape(orig: "g1", dest: "f3", brush: "yellow")])
        d.hint() // no third level
        XCTAssertEqual(d.hintLevel, 2)
        d.play("g1f3")
        counts(2, 1, 1)
    }

    func testTheCreatorsOtherGoodMoveCounts() {
        d.play("d2d4")
        XCTAssertEqual(d.phase, .refute)
        XCTAssertEqual(d.refutation?.good, true)
        XCTAssertEqual(d.feedback, .good(san: "d4", main: "e4"))
        XCTAssertEqual(d.message, "Fine too.")
        d.retry()
        XCTAssertEqual(d.path.first?.san, "e4")
        counts(3, 0, 1)
    }

    func testTwoMissesGoBackWithoutTheAnswer() {
        d.play("f2f3")
        XCTAssertEqual(d.feedback, .covered(san: "f3", last: false))
        d.retry()
        d.play("f2f3")
        d.retry()
        XCTAssertEqual(d.phase, .yourMove)
        XCTAssertEqual(d.shapes, [])
        XCTAssertNil(d.aside)
        d.play("e2e4")
        counts(3, 1, 0)
    }

    func testTheThirdMissGivesTheAnswer() async throws {
        var t = LessonDrill.Timing.instant
        t.answerShow = .milliseconds(120)
        d = LessonDrill(timing: t)
        d.start(lesson(), runs: true, refute: true)
        for _ in 0..<3 {
            XCTAssertEqual(d.phase, .yourMove)
            d.play("f2f3")
            if d.missesHere < 3 { d.retry() }
        }
        // The third miss says so: no "Try again".
        XCTAssertEqual(d.feedback, .covered(san: "f3", last: true))
        d.retry()
        XCTAssertEqual(d.phase, .answer)
        XCTAssertEqual(d.feedback, .answer(san: "e4"))
        XCTAssertEqual(d.shapes, [LearnShape(orig: "e2", dest: "e4", brush: "green")])
        // The board isn't yours while the answer shows.
        d.play("d2d4")
        XCTAssertEqual(d.phase, .answer)
        for _ in 0..<200 where d.phase == .answer { try await Task.sleep(for: .milliseconds(10)) }
        XCTAssertEqual(d.phase, .yourMove)
        XCTAssertEqual(d.missesHere, 0)
        counts(3, 1, 0)
        // The answered decision is one to replay.
        d.play("g1f3"); d.play("f1b5"); d.nextRun(); d.play("g1f3")
        XCTAssertEqual(d.phase, .done)
        XCTAssertEqual(d.missedToReplay.map(\.count), [0])
    }

    func testAGoodTooMoveAfterAMissStaysAMiss() {
        d.play("f2f3")
        d.retry()
        d.play("d2d4")
        d.retry()
        counts(3, 1, 0)
    }

    func testAReplayGivesTheAnswerAfterThreeMissesToo() {
        d.play("e2e4"); d.hint(); d.play("g1f3"); d.play("f1b5"); d.nextRun(); d.play("g1f3")
        XCTAssertTrue(d.replayMissed())
        for _ in 0..<3 { d.play("b1c3"); d.retry() }
        XCTAssertEqual(d.phase, .done)
        counts(0, 1, 0)
    }

    func testRevealsAMoveOnlyOncePlayed() {
        XCTAssertTrue(d.revealed.isEmpty)
        let ch = d.chapter!
        let (e4, d4, f3) = (ch.moves[0], ch.moves[1], ch.moves[2])
        d.play("e2e4")
        XCTAssertTrue(d.revealed.isSuperset(of: [e4.id, d4.id, d4.children[0].id, f3.id, e4.children[0].id]))
        // 1...c5 is a line still to come; 2.Nf3 isn't found yet.
        XCTAssertFalse(d.revealed.contains(e4.children[1].id))
        XCTAssertFalse(d.revealed.contains(e4.children[0].children[0].id))
        // The list stops at a hole for the move to find.
        let items = LessonMoveList.items(ch.moves, startFen: start, revealed: d.revealed, holeAt: d.path.last?.id)
        XCTAssertEqual(items.last, .hole("2.?"))
        XCTAssertEqual(items.first, .move(e4, label: "1.e4"))
        guard case .alternatives(let alts) = items[1] else { return XCTFail() }
        XCTAssertEqual(alts.count, 2)
        XCTAssertEqual(alts[1].first, .move(f3, label: "1.f3?!"))
        d.play("g1f3"); d.play("f1b5")
        d.nextRun()
        XCTAssertTrue(d.revealed.contains(e4.children[1].id))
    }

    func testReplaysJustTheMissedDecisions() {
        d.play("f2f3"); d.retry(); d.play("e2e4"); d.play("g1f3"); d.hint(); d.play("f1b5")
        d.nextRun()
        d.play("g1f3")
        counts(0, 2, 2)
        XCTAssertGreaterThanOrEqual(d.revealed.count, 9)
        XCTAssertTrue(d.replayMissed())
        XCTAssertEqual(d.phase, .yourMove)
        XCTAssertTrue(d.path.isEmpty)
        counts(2, 0, 0)
        d.play("e2e4")
        counts(1, 0, 1)
        XCTAssertEqual(d.path.map(\.san), ["e4", "e5", "Nf3", "Nc6"])
        d.hint(); d.play("f1b5")
        XCTAssertEqual(d.phase, .done)
        counts(0, 1, 1)
        // Again: only the one still missed.
        XCTAssertTrue(d.replayMissed())
        counts(1, 0, 0)
    }

    func testNothingToReplayAfterACleanChapter() {
        finishMain(); d.nextRun(); d.play("g1f3")
        XCTAssertEqual(d.phase, .done)
        XCTAssertFalse(d.replayMissed())
    }

    func testANoteNeverGivesTheMoveAway() {
        XCTAssertEqual(LessonDrill.withoutMove("The king is stuck. Now Nxd2 wins it.", "Nxd2+"), "The king is stuck.")
        XCTAssertEqual(LessonDrill.withoutMove("Bd2 is the main line.", "d2"), "Bd2 is the main line.")
        XCTAssertEqual(LessonDrill.withoutMove("White goes e4.", "e4"), "")
        d.start(chapter(intro: "Take the centre. I always go e4.", introTs: 5) { f in
            [n(f, "e4") { f in [n(f, "e5") { f in [n(f, "Nf3")] }] }]
        }, runs: true, refute: true)
        XCTAssertEqual(d.notes.map(\.text), ["Take the centre."])
        d.play("e2e4")
        XCTAssertTrue(d.notes.map(\.text).contains("Take the centre. I always go e4."))
    }

    func testCopy() {
        XCTAssertEqual(LessonCopy.feedback(.covered(san: "f3", last: false), name: "Dr. Can"),
                       "Dr. Can covers f3 in the video and doesn't recommend it. Try again.")
        XCTAssertEqual(LessonCopy.feedback(.good(san: "d4", main: "e4"), name: nil), "d4 works too. Back to the lesson's move, e4.")
        XCTAssertEqual(LessonCopy.feedback(.good(san: "d4", main: "e4"), name: "Dr. Can"), "d4 works too. Back to the lesson: Dr. Can plays e4.")
        XCTAssertEqual(LessonCopy.feedback(.good(san: "Qe7", main: "Qb7", mateIn: 2), name: nil),
                       "Qe7 also mates in 2. Back to the lesson's move, Qb7.")
        XCTAssertEqual(LessonCopy.feedback(.wrong(last: true), name: nil), "Not this one.")
        XCTAssertEqual(LessonCopy.plainNote("We go [Nf3] here"), "We go Nf3 here")
        XCTAssertEqual(LessonCopy.marks([lesson()]), [60])
    }
}

// MARK: The player around the drill

@MainActor
final class LessonPlayerModelTests: XCTestCase {
    private func model(place: LessonPlayerModel.Place? = nil) -> LessonPlayerModel {
        let study = LearnStudy(slug: "s", title: "s", author: "a", chapterData: [lesson("one"), lesson("two")])
        return LessonPlayerModel(study: study, video: nil, finishLabel: "Finish the lesson", autoplay: true, engine: nil,
                                 timing: .instant, pace: .fast, initialPlace: place)
    }

    private func play(_ m: LessonPlayerModel, _ moves: String...) { moves.forEach { m.drill.play($0); m.sync() } }

    private func playChapter(_ m: LessonPlayerModel) {
        play(m, "e2e4", "g1f3", "f1b5")
        XCTAssertEqual(m.primary?.title, "Next line")
        m.perform(.nextRun); m.sync()
        play(m, "g1f3")
    }

    func testPlacesChaptersAndTheLastMove() {
        let m = model()
        var places: [LessonPlayerModel.Place] = [], chapters: [Int] = [], last = 0, finished = 0
        m.onPlace = { places.append($0) }
        m.onChapterComplete = { chapters.append($0) }
        m.onLastMove = { last += 1 }
        m.onFinish = { finished += 1 }
        m.begin(); m.sync()
        XCTAssertEqual(m.primary?.title, "Hint")
        playChapter(m)
        XCTAssertEqual(places.map(\.found), [1, 2, 3, 4])
        XCTAssertEqual(places.map(\.total), [8, 8, 8, 8])
        // A finished chapter's place is the next chapter's start.
        XCTAssertEqual([places[3].chapter, places[3].moves], [1, 0])
        XCTAssertEqual(chapters, [0])
        XCTAssertEqual(m.standing.text, "Chapter 1 done")
        XCTAssertEqual(m.primary?.title, "Next chapter")
        m.perform(.nextChapter); m.sync()
        XCTAssertEqual(last, 0)
        playChapter(m)
        XCTAssertEqual(places.last?.found, 8)
        XCTAssertEqual(last, 1)
        XCTAssertEqual(m.primary?.title, "Finish the lesson")
        m.perform(.nextChapter)
        XCTAssertEqual(finished, 1)
    }

    func testOpensWhereItWasLeft() {
        let m = model(place: .init(chapter: 1, moves: 2, found: 6, total: 8))
        m.begin(); m.sync()
        XCTAssertEqual(m.index, 1)
        XCTAssertEqual(m.finished, [0])
        XCTAssertEqual(m.drill.path.map(\.san), ["e4", "e5", "Nf3", "Nc6"])
        XCTAssertEqual(m.segments.results, [true, true])
    }

    func testAWrongMoveResetsByItself() async throws {
        let m = model()
        m.begin(); m.sync()
        play(m, "f2f3")
        XCTAssertEqual(m.preview?.refutation, true)
        XCTAssertEqual(m.segments.results, [false])
        for _ in 0..<200 where m.drill.phase == .refute { try await Task.sleep(for: .milliseconds(5)) }
        XCTAssertEqual(m.drill.phase, .yourMove)
        XCTAssertNil(m.preview)
        XCTAssertTrue(m.boardMovable)
    }
}

// MARK: The saved place

final class LessonPlaceTests: XCTestCase {
    private func row(day: Int = 1, found: Int, videoAt: Double? = nil) -> CoursePlaceRow {
        CoursePlaceRow(courseSlug: "c", day: day, chapter: 0, moves: found, found: found, total: 9, videoAt: videoAt)
    }

    func testKeepsTheFurthestPlaceAndTheClip() {
        var p = CourseProgress(focus: nil, days: [])
        XCTAssertEqual(p.merged(row(found: 2)), row(found: 2))
        p.setPlace(row(found: 5, videoAt: 40), for: "c")
        XCTAssertNil(p.merged(row(found: 2))) // an earlier chapter, played again
        XCTAssertEqual(p.merged(row(found: 6))?.videoAt, 40)
        XCTAssertNil(p.merged(row(day: 2, found: 1))?.videoAt)
        p.setPlace(nil, for: "c")
        XCTAssertNil(p.place("c"))
    }

    func testDecodesProgressWithAndWithoutPlaces() throws {
        let old = try JSONDecoder().decode(CourseProgress.self, from: Data(#"{"focus":null,"days":[]}"#.utf8))
        XCTAssertNil(old.place("c"))
        let json = #"{"focus":"c","days":[],"places":[{"course_slug":"c","day":1,"chapter":0,"moves":3,"found":3,"total":9,"video_at":null}]}"#
        XCTAssertEqual(try JSONDecoder().decode(CourseProgress.self, from: Data(json.utf8)).place("c")?.found, 3)
    }

    func testThePlanIsAskedOncePerCourse() throws {
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "plan-ask-test"))
        defaults.removePersistentDomain(forName: "plan-ask-test")
        XCTAssertTrue(CoursePlanAsk.asked(uid: nil, slug: "c", defaults: defaults))
        XCTAssertFalse(CoursePlanAsk.asked(uid: "u", slug: "c", defaults: defaults))
        CoursePlanAsk.markAsked(uid: "u", slug: "c", defaults: defaults)
        XCTAssertTrue(CoursePlanAsk.asked(uid: "u", slug: "c", defaults: defaults))
        XCTAssertFalse(CoursePlanAsk.asked(uid: "u", slug: "d", defaults: defaults))
    }
}

// MARK: Recommended for you (courseRecommend.test.ts)

final class CourseRecommendTests: XCTestCase {
    private static func course(_ slug: String, _ type: String, _ keys: [String], color: String? = nil, endgame: String? = nil) -> Course {
        Course(slug: slug, title: slug, summary: "", topic: .init(type: type, keys: keys, color: color, endgameType: endgame),
               creator: .init(name: "C", channelUrl: "https://www.youtube.com/@c"), days: [.init(day: 1, title: "d1")])
    }

    private let all = [
        course("caro", "opening", ["Caro-Kann Defense"], color: "black"),
        course("london", "opening", ["London System", "Queen's Pawn Game"], color: "white"),
        course("italian", "opening", ["Italian Game"]),
        course("french", "opening", ["French Defense"], color: "black"),
        course("hanging", "motif", ["leftPieceHanging", "hangingPiece"]),
        course("forks", "motif", ["allowedFork", "missedFork"]),
        course("middle", "phase", ["middlegame"]),
        course("rook", "phase", ["endgame"], endgame: "rook"),
        course("pawn", "phase", ["endgame"], endgame: "pawn"),
    ]

    private func slugs(_ i: CourseRecommend.Input) -> [String] { CourseRecommend.rank(all, i).map(\.id) }
    private func reason(_ slug: String, _ i: CourseRecommend.Input) -> String? { CourseRecommend.rank(all, i).first { $0.id == slug }?.reason }

    func testNothingWithoutData() { XCTAssertEqual(slugs(.init()), []) }

    func testColourAware() {
        XCTAssertEqual(slugs(.init(openings: [.init(family: "Caro-Kann Defense", color: "white", games: 40, costlyExits: 5)])), [])
        XCTAssertEqual(reason("caro", .init(openings: [.init(family: "Caro-Kann Defense", color: "black", games: 40, costlyExits: 5)])),
                       "You play the Caro-Kann Defense in 100% of your games as Black, and left theory with a mistake in 5 of them.")
    }

    func testAnyKeyAndAColourlessCourse() {
        let i = CourseRecommend.Input(openings: [
            .init(family: "Queen's Pawn Game", color: "white", games: 12, costlyExits: 0),
            .init(family: "London System", color: "white", games: 3, costlyExits: 0),
            .init(family: "Italian Game", color: "black", games: 6, costlyExits: 0),
        ])
        XCTAssertEqual(slugs(i), ["london", "italian"])
        XCTAssertEqual(reason("london", i), "You play the Queen's Pawn Game in 100% of your games as White.")
        XCTAssertEqual(reason("italian", i), "You play the Italian Game in 29% of your games.")
    }

    func testMinimumGamesAndCostlyExits() {
        XCTAssertEqual(slugs(.init(openings: [.init(family: "French Defense", color: "black", games: 4, costlyExits: 4)])), [])
        XCTAssertEqual(slugs(.init(openings: [
            .init(family: "Italian Game", color: "white", games: 60, costlyExits: 0),
            .init(family: "French Defense", color: "black", games: 30, costlyExits: 9),
        ])), ["french", "italian"])
    }

    func testMotifs() {
        var i = CourseRecommend.Input(motifCounts: ["leftPieceHanging": 20, "hangingPiece": 4, "allowedFork": 6, "defensiveMistake": 30])
        XCTAssertEqual(slugs(i), ["hanging", "forks"])
        XCTAssertEqual(reason("hanging", i), #"24 of your blunders (100%) are tagged "Left a piece hanging" or "Missed hanging piece"."#)
        XCTAssertEqual(reason("forks", i), #"6 of your blunders (100%) are tagged "Allowed fork"."#)
        i.phaseCounts = .init(opening: 10, middlegame: 60, endgame: 30)
        XCTAssertTrue(reason("hanging", i)!.contains("(24%)"))
        i.motifTagged = 48
        XCTAssertTrue(reason("hanging", i)!.contains("(50%)"))
    }

    func testEndgames() {
        let typed = CourseRecommend.Input(phaseCounts: .init(opening: 5, middlegame: 50, endgame: 45), endgameTypeCounts: [.pawn: 3, .rook: 0])
        XCTAssertFalse(slugs(typed).contains("rook"))
        XCTAssertEqual(reason("pawn", typed), "Pawn endgames: 3 of the 3 endgames you let slip (100%).")
        let prior = CourseRecommend.Input(phaseCounts: .init(opening: 0, middlegame: 10, endgame: 10))
        XCTAssertEqual(slugs(prior), ["middle", "rook", "pawn"])
        XCTAssertEqual(reason("middle", prior), "50% of your blunders came in the middlegame: 10 positions.")
    }

    func testNeverRoundsARealShareDownToZero() {
        XCTAssertEqual(reason("french", .init(openings: [
            .init(family: "French Defense", color: "black", games: 5, costlyExits: 0),
            .init(family: "Sicilian Defense", color: "black", games: 995, costlyExits: 0),
        ])), "You play the French Defense in under 1% of your games as Black.")
    }

    func testSkipsFinishedCourses() {
        XCTAssertEqual(slugs(.init(motifCounts: ["leftPieceHanging": 10], finished: ["hanging"])), [])
    }

    func testAtMostTwoOfOneTypeWhileOthersQualify() {
        let many = [("Caro-Kann Defense", "black"), ("French Defense", "black"), ("Italian Game", "white")]
        var i = CourseRecommend.Input(openings: many.map { .init(family: $0.0, color: $0.1, games: 30, costlyExits: 5) },
                                      motifCounts: ["allowedFork": 3, "defensiveMistake": 97])
        let top = CourseRecommend.recommend(all, i)
        XCTAssertEqual(top.count, 3)
        XCTAssertEqual(top.filter { $0.course.topic.type == "opening" }.count, 2)
        XCTAssertTrue(top.map(\.id).contains("forks"))
        i = .init(openings: zip(many, [30, 20, 10]).map { .init(family: $0.0, color: $0.1, games: $1, costlyExits: 5) })
        XCTAssertEqual(CourseRecommend.recommend(all, i).map(\.id), ["caro", "french", "italian"])
    }
}
