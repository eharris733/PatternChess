import Foundation

/// Finds move sequences written in a lesson note ("1.e4 c5 2.Nf3", "...Nxc3
/// bxc3", "Qg4") so the player can tap them to see them on the board. A run of
/// move-shaped words counts only when it is legal from one of the candidate
/// positions (most specific first), so a square name in prose stays text; a
/// lone pawn move like "e5" needs a move number or "..." in front. Ports
/// src/learn/commentLines.ts.
enum CommentLines {
    struct Line: Hashable, Sendable {
        /// Position the line starts from.
        var fen: String
        var moves: [LineMove]
    }

    struct Segment: Hashable, Sendable {
        var text: String
        var line: Line?
    }

    private static let san = try! NSRegularExpression(
        pattern: "^(O-O(?:-O)?|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h](?:x[a-h])?[1-8](?:=[QRBN])?)[+#]?[!?]{0,2}$")
    private static let number = try! NSRegularExpression(pattern: "^(\\d+)(\\.{1,3})$")
    private static let token = try! NSRegularExpression(pattern: "^(?:(\\d+)?(\\.{1,3}))?(.+?)[,.;:)]*$")
    private static let word = try! NSRegularExpression(pattern: "\\S+")

    private struct Token {
        var start: Int
        var end: Int
        var san: String
        /// "7." → white's 7th move, "7..." / "..." → black's.
        var number: (move: Int?, black: Bool)?
    }

    private static func groups(_ re: NSRegularExpression, _ s: String) -> [String?]? {
        let ns = s as NSString
        guard let m = re.firstMatch(in: s, range: NSRange(location: 0, length: ns.length)) else { return nil }
        return (0..<m.numberOfRanges).map { i in
            let r = m.range(at: i)
            return r.location == NSNotFound ? nil : ns.substring(with: r)
        }
    }

    private static func matches(_ re: NSRegularExpression, _ s: String) -> Bool {
        re.firstMatch(in: s, range: NSRange(location: 0, length: (s as NSString).length)) != nil
    }

    /// A move word, with any "7." / "7..." / "..." glued to it, trailing punctuation dropped. Offsets are UTF-16.
    private static func moveToken(_ w: String, _ start: Int) -> Token? {
        guard let g = groups(token, w), let body = g[3], matches(san, body) else { return nil }
        let lead = (w as NSString).range(of: body).location
        var t = Token(start: start + (g[2] != nil ? 0 : lead), end: start + lead + (body as NSString).length, san: body)
        if let dots = g[2] { t.number = (g[1].flatMap { Int($0) }, dots.count == 3) }
        return t
    }

    private static func play(_ fen: String, _ tokens: [Token]) -> Line? {
        if let first = tokens.first?.number {
            let black = ChessLogic.sideToMove(fen) == .black
            if black != first.black { return nil }
            if let move = first.move, ChessLogic.moveNumber(fen) != move { return nil }
        }
        var moves: [LineMove] = []
        var current = fen
        for t in tokens {
            var s = t.san
            while let c = s.last, "!?+#".contains(c) { s.removeLast() }
            guard let uci = ChessLogic.uci(fromSAN: s, in: current), let applied = ChessLogic.apply(uci, to: current) else { return nil }
            moves.append(LineMove(san: applied.san, uci: uci.uci, fen: applied.fen))
            current = applied.fen
        }
        return Line(fen: fen, moves: moves)
    }

    /// `splitCommentLines(text, candidates)`.
    static func split(_ text: String, candidates: [String]) -> [Segment] {
        let ns = text as NSString
        let words = word.matches(in: text, range: NSRange(location: 0, length: ns.length)).map {
            (word: ns.substring(with: $0.range), start: $0.range.location)
        }
        var runs: [[Token]] = []
        var run: [Token] = []
        var pending: (start: Int, move: Int, black: Bool)?
        func flush() {
            if !run.isEmpty { runs.append(run) }
            run = []
        }
        for (w, start) in words {
            if let g = groups(number, w), let n = g[1].flatMap({ Int($0) }), let dots = g[2] {
                pending = (start, n, dots.count == 3)
                continue
            }
            guard var t = moveToken(w, start) else {
                pending = nil
                flush()
                continue
            }
            if let p = pending, t.number == nil {
                t.number = (p.move, p.black)
                t.start = p.start
            }
            pending = nil
            run.append(t)
            // Prose punctuation after a move ends the run ("Qg4, and ...", "takes on e4.").
            if let c = w.last, ",.;:)".contains(c) { flush() }
        }
        flush()

        var segments: [Segment] = []
        var at = 0
        for r in runs {
            let lonePawn = r.count == 1 && r[0].number == nil && r[0].san.count == 2 && r[0].san.first.map { ("a"..."h").contains($0) } == true
            if lonePawn { continue }
            var line: Line?
            for fen in candidates {
                line = play(fen, r)
                if line != nil { break }
            }
            guard let line, let first = r.first, let last = r.last else { continue }
            if first.start > at { segments.append(Segment(text: ns.substring(with: NSRange(location: at, length: first.start - at)))) }
            segments.append(Segment(text: ns.substring(with: NSRange(location: first.start, length: last.end - first.start)), line: line))
            at = last.end
        }
        if at < ns.length { segments.append(Segment(text: ns.substring(from: at))) }
        return segments
    }
}
