import Foundation

/// The lesson player's words (`lesson.*` in src/i18n/en.json, `feedbackText`
/// and `lessonMarks` in src/components/courses/LessonPlayer.tsx).
enum LessonCopy {
    static let watchVideo = "Watch the video"
    static let closeVideo = "Close video"
    static let hint = "Hint"
    static let skip = "Skip"
    static let backToLesson = "Back to the lesson"
    static let backToBoard = "Back to the board"
    static let nextLine = "Next line"
    static let nextChapter = "Next chapter"
    static let finish = "Finish"
    static let settingUp = "Setting up the position"
    static let settingUpLine = "Setting up the next line"
    static let checking = "Checking the move…"
    static let lineDone = "Line done."
    static let replayDone = "Replay done"
    static let showMoves = "Show the moves"
    static let hideMoves = "Hide the moves"
    static let restartChapter = "Restart the chapter"

    static func toPlay(_ side: BoardSide) -> String { "\(side.label) to play" }
    static func chapterDone(_ n: Int) -> String { "Chapter \(n) done" }
    static func replayMissed(_ n: Int) -> String { "Replay the \(n) you missed" }
    static func lineOf(_ n: Int, _ total: Int) -> String { "Line \(n) of \(total)" }
    static func instead(_ move: String) -> String { "Instead: \(move)" }
    static func subscribe(_ name: String) -> String { "Subscribe to \(name)" }

    /// `name`: who the lesson is from; nil = "the video".
    static func feedback(_ f: LessonDrill.Feedback, name: String?) -> String {
        switch f {
        case .wrong(let last): last ? "Not this one." : "Not this one. Try again."
        case .covered(let san, let last):
            "\(name ?? "The video") covers \(san)\(name == nil ? "" : " in the video") and doesn't recommend it." + (last ? "" : " Try again.")
        case .answer(let san): "The move is \(san)."
        case .good(let san, let main, let mateIn):
            (mateIn.map { "\(san) also mates in \($0)." } ?? "\(san) works too.")
                + (name.map { " Back to the lesson: \($0) plays \(main)." } ?? " Back to the lesson's move, \(main).")
        case .hint(let level): level == 1 ? "The marked piece moves." : "Play the marked move."
        }
    }

    /// A wrong or covered move reads in red.
    static func isMiss(_ f: LessonDrill.Feedback) -> Bool {
        switch f {
        case .wrong, .covered: true
        default: false
        }
    }

    /// The sources mark our own words inside a quote with [brackets]; on screen they only get in the way.
    static func plainNote(_ text: String) -> String {
        text.replacingOccurrences(of: #"\[([^\]]*)\]"#, with: "$1", options: .regularExpression)
    }

    /// `moveLabel`: "6.Nb5" / "6...Nd5", from the position after the move.
    static func moveLabel(_ san: String, fenAfter: String) -> String {
        let n = ChessLogic.moveNumber(fenAfter)
        return ChessLogic.sideToMove(fenAfter) == .black ? "\(n).\(san)" : "\(n - 1)...\(san)"
    }

    /// `holeLabel`: "6.?" / "6...?", the move still to find from `fen`.
    static func holeLabel(_ fen: String) -> String {
        let n = ChessLogic.moveNumber(fen)
        return ChessLogic.sideToMove(fen) == .black ? "\(n)...?" : "\(n).?"
    }

    /// Every timestamp in the lesson, sorted: the video timeline's markers.
    static func marks(_ chapters: [LearnChapter]) -> [Double] {
        var out = Set<Double>()
        func walk(_ nodes: [LearnNode]) {
            for n in nodes {
                if let ts = n.ts { out.insert(ts) }
                walk(n.children)
            }
        }
        for c in chapters {
            if let ts = c.introTs { out.insert(ts) }
            walk(c.moves)
        }
        return out.sorted()
    }
}

/// The lesson's move list: the line so far, its sidelines, and a hole for the
/// move to find. Ports `MoveTree` (src/components/learn/MoveTree.tsx, `lesson`).
enum LessonMoveList {
    indirect enum Item: Equatable {
        case move(LearnNode, label: String)
        case hole(String)
        /// The other moves at this point, each running to its own end.
        case alternatives([[Item]])
    }

    private static let glyphs: [Int: String] = [1: "!", 2: "?", 3: "!!", 4: "??", 5: "!?", 6: "?!",
                                                10: "=", 13: "∞", 14: "⩲", 15: "⩱", 16: "±", 17: "∓", 18: "+−", 19: "−+"]

    static func label(_ n: LearnNode) -> String {
        LessonCopy.moveLabel(n.san, fenAfter: n.fen) + (n.nags ?? []).compactMap { glyphs[$0] }.joined()
    }

    /// `holeAt`: the node whose reply is to find ("root" for the start); nothing shows past it.
    static func items(_ nodes: [LearnNode], startFen: String, revealed: Set<String>, holeAt: String?) -> [Item] {
        seq(nodes, at: ("root", startFen), revealed, holeAt)
    }

    private static func seq(_ options: [LearnNode], at parent: (key: String, fen: String),
                            _ revealed: Set<String>, _ holeAt: String?) -> [Item] {
        var out: [Item] = [], options = options, at = parent
        while true {
            if let holeAt, holeAt == at.key {
                out.append(.hole(LessonCopy.holeLabel(at.fen)))
                return out
            }
            let visible = options.filter { revealed.contains($0.id) }
            guard let main = visible.first else { return out }
            out.append(.move(main, label: label(main)))
            if visible.count > 1 {
                out.append(.alternatives(visible.dropFirst().map { seq([$0], at: at, revealed, holeAt) }))
            }
            at = (main.id, main.fen)
            options = main.children
        }
    }
}
