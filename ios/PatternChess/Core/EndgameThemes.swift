import Foundation

/// The Endgames screen's themes (src/lib/endgameThemes.ts): one entry per
/// ending to know, with its lesson, positions to practice and the player's own
/// games where that kind of ending got away. Every endgame belongs to exactly
/// one theme. The type themes at the end catch what no named one covers.
/// Raw values are the website's ids; the case order is `ENDGAME_THEMES`.
enum EndgameTheme: String, CaseIterable, Hashable, Sendable {
    case lucena, philidor, vancura, backRank, kingLeads, outsidePawn, kingInFront, cornerKing
    case queenVsPawn, oppositeBishops, rookVsBishop, queenMate, rookMate, twoBishops
    // The catch-alls: "Rook endgames".
    case rook, pawn, queen, minor
    case rookMinor = "rook-minor"
    case queenMinor = "queen-minor"
    case mixed

    /// `NAMED_THEMES`.
    static let named: [EndgameTheme] = allCases.filter(\.isNamed)

    /// `isNamedTheme`: it has a lesson and a practice position of the same name.
    var isNamed: Bool { EndgameType(rawValue: rawValue) == nil }

    /// `THEME_TYPE`: the kind of endgame a theme is about.
    var type: EndgameType {
        switch self {
        case .lucena, .philidor, .vancura, .backRank, .rookMate, .rook: .rook
        case .kingLeads, .outsidePawn, .kingInFront, .cornerKing, .pawn: .pawn
        case .queenVsPawn, .queenMate, .queen: .queen
        case .oppositeBishops, .twoBishops, .minor: .minor
        case .rookVsBishop, .rookMinor: .rookMinor
        case .queenMinor: .queenMinor
        case .mixed: .mixed
        }
    }

    /// The type theme ("Rook endgames") for a kind of endgame.
    init(type: EndgameType) { self = EndgameTheme(rawValue: type.rawValue) ?? .mixed }

    /// `themeName`: "Lucena position" (`eg.practice.*`), else the type's label.
    var label: String {
        switch self {
        case .lucena: "Lucena position"
        case .philidor: "Philidor position"
        case .vancura: "Vancura position"
        case .backRank: "Rook on the back rank"
        case .kingLeads: "King in front of the pawn"
        case .outsidePawn: "Outside passed pawn"
        case .kingInFront: "Take the opposition"
        case .cornerKing: "King in the corner"
        case .queenVsPawn: "Queen against a pawn"
        case .oppositeBishops: "Opposite-colored bishops"
        case .rookVsBishop: "Bishop against a rook"
        case .queenMate: "Queen checkmate"
        case .rookMate: "Rook checkmate"
        case .twoBishops: "Two-bishop checkmate"
        default: type.label
        }
    }

    /// `themeLessonSlug`: the lesson's file in src/generated/endgame-lessons/, or nil.
    var lessonSlug: String? {
        guard isNamed else { return nil }
        return "endgame-" + rawValue.reduce(into: "") { out, ch in
            out += ch.isUppercase ? "-\(ch.lowercased())" : String(ch)
        }
    }

    // MARK: - themeFor

    private struct Square { var file = 0; var rank = 0 }
    private struct Pawn: Equatable {
        var file: Int
        /// Ranks still to go before it queens.
        var toGo: Int
        var isRookPawn: Bool { file == 0 || file == 7 }
    }

    /// The board's pawns and kings, read from the FEN.
    private struct Layout {
        var pawns: [BoardSide: [Pawn]] = [.white: [], .black: []]
        var kings: [BoardSide: Square] = [.white: Square(), .black: Square()]

        init(_ fen: String) {
            var rank = 8, file = 0
            for ch in fen.split(separator: " ").first ?? "" {
                if ch == "/" { rank -= 1; file = 0; continue }
                if ch.isASCII, let n = ch.wholeNumberValue { file += n; continue }
                switch ch {
                case "P": pawns[.white]?.append(Pawn(file: file, toGo: 8 - rank))
                case "p": pawns[.black]?.append(Pawn(file: file, toGo: rank - 1))
                case "K": kings[.white] = Square(file: file, rank: rank)
                case "k": kings[.black] = Square(file: file, rank: rank)
                default: break
                }
                file += 1
            }
        }

        /// A passed pawn at least three files from every other pawn: the far bait.
        func hasOutsidePasser(_ side: BoardSide) -> Bool {
            let own = pawns[side] ?? [], other = pawns[side.opposite] ?? []
            guard own.count + other.count >= 3 else { return false }
            return own.indices.contains { i in
                own.indices.allSatisfy { $0 == i || abs(own[$0].file - own[i].file) >= 3 }
                    && other.allSatisfy { abs($0.file - own[i].file) >= 3 }
            }
        }

        /// Rook and one pawn against a rook, the pawn a step or two from queening
        /// with its own king in front of it and the other king cut off: a bridge wins it.
        func isLucena(_ side: BoardSide) -> Bool {
            guard let mine = pawns[side], mine.count == 1, let pawn = mine.first,
                  let king = kings[side], let other = kings[side.opposite],
                  !pawn.isRookPawn, pawn.toGo <= 2 else { return false }
            let kingToGo = side == .white ? 8 - king.rank : king.rank - 1
            return abs(king.file - pawn.file) <= 1 && kingToGo < pawn.toGo && abs(other.file - pawn.file) >= 2
        }
    }

