import Foundation

/// A chapter is drilled as runs: the main line first, then every opponent
/// sideline the author wrote (with a note or a continuation). A sideline run
/// autoplays up to and including that sideline move, then drills the answer.
/// Ports src/learn/lessonRuns.ts.
struct LessonRun: Hashable, Sendable {
    /// Moves autoplayed from the chapter start; the last one is the opponent's sideline. Empty for the main line.
    var path: [LearnNode]

    static let main = LessonRun(path: [])
}

enum LessonRuns {
    static func sideToMove(_ fen: String) -> BoardSide { ChessLogic.sideToMove(fen) }

    /// `chapterRuns`: the main line, then sidelines in move order (earliest branch first; ties keep tree order).
    static func chapterRuns(_ chapter: LearnChapter) -> [LessonRun] {
        var runs: [LessonRun] = []
        let learner = chapter.learnerSide
        func walk(_ parentFen: String, _ nodes: [LearnNode], _ path: [LearnNode]) {
            let opponentMoves = sideToMove(parentFen) != learner
            for (i, n) in nodes.enumerated() {
                // A learner move the author marked as a mistake is a refutation line:
                // never drill from the position it leaves.
                if !opponentMoves && LearnNAG.isBad(n) { continue }
                let here = path + [n]
                if opponentMoves && i > 0 && (!n.children.isEmpty || n.comment != nil) { runs.append(LessonRun(path: here)) }
                walk(n.fen, n.children, here)
            }
        }
        walk(chapter.startFen, chapter.moves, [])
        // A stable sort by length (Swift's sort is stable).
        let sorted = runs.enumerated().sorted { a, b in
            a.element.path.count != b.element.path.count ? a.element.path.count < b.element.path.count : a.offset < b.offset
        }.map(\.element)
        return [.main] + sorted
    }

    /// `runStart`: the position a run's drill starts from, and the moves to drill from there.
    static func runStart(_ chapter: LearnChapter, _ run: LessonRun) -> (fen: String, nodes: [LearnNode]) {
        if let last = run.path.last { return (last.fen, last.children) }
        return (chapter.startFen, chapter.moves)
    }

    /// `runDecisions`: learner decisions along a run playing the main move each time.
    static func runDecisions(_ chapter: LearnChapter, _ run: LessonRun) -> Int {
        var (fen, nodes) = runStart(chapter, run)
        var count = 0
        while let next = nodes.first {
            if sideToMove(fen) == chapter.learnerSide { count += 1 }
            fen = next.fen
            nodes = next.children
        }
        return count
    }

    static func chapterDecisions(_ chapter: LearnChapter) -> Int {
        chapterRuns(chapter).reduce(0) { $0 + runDecisions(chapter, $1) }
    }
}
