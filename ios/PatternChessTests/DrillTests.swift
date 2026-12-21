import XCTest
@testable import PatternChess

/// The drill's pure rules (the web's trainingStore + DrillPanel +
/// TrainingCompleteScreen): three tries, the revealed answer to play, the
/// missed positions coming back, the counter and segments, and the copy.
@MainActor
final class DrillTests: XCTestCase {
    /// White to move: Qxf7# is the answer; the game move was h3.
    private static let mateJSON = #"""
    {"id":"b1","fen":"r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4",
     "move_number":4,"played_move":"h2h3","side_to_move":"white","kind":"tactic",
     "eval_before":9999,"eval_after":250,
     "correct_moves":[{"move":"h5f7"}],
     "solution_line":{"pv":["h5f7"],"playedPv":["f6h5","g1f3"]}}
    """#

    /// Black to move after 1.e4 e5 2.Nf3: Nc6 is the main book move.
    private static let openingJSON = #"""
    {"id":"o1","fen":"rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2",
     "move_number":2,"played_move":"f7f6","side_to_move":"black","kind":"opening",
     "correct_moves":[{"move":"b8c6"},{"move":"g8f6"}],
     "drill_data":{"openingFamily":"King's Pawn Game","source":"book",
       "theoryMoves":[{"uci":"b8c6","san":"Nc6","games":5120,"share":71,"tier":"otb"},
                      {"uci":"g8f6","san":"Nf6","games":1290,"share":18,"tier":"otb"}]}}
    """#

    private func row(_ json: String, id: String? = nil) throws -> BlunderRow {
        var r = try JSONDecoder().decode(BlunderRow.self, from: Data(json.utf8))
        if let id { r.id = id }
        return r
    }

    private func session(_ items: [BlunderRow]) -> DrillSession {
        let s = DrillSession(items: items, recorder: nil)
        s.useEngine = false
        s.autoSlideBack = false
        s.autoplayRefutation = false
        return s
    }

    // MARK: Tries, reveal, play the answer

    func testThreeMissesRevealTheAnswerToPlay() throws {
        let s = session([try row(Self.mateJSON)])
        XCTAssertEqual(s.triesUsed, 0)
        for n in 1...DrillCopy.tries {
            s.play(UCIMove("h2h3")!)
            XCTAssertEqual(s.phase, .incorrect)
            XCTAssertEqual(s.triesUsed, n)
            XCTAssertTrue(s.arrows.isEmpty, "no arrow or answer on a miss")
            XCTAssertFalse(s.canAdvance, "no Next after a miss")
            s.retry()
            if n < DrillCopy.tries {
                XCTAssertEqual(s.phase, .solving, "misses 1-2 slide back")
                XCTAssertEqual(s.fen, s.current?.fen)
            }
        }
        XCTAssertEqual(s.phase, .revealed)
        XCTAssertEqual(s.answer?.san, "Qxf7#")
        XCTAssertEqual(s.arrows.first?.from, "h5")
        XCTAssertTrue(s.acceptsMove)
        XCTAssertFalse(s.canAdvance)

        // Only the answer is accepted.
        s.play(UCIMove("g1f3")!)
        XCTAssertEqual(s.rejectedAnswers, 1)
        XCTAssertFalse(s.answerPlayed)
        s.play(UCIMove("h5f7")!)
        XCTAssertTrue(s.answerPlayed)
        XCTAssertTrue(s.canAdvance)
        XCTAssertFalse(s.acceptsMove)
        XCTAssertEqual(s.phase, .revealed)

        // One miss on the log; Next brings the position back until it's solved.
        XCTAssertEqual(s.sessionLog, [false])
        XCTAssertEqual(s.totalAttempted, 1)
        XCTAssertEqual(s.totalCorrect, 0)
        XCTAssertEqual(s.missesLeft, 1)
        s.next()
        XCTAssertEqual(s.phase, .solving)
        XCTAssertTrue(s.isReturning)
        XCTAssertEqual(s.triesUsed, 0)
        s.play(UCIMove("h5f7")!)
        XCTAssertEqual(s.phase, .correct)
        XCTAssertEqual(s.sessionLog, [false], "the return never changes the score")
        XCTAssertEqual(s.segmentResults, [true])
        XCTAssertEqual([s.totalAttempted, s.totalCorrect], [1, 0])
        s.next()
        XCTAssertEqual(s.phase, .complete)
    }

    /// White to play: gxh5 wins the queen (trainingStore.tries.test.ts).
    private func freeQueen(_ id: String = "b1", cycle: Int = 2, due: Date = Date().addingTimeInterval(-86_400)) -> BlunderRow {
        try! row(#"""
        {"id":"\#(id)","fen":"4k3/8/8/7q/6P1/8/8/4K3 w - - 0 1","move_number":1,"played_move":"e1d1","side_to_move":"white",
         "correct_moves":[{"move":"g4h5","eval":900}],"eval_before":900,"eval_after":-800,"eval_swing":1700,
         "cycle_number":\#(cycle),"times_correct":2,"times_attempted":2,"last_drill_failed":false,"kind":"tactic",
         "next_drill_at":"\#(ISODate.format(due))"}
        """#)
    }

    private func miss(_ s: DrillSession) {
        s.play(UCIMove("e1e2")!)
        XCTAssertEqual(s.phase, .incorrect)
        s.retry()
    }

    private func solve(_ s: DrillSession) {
        s.play(UCIMove("g4h5")!)
        XCTAssertEqual(s.phase, .correct)
    }

    func testSolvedOnlyAfterAMissComesBackOnceMore() {
        let s = session([freeQueen()])
        miss(s)
        solve(s)
        XCTAssertEqual(s.missesLeft, 1)
        XCTAssertEqual(s.left, 1)
        s.next()
        XCTAssertEqual(s.phase, .solving)
        solve(s)
        XCTAssertEqual(s.missesLeft, 0)
        XCTAssertEqual(s.left, 0)
        s.next()
        XCTAssertEqual(s.phase, .complete)
        XCTAssertFalse(s.cappedOut)
    }

    func testASolveOnTheThirdTryIsStillASolve() {
        let s = session([freeQueen()])
        miss(s)
        miss(s)
        solve(s)
        XCTAssertEqual(s.sessionLog, [false])
    }

    func testMasteryBoxesCountCleanSolvesOnly() {
        let s = session([freeQueen(cycle: 3)])
        solve(s)
        XCTAssertEqual([s.boxesUp, s.newlyMastered], [1, 1])
        XCTAssertEqual(s.currentSr?.cycleNumber, 4)
        XCTAssertTrue(s.earnedBox)

        let m = session([freeQueen()])
        miss(m)
        XCTAssertEqual(m.currentSr?.cycleNumber, 0, "a miss empties the boxes")
        solve(m)
        XCTAssertEqual([m.boxesUp, m.newlyMastered], [0, 0])
        XCTAssertFalse(m.earnedBox)
        m.next()
        solve(m)
        XCTAssertEqual([m.boxesUp, m.newlyMastered], [0, 0], "nor does the return")
    }

    func testAPositionNotDueIsPracticeAndKeepsItsBoxes() {
        let due = Date().addingTimeInterval(3 * 86_400)
        let s = session([freeQueen(due: due)])
        solve(s)
        XCTAssertEqual(s.boxesUp, 0)
        XCTAssertEqual(s.currentSr?.cycleNumber, 2)
        XCTAssertNotNil(s.practiceNote?.practiceDueAt)
        XCTAssertFalse(s.earnedBox)
    }

    func testAMissReturnsAtTheEndAndAfterTenInALongSession() {
        let short = session([freeQueen("a"), freeQueen("b"), freeQueen("c")])
        miss(short)
        solve(short)
        short.next()
        XCTAssertEqual(short.items.map(\.id), ["a", "b", "c", "a"])
        XCTAssertEqual(short.sessionTotal, 3, "a return isn't a new position")
        XCTAssertEqual(short.left, 3)

        let long = session((0..<30).map { freeQueen("p\($0)") })
        miss(long)
        solve(long)
        long.next()
        XCTAssertEqual(long.items[11].id, "p0")
        XCTAssertEqual(long.items.count, 31)
    }

    func testTheDailyLimitNeverBlocksAReturn() {
        let s = session([freeQueen("a"), freeQueen("b")])
        s.shouldStopBeforeNext = { _ in true }
        miss(s)
        solve(s)
        s.next()
        XCTAssertEqual(s.current?.id, "a")
        solve(s)
        s.next()
        XCTAssertEqual(s.phase, .complete)
        XCTAssertTrue(s.cappedOut, "b was held back")
    }

    func testTheBestMoveNeverSwingsTheBar() throws {
        let s = session([freeQueen()])
        solve(s)
        let swing = try XCTUnwrap(s.swing)
        let m = SwingModel(swing, mover: .white)
        XCTAssertNil(m.cost)
        XCTAssertEqual(m.before, m.after, accuracy: 0.001)
        XCTAssertEqual(m.chances, "White 96%")
        let bad = SwingModel(.init(before: 100, after: 250), mover: .black)
        XCTAssertEqual(bad.cost, "−350cp")
        XCTAssertEqual(bad.chances, "Black 59% → 28%")
        XCTAssertEqual(bad.evals, "-1.0 → +2.5")
        XCTAssertNil(SwingModel(.init(before: 100, after: -300), mover: .white).cost, "deeper search never reads as a gain")
        XCTAssertEqual(SwingModel(.init(before: 0, after: 9998), mover: .white).cost, "allows M2")
    }

    func testOnlyTheFirstAttemptCounts() throws {
        let s = session([try row(Self.mateJSON)])
        s.play(UCIMove("h2h3")!)
        s.retry()
        s.play(UCIMove("h5f7")!)
        XCTAssertEqual(s.phase, .correct)
        XCTAssertEqual(s.sessionLog, [false], "a solve after a miss stays a miss")
        XCTAssertEqual(s.totalCorrect, 0)
    }

    func testASolveShowsTheVerdictAndLines() throws {
        let s = session([try row(Self.mateJSON)])
        s.play(UCIMove("h5f7")!)
        XCTAssertEqual(s.phase, .correct)
        XCTAssertEqual(s.solvedSan, "Qxf7#")
        XCTAssertTrue(s.solvedBest)
        XCTAssertEqual(s.sessionLog, [true])
        XCTAssertNotNil(s.bestLine)
        XCTAssertNotNil(s.gameLine)
        XCTAssertEqual(s.gameLine?.hasPrefix("4. h3"), true)
    }

    /// White to move: 1.Rxd8+ (check) Qxd8 2.Qxd8#. A two-move line.
    private static let twoMoveJSON = #"""
    {"id":"b2","fen":"3r2k1/4qppp/8/8/8/8/3R1PPP/3Q2K1 w - - 0 1",
     "move_number":1,"played_move":"h2h3","side_to_move":"white","kind":"tactic",
     "eval_before":900,"eval_after":0,
     "correct_moves":[{"move":"d2d8","eval":900}],
     "solution_line":{"pv":["d2d8","e7d8","d1d8"],"playedPv":[]}}
    """#

    /// After a correct first move that gives check, the opponent's reply plays
    /// and the next move is asked for.
    func testTheOpponentRepliesAfterACheckingFirstMove() async throws {
        let s = session([try row(Self.twoMoveJSON)])
        XCTAssertEqual(s.plies, ["d2d8", "e7d8", "d1d8"])
        s.play(UCIMove("d2d8")!)
        XCTAssertEqual(s.phase, .stepCorrect)
        try await Task.sleep(nanoseconds: 900_000_000)
        XCTAssertEqual(s.phase, .solving, "the reply played")
        XCTAssertEqual(s.ply, 2)
        XCTAssertEqual(s.lastMove?.uci, "e7d8")
        s.play(UCIMove("d1d8")!)
        XCTAssertEqual(s.phase, .correct)
    }

    /// Another stored answer than the line's first move solves the drill at
    /// once: the line's replies belong to the other move.
    func testAStoredAlternativeFirstMoveSolvesAtOnce() throws {
        var r = try row(Self.twoMoveJSON)
        r.correctMoves = [CorrectMove(move: "d2d8", eval: 900), CorrectMove(move: "d2d7", eval: 880)]
        let s = session([r])
        s.play(UCIMove("d2d7")!)
        XCTAssertEqual(s.phase, .correct)
        XCTAssertEqual(s.solvedSan, "Rd7")
        XCTAssertEqual(s.sessionLog, [true])
    }

    func testAMissOnTheGameMoveIsLabelledAsSuch() throws {
        let s = session([try row(Self.mateJSON)])
        s.play(UCIMove("h2h3")!)
        XCTAssertEqual(s.miss?.label, "This was the move you played in the game")
        XCTAssertEqual(s.miss?.nudge, false)
    }

    // MARK: Counter and segments

    func testTheSessionTotalIsFixedAndLeftCountsDown() throws {
        let a = try row(Self.mateJSON, id: "a"), b = try row(Self.mateJSON, id: "b"), c = try row(Self.mateJSON, id: "c")
        let s = session([a, b, c])
        XCTAssertEqual(DrillCopy.left(s.left), "3 left")
        s.play(UCIMove("h5f7")!)
        XCTAssertEqual(s.left, 2)
        s.next()
        s.play(UCIMove("h2h3")!)
        XCTAssertEqual(s.left, 2, "a miss still has to be solved")
        XCTAssertEqual(DrillCopy.segments(results: s.sessionLog, total: s.sessionTotal, current: s.currentFresh),
                       [.solved, .missed, .pending])
        XCTAssertEqual(s.sessionTotal, 3)
        XCTAssertEqual(DrillCopy.title(opening: false, today: true, returning: false), "Today's blunders")
        XCTAssertEqual(DrillCopy.title(opening: true, today: false, returning: false), "Openings")
        XCTAssertEqual(DrillCopy.title(opening: false, today: true, returning: true), "Missed ones")
    }

    func testTheSessionCapLimitsTheTotal() throws {
        let s = session([try row(Self.mateJSON, id: "a"), try row(Self.mateJSON, id: "b"), try row(Self.mateJSON, id: "c")])
        s.sessionCap = 2
        XCTAssertEqual(s.sessionTotal, 2)
    }

    func testSegmentsPadToTheTotal() {
        XCTAssertEqual(DrillCopy.segments(results: [true, false], total: 4, current: true), [.solved, .missed, .current, .pending])
        XCTAssertEqual(DrillCopy.segments(results: [true], total: 1, current: false), [.solved])
    }

    // MARK: Copy

    func testTheGameMoveStaysHiddenUnlessAskedFor() throws {
        let s = session([try row(Self.mateJSON)])
        XCTAssertEqual(s.prompt, "")
        s.revealGameMove = true
        XCTAssertEqual(s.prompt, "In your game you played h3. Find a better move.")
        let o = session([try row(Self.openingJSON)])
        o.openingExitGames = ["o1": 3]
        XCTAssertEqual(o.prompt, "Find the book move.")
        XCTAssertEqual(o.openingPlayedLine, "In 3 games you played 2…f6 here.")
        o.revealGameMove = true
        XCTAssertEqual(o.prompt, "In 3 games you played 2…f6 here. Find the book move.")
    }

    /// DrillPanel.source.test.ts: whose game this position is from.
    func testTheSourceLine() throws {
        let cal = Calendar.current
        let now = try XCTUnwrap(cal.date(from: DateComponents(year: 2026, month: 12, day: 20)))
        let day = try XCTUnwrap(cal.date(from: DateComponents(year: 2026, month: 12, day: 3)))
        let old = try XCTUnwrap(cal.date(from: DateComponents(year: 2025, month: 3, day: 9)))
        XCTAssertEqual(DrillCopy.source(opponent: "magnus", playedAt: day, timeControl: "300+0", now: now),
                       "From your blitz game against magnus, Dec 3.")
        XCTAssertEqual(DrillCopy.source(opponent: "magnus", playedAt: old, timeControl: nil, now: now),
                       "From your game against magnus, Mar 9, 2025.")
        XCTAssertEqual(DrillCopy.source(opponent: "magnus", playedAt: nil, timeControl: "60+0", now: now),
                       "From your bullet game against magnus.")
        XCTAssertNil(DrillCopy.source(opponent: "?", playedAt: day, timeControl: nil, now: now))
        XCTAssertNil(DrillCopy.source(opponent: nil, playedAt: day, timeControl: nil, now: now))
    }

    func testTheMasteryLine() {
        let now = Date()
        XCTAssertEqual(DrillCopy.mastery(2), "2/4 mastery")
        XCTAssertEqual(DrillCopy.comesBack(now.addingTimeInterval(86_400), now: now), "Comes back tomorrow")
        XCTAssertEqual(DrillCopy.comesBack(now.addingTimeInterval(3 * 86_400), now: now), "Comes back in 3 days")
    }

    func testNumberedSan() {
        let fen = "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2"
        XCTAssertEqual(DrillCopy.numberedSan(fen: fen, uci: "b8c6"), "2…Nc6")
        XCTAssertEqual(DrillCopy.numberedSan(fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", uci: "e2e4"), "1.e4")
    }

    func testSessionEndCopy() {
        XCTAssertEqual(DrillCopy.headline(opening: nil, attempted: 12, limited: .positions), "12 positions trained")
        XCTAssertEqual(DrillCopy.headline(opening: "French Defense", attempted: 1, limited: nil), "French Defense: 1 position trained")
        XCTAssertEqual(DrillCopy.headline(opening: nil, attempted: 0, limited: nil), "Session done")
        XCTAssertEqual(DrillCopy.headline(opening: nil, attempted: 0, limited: .positions), "Today's blunders: done")
        XCTAssertEqual(DrillCopy.progress(correct: 8, missed: 2, boxesUp: 5),
                       "8 right on the first try. 5 moved up a box. 2 come back tomorrow.")
        XCTAssertEqual(DrillCopy.progress(correct: 0, missed: 1, boxesUp: 0), "1 comes back tomorrow.")
        XCTAssertNil(DrillCopy.progress(correct: 3, missed: 0, boxesUp: 0))
        XCTAssertEqual(DrillCopy.moreButton(left: 8), "8 more blunders")
        XCTAssertEqual(DrillCopy.moreButton(left: 1), "1 more blunder")
        XCTAssertEqual(DrillCopy.moreButton(left: 0), "Keep going")
    }

    // MARK: Openings

    func testOpeningMissSaysNotBookAndASolveGivesTheVerdict() throws {
        let s = session([try row(Self.openingJSON)])
        s.play(UCIMove("a7a6")!)
        XCTAssertEqual(s.miss?.label, "2…a6 · Not book")
        s.retry()
        s.play(UCIMove("b8c6")!)
        XCTAssertEqual(s.phase, .correct)
        XCTAssertEqual(s.openingVerdict?.kind, .book)
        XCTAssertEqual(s.openingVerdict?.label, "Book move")
        XCTAssertEqual(s.boxesUp, 0, "openings never fill boxes")
    }

    // MARK: Walkthrough

    func testTheWalkthroughShowsOnce() throws {
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "drill-walkthrough-test"))
        defaults.removePersistentDomain(forName: "drill-walkthrough-test")
        XCTAssertFalse(DrillWalkthrough.pending(defaults))
        DrillWalkthrough.markPending(defaults)
        XCTAssertTrue(DrillWalkthrough.pending(defaults))
        DrillWalkthrough.finish(defaults)
        XCTAssertFalse(DrillWalkthrough.pending(defaults))
        XCTAssertEqual(defaults.string(forKey: DrillWalkthrough.key), "done")
        XCTAssertEqual(DrillWalkthrough.tips(reveal: false), [.game, .find, .tries, .mastery])
        XCTAssertEqual(DrillWalkthrough.tips(reveal: true).count, 5)
        XCTAssertEqual(DrillWalkthrough.text(.game, opponent: "magnus", playedSan: "Qe6", side: .white),
                       "This position is from your game against magnus.")
        XCTAssertEqual(DrillWalkthrough.text(.played, opponent: nil, playedSan: "Qe6", side: .white),
                       "You played Qe6 here. It was a blunder.")
        XCTAssertEqual(DrillWalkthrough.text(.find, opponent: nil, playedSan: "Qe6", side: .black),
                       "Find a better move for Black.")
    }
}