    /// `themeFor`: the theme an ending belongs to, from its material, pawns and
    /// goal. A named ending takes only positions that really are it; every
    /// other one goes under its kind.
    static func of(fen: String, userColor: BoardSide, target: Adjudication.Target) -> EndgameTheme {
        let win = target == .win
        let counts = FenMaterial.pieceCounts(fen)
        let mine = userColor == .white ? counts.white : counts.black
        let theirs = userColor == .white ? counts.black : counts.white
        let layout = Layout(fen)
        let theirPawns = layout.pawns[userColor.opposite] ?? []
        // Only a king left on the other side: which mate it takes.
        if win && theirs.total == 0 && mine.p == 0 {
            if mine.q > 0 { return .queenMate }
            if mine.r > 0 { return .rookMate }
            if mine.b >= 2 { return .twoBishops }
        }
        // One pawn left on the board, and it's theirs.
        let heldPawn = !win && mine.p == 0 && theirPawns.count == 1 ? theirPawns[0] : nil
        let type = EndgameType.classify(fen: fen)
        let plain = EndgameTheme(type: type)
        switch type {
        case .rook:
            guard mine.r == 1, theirs.r == 1 else { return plain }
            if win { return theirs.p == 0 && layout.isLucena(userColor) ? .lucena : plain }
            guard let heldPawn else { return plain }
            return heldPawn.isRookPawn ? .vancura : .philidor
        case .pawn:
            if win {
                if layout.hasOutsidePasser(userColor) { return .outsidePawn }
                return mine.p == 1 && theirs.p == 0 ? .kingLeads : plain
            }
            guard let heldPawn else { return plain }
            return heldPawn.isRookPawn ? .cornerKing : .kingInFront
        case .queen:
            return win && mine.q == 1 && theirs.q == 0 && theirs.p == 1 && mine.p == 0 ? .queenVsPawn : plain
        case .minor:
            return EndgameType.isOppositeColoredBishops(fen: fen) ? .oppositeBishops : plain
        case .rookMinor:
            return !win && mine.b == 1 && mine.n == 0 && mine.r == 0 && mine.p == 0 && theirs.r == 1 && theirs.total == 1
                ? .rookVsBishop : plain
        default:
            return plain
        }
    }

    static func of(_ s: EndgameScenarioRow) -> EndgameTheme { of(fen: s.startFen, userColor: s.side, target: s.target) }
}

/// One theme with what it holds (`ThemeEntry`).
struct EndgameThemeEntry: Identifiable, Equatable, Sendable {
    var theme: EndgameTheme
    /// From the player's games, the easiest to start first.
    var own: [EndgameScenarioRow] = []
    /// The named position first, then more of the same.
    var practice: [EndgameScenarioRow] = []
    var id: EndgameTheme { theme }

    /// The position a theme is pictured by: the named one, else the player's own.
    var picture: EndgameScenarioRow? { practice.first ?? own.first }
    /// The practice position that carries the theme's name.
    var namedPosition: EndgameScenarioRow? {
        theme.isNamed ? practice.first { $0.practice?.name == theme.rawValue } : nil
    }

    /// `DECIDED_CP`: above this the eval says no more about which is easier.
    private static let decidedCp = 1000

    /// `easiestFirst`: the biggest advantage first, then the fewest pieces.
    static func easier(_ a: EndgameScenarioRow, _ z: EndgameScenarioRow) -> Bool {
        let ac = min(decidedCp, a.startCp ?? 0), zc = min(decidedCp, z.startCp ?? 0)
        if ac != zc { return ac > zc }
        return EndgamesIntro.pieceCount(a.startFen) < EndgamesIntro.pieceCount(z.startFen)
    }

    /// `groupByTheme`: every theme with something in it. The ones the player's
    /// own games come from first, the easiest on top, then teaching order.
    static func group(own: [EndgameScenarioRow], practice: [EndgameScenarioRow]) -> [EndgameThemeEntry] {
        var map = Dictionary(uniqueKeysWithValues: EndgameTheme.allCases.map { ($0, EndgameThemeEntry(theme: $0)) })
        for s in own { map[EndgameTheme.of(s)]?.own.append(s) }
        for s in practice {
            if let name = s.practice?.name.flatMap(EndgameTheme.init), name.isNamed {
                map[name]?.practice.insert(s, at: 0)
            } else {
                map[EndgameTheme.of(s)]?.practice.append(s)
            }
        }
        // Swift's sort is stable, like the web's.
        let entries = EndgameTheme.allCases.compactMap { map[$0] }
            .filter { !$0.own.isEmpty || !$0.practice.isEmpty }
            .map { e in
                var e = e
                e.own.sort(by: easier)
                return e
            }
        let mine = entries.filter { !$0.own.isEmpty }.sorted { easier($0.own[0], $1.own[0]) }
        return mine + entries.filter(\.own.isEmpty)
    }
}
