import Foundation

/// Which endgame a game came to and whether the player was ahead, level or
/// behind in material when it started, from the moves alone. Stored on the
/// game as "rook:level" (`games.endgame`), "none" when it never got to one.
/// Ports src/chess/endgameOfGame.ts.
enum EndgameOfGame {
    /// Plies a position must keep its type, so a trade in progress isn't read as an ending.
    private static let stablePlies = 4
    /// Pieces besides kings and pawns, both sides together, that still make an endgame.
    private static let maxPieces = 4

    private static func points(_ c: FenMaterial.Counts) -> Int { c.p + c.n * 3 + c.b * 3 + c.r * 5 + c.q * 9 }

    /// The ending's type, or nil while too many pieces are left.
    private static func endingType(_ fen: String) -> EndgameType? {
        let (white, black) = FenMaterial.pieceCounts(fen)
        guard white.total - white.p + black.total - black.p <= maxPieces else { return nil }
        let type = EndgameType.classify(fen: fen)
        return type == .mixed ? nil : type
    }

    /// `endgameOfFens`: the stored value for a list of positions, from the player's side.
    static func of(fens: [String], userColor: BoardSide) -> String {
        let types = fens.map(endingType)
        for i in types.indices where i + stablePlies < types.count {
            guard let type = types[i], types[(i + 1)...(i + stablePlies)].allSatisfy({ $0 == type }) else { continue }
            let (white, black) = FenMaterial.pieceCounts(fens[i + stablePlies])
            let diff = (points(white) - points(black)) * (userColor == .white ? 1 : -1)
            return "\(type.rawValue):\(diff == 0 ? "level" : diff > 0 ? "ahead" : "behind")"
        }
        return "none"
    }

    /// `endgameOfPgn`: nil when it can't be judged yet (no side), "none" when it can't be replayed.
    static func of(pgn: String, userColor: String?) -> String? {
        guard let userColor, let side = BoardSide(rawValue: userColor) else { return nil }
        let (start, sans) = PGNMoves.parse(pgn)
        var fen = start
        var fens: [String] = []
        for san in sans {
            // The web drops the whole game when its parser stops at a move.
            guard let uci = ChessLogic.uci(fromSAN: san, in: fen), let next = ChessLogic.apply(uci, to: fen) else { return "none" }
            fen = next.fen
            fens.append(fen)
        }
        return of(fens: fens, userColor: side)
    }
}

/// "You lose 53% of level rook endgames (8 of 15)": why a kind of endgame is
/// worth training, in the player's numbers. Ports src/lib/endgameRecord.ts.
struct EndgameFact: Equatable, Sendable {
    enum Kind: Equatable, Sendable { case levelLost, aheadMissed }
    var kind: Kind
    var type: EndgameType
    var n: Int
    var of: Int
    var pct: Int { Int((100 * Double(n) / Double(of)).rounded()) }

    /// `MIN_RECORD_GAMES`: endings of one kind it takes before a percentage means anything.
    static let minGames = 5

    /// `eg.typeIn.*`: the kind inside a sentence.
    private var typeIn: String {
        switch type {
        case .pawn: "pawn endgames"
        case .rook: "rook endgames"
        case .minor: "minor-piece endgames"
        case .queen: "queen endgames"
        case .rookMinor: "rook and minor-piece endgames"
        case .queenMinor: "queen and minor-piece endgames"
        case .mixed: "mixed endgames"
        }
    }

    /// `eg.fact.levelLost` / `eg.fact.aheadMissed`.
    var text: String {
        switch kind {
        case .levelLost: "You lose \(pct)% of level \(typeIn) (\(n) of \(of))."
        case .aheadMissed: "You don't win \(pct)% of the \(typeIn) you start ahead in (\(n) of \(of))."
        }
    }

    /// `endgameFacts`: one fact per kind of endgame, the level ones lost, else
    /// the better ones not won. `outcome` is win, loss or draw.
    static func facts(_ rows: [(endgame: String?, outcome: String?)]) -> [EndgameType: EndgameFact] {
        struct Tally { var of = 0, lost = 0, won = 0 }
        var tally: [String: Tally] = [:]
        for r in rows {
            guard let key = r.endgame, key != "none", let outcome = r.outcome else { continue }
            tally[key, default: Tally()].of += 1
            if outcome == "loss" { tally[key]?.lost += 1 }
            if outcome == "win" { tally[key]?.won += 1 }
        }
        var out: [EndgameType: EndgameFact] = [:]
        for type in EndgameType.allCases {
            if let level = tally["\(type.rawValue):level"], level.of >= minGames, level.lost > 0 {
                out[type] = EndgameFact(kind: .levelLost, type: type, n: level.lost, of: level.of)
            } else if let ahead = tally["\(type.rawValue):ahead"], ahead.of >= minGames, ahead.won < ahead.of {
                out[type] = EndgameFact(kind: .aheadMissed, type: type, n: ahead.of - ahead.won, of: ahead.of)
            }
        }
        return out
    }

    static func facts(games: [GameStatRow]) -> [EndgameType: EndgameFact] {
        facts(games.map { ($0.endgame, EndgameScenarios.outcome(result: $0.result, userColor: $0.userColor)) })
    }
}
