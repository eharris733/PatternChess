import XCTest
@testable import PatternChess

/// Local-only sweep: plays every multi-move line in a JSON file
/// (`PC_LINES_FILE`, rows of `{id, fen, side, evalBefore, correct, pv}`) through
/// DrillSession and reports lines where the opponent's reply never comes.
/// Skipped without the file.
@MainActor
final class DrillLineSweepTests: XCTestCase {
    private struct Line: Decodable {
        var id: String
        var fen: String
        var side: String
        var evalBefore: Int?
        var correct: [String]
        var pv: [String]
    }

    func testEveryLineGetsItsReplies() async throws {
        guard let path = ProcessInfo.processInfo.environment["PC_LINES_FILE"] else { throw XCTSkip("no PC_LINES_FILE") }
        let lines = try JSONDecoder().decode([Line].self, from: Data(contentsOf: URL(fileURLWithPath: path)))
        var sessions: [(Line, DrillSession)] = []
        for l in lines {
            let correct = l.correct.map { #"{"move":"\#($0)","eval":\#(l.evalBefore ?? 0)}"# }.joined(separator: ",")
            let pv = l.pv.map { #""\#($0)""# }.joined(separator: ",")
            let json = #"""
            {"id":"\#(l.id)","fen":"\#(l.fen)","move_number":1,"played_move":"a1a1","side_to_move":"\#(l.side)","kind":"tactic",
             "eval_before":\#(l.evalBefore.map(String.init) ?? "null"),"correct_moves":[\#(correct)],"solution_line":{"pv":[\#(pv)]}}
            """#
            let row = try JSONDecoder().decode(BlunderRow.self, from: Data(json.utf8))
            let s = DrillSession(items: [row], recorder: nil)
            s.useEngine = false
            s.autoSlideBack = false
            s.autoplayRefutation = false
            if s.plies.count >= 3 { sessions.append((l, s)) }
        }
        print("SWEEP lines with replies: \(sessions.count) of \(lines.count)")
        var stuck: [String] = []
        var wrong: [String] = []
        // Every session moves in lockstep: user move, wait for the reply, next.
        var step = 0
        while true {
            var moved = false
            for (l, s) in sessions where s.phase == .solving && s.ply == step * 2 {
                guard let uci = s.plies[safe: s.ply], let m = UCIMove(DrillLine.normalize(uci)) else { continue }
                s.play(m)
                moved = true
                if s.phase != .stepCorrect && s.phase != .correct {
                    wrong.append("\(l.id) step \(step) \(uci) → \(s.phase)")
                }
            }
            if !moved { break }
            try await Task.sleep(nanoseconds: 900_000_000)
            for (l, s) in sessions where s.phase == .stepCorrect {
                stuck.append("\(l.id) after \(s.plies.prefix(s.ply + 1).joined(separator: " ")) | \(l.fen) | line \(s.plies.joined(separator: " "))")
            }
            step += 1
        }
        let solved = sessions.filter { $0.1.phase == .correct }.count
        print("SWEEP solved \(solved) of \(sessions.count); stuck \(stuck.count); wrong \(wrong.count)")
        for s in stuck.prefix(40) { print("SWEEP STUCK \(s)") }
        for w in wrong.prefix(40) { print("SWEEP WRONG \(w)") }
        // Another stored first move than the line's (`correct_moves` beyond pv[0]).
        var altStuck: [String] = []
        var altSessions: [(Line, String, DrillSession)] = []
        for (l, s0) in sessions {
            for alt in l.correct where !DrillLine.sameUci(alt, s0.plies[0]) {
                let s = DrillSession(items: [s0.items[0]], recorder: nil)
                s.useEngine = false
                s.autoSlideBack = false
                s.autoplayRefutation = false
                if let m = UCIMove(DrillLine.normalize(alt)) { s.play(m) }
                altSessions.append((l, alt, s))
            }
        }
        try await Task.sleep(nanoseconds: 900_000_000)
        for (l, alt, s) in altSessions where s.phase != .correct {
            altStuck.append("\(l.id) played \(alt) (line \(s.plies.joined(separator: " "))) → \(s.phase) \(s.stepFeedback ?? "")")
        }
        print("SWEEP alternative first moves: \(altSessions.count); not solved: \(altStuck.count)")
        for a in altStuck.prefix(15) { print("SWEEP ALT \(a)") }
        XCTAssertTrue(stuck.isEmpty, "\(stuck.count) lines never got a reply")
        XCTAssertTrue(altStuck.isEmpty, "\(altStuck.count) alternative first moves left the drill hanging")
        XCTAssertTrue(wrong.isEmpty)
    }
}

private extension Array {
    subscript(safe i: Int) -> Element? { indices.contains(i) ? self[i] : nil }
}
