import XCTest
@testable import PatternChess

/// The drill's pure rules (the web's trainingStore + DrillPanel +
/// TrainingCompleteScreen): three tries, the revealed answer to play, the
/// cost phrase, the counter and segments, and the session-end copy.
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

        // One miss on the log, no requeue: Next ends the one-position session.
        XCTAssertEqual(s.sessionLog, [false])
        XCTAssertEqual(s.totalAttempted, 1)
        XCTAssertEqual(s.totalCorrect, 0)
        s.next()
        XCTAssertEqual(s.phase, .complete)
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

    func testAMissOnTheGameMoveIsLabelledAsSuch() throws {
        let s = session([try row(Self.mateJSON)])
        s.play(UCIMove("h2h3")!)
        XCTAssertEqual(s.miss?.label, "This was the move you played in the game")
        XCTAssertEqual(s.miss?.nudge, false)
    }

    // MARK: Counter and segments

    func testTheSessionTotalIsFixedAndTheCounterMoves() throws {
        let a = try row(Self.mateJSON, id: "a"), b = try row(Self.mateJSON, id: "b"), c = try row(Self.mateJSON, id: "c")
        let s = session([a, b, c])
        XCTAssertEqual(s.counterText, "Blunders · 1 of 3")
        XCTAssertEqual(DrillCopy.segments(results: s.sessionLog, total: s.sessionTotal, current: s.currentFresh),
                       [.current, .pending, .pending])
        s.play(UCIMove("h5f7")!)
        XCTAssertEqual(s.counterText, "Blunders · 1 of 3", "the solved position keeps its number")
        s.next()
        XCTAssertEqual(s.counterText, "Blunders · 2 of 3")
        s.play(UCIMove("h2h3")!)
        XCTAssertEqual(DrillCopy.segments(results: s.sessionLog, total: s.sessionTotal, current: s.currentFresh),
                       [.solved, .missed, .pending])
        XCTAssertEqual(s.sessionTotal, 3)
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

    func testThePrompt() throws {
        let s = session([try row(Self.mateJSON)])
        XCTAssertEqual(s.prompt, "In your game you played h3. Find a better move.")
        let o = session([try row(Self.openingJSON)])
        o.openingExitGames = ["o1": 3]
        XCTAssertEqual(o.prompt, "In 3 games you played 2…f6 here. Find the move strong players play.")
    }

    func testCostPhrase() {
        // evalAfter is from the opponent's side (to move after the blunder).
        XCTAssertEqual(DrillCopy.costPhrase(evalBefore: 100, evalAfter: 800), "like losing a queen")
        XCTAssertEqual(DrillCopy.costPhrase(evalBefore: 0, evalAfter: 500), "like losing a rook")
        XCTAssertEqual(DrillCopy.costPhrase(evalBefore: 0, evalAfter: 300), "like losing a piece")
        XCTAssertEqual(DrillCopy.costPhrase(evalBefore: 0, evalAfter: 100), "like losing a pawn")
        XCTAssertNil(DrillCopy.costPhrase(evalBefore: 0, evalAfter: 40))
        XCTAssertEqual(DrillCopy.costPhrase(evalBefore: 0, evalAfter: 9999), "allows mate in 1")
        XCTAssertEqual(DrillCopy.yourGameLine(san: "Qe6", classification: .blunder, cost: "like losing a rook"),
                       "Your game: Qe6 · Blunder · like losing a rook")
    }

    func testNumberedSan() {
        let fen = "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2"
        XCTAssertEqual(DrillCopy.numberedSan(fen: fen, uci: "b8c6"), "2…Nc6")
        XCTAssertEqual(DrillCopy.numberedSan(fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", uci: "e2e4"), "1.e4")
    }

    func testSessionEndHeadline() {
        XCTAssertEqual(DrillCopy.headline(kind: .blunders, correct: 8, attempted: 10, capped: nil), "Blunders: 8 of 10 first try")
        XCTAssertEqual(DrillCopy.headline(kind: .openings, correct: 2, attempted: 3, capped: nil), "Openings: 2 of 3 first try")
        XCTAssertEqual(DrillCopy.headline(kind: .blunders, correct: 0, attempted: 0, capped: nil), "Session done")
        XCTAssertEqual(DrillCopy.headline(kind: .blunders, correct: 4, attempted: 5, capped: .positions), "Today's blunders: done")
        XCTAssertEqual(DrillCopy.missedBack([true, false, false]), "The 2 you missed come back tomorrow.")
        XCTAssertEqual(DrillCopy.missedBack([false]), "The one you missed comes back tomorrow.")
        XCTAssertNil(DrillCopy.missedBack([true]))
        XCTAssertEqual(DrillCopy.moreButton(kind: .blunders, positionsPerDay: 10), "10 more blunders")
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
        XCTAssertEqual(s.counterText, "Openings · 1 of 1")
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
        XCTAssertEqual(DrillWalkthrough.tip(1, opponent: "magnus", playedSan: "Qe6", side: .white),
                       "This position is from your game against magnus.")
        XCTAssertEqual(DrillWalkthrough.tip(2, opponent: nil, playedSan: "Qe6", side: .white),
                       "You played Qe6 here. It was a blunder.")
        XCTAssertEqual(DrillWalkthrough.tip(3, opponent: nil, playedSan: "Qe6", side: .black),
                       "Find a better move for Black.")
    }
}
