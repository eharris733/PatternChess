import ChessKit
import Foundation

/// Adjudication rules for endgame play-outs vs the engine. Ports
/// src/chess/adjudication.ts. Pure: engine calls and board state live in
/// `EndgamePlayoutSession`; this only judges.
///
/// Every win-percent input is from the USER's perspective (via
/// `WinningChances.winPercent`), whoever is to move.
enum Adjudication {
    /// `PlayoutTarget`: what the position deserved.
    enum Target: String, Codable, Sendable { case win, draw }

    /// `TerminalKind`.
    enum Terminal: String, Codable, Sendable {
        case checkmateByUser = "checkmate-by-user"
        case checkmateByOpponent = "checkmate-by-opponent"
        case stalemate
        case drawRule = "draw-rule"
    }

    /// How a play-out can end successfully (`AdjudicationRules`).
    /// - `hold`: the training-queue drill: hold the deserved result for
    ///   `holdMoves` consecutive user moves and the point is adjudicated yours.
    /// - `finish`: the Endgames screen: play to the end. A win target succeeds
    ///   only on checkmate (the opponent never resigns, `resignationAllowed`);
    ///   a draw target on checkmate, a draw by rule, the engine resigning or
    ///   the engine accepting the draw (`engineAcceptsDraw`).
    /// - `practiceHold`: `finish` for a hold that starts level (Philidor, the
    ///   opposition). The side holding reads slightly worse all the way, so it
    ///   fails only once the position is really going (about -1.7).
    enum Rules: Equatable, Sendable {
        case hold(holdMoves: Int)
        case finish
        case practiceHold

        /// A non-terminal move fails below this win %.
        var failBelowPct: Double { self == .practiceHold ? 35 : Adjudication.failBelowPct }
        /// How level counts as level when the engine accepts a draw.
        var drawAcceptCp: Int { self == .practiceHold ? 60 : Adjudication.drawAcceptCp }
        /// Played to the end (both `finish` kinds).
        var toTheEnd: Bool { if case .hold = self { false } else { true } }
    }

    enum Verdict: String, Equatable, Sendable {
        case ok
        case fail
        case adjudicatedSuccess = "adjudicated-success"
    }

    struct MoveResult: Equatable, Sendable {
        var verdict: Verdict
        var heldStreak: Int
    }

    /// `HOLD_MOVES`: consecutive qualifying user moves for an early adjudicated success (hold mode).
    static let holdMoves = 10
    static let holdRules = Rules.hold(holdMoves: holdMoves)
    static let finishRules = Rules.finish
    /// `PRACTICE_HOLD_RULES`.
    static let practiceHoldRules = Rules.practiceHold

    /// `FAIL_BELOW_PCT`: every play-out starts over +1 for the user, so the one
    /// fail rule is a negative score after their move (win % 50 = an eval of 0).
    static let failBelowPct: Double = 50
    /// A position already below 0 before the move fails only on a drop this big (old queue items).
    static let alreadyBelowDropPct: Double = 5
    /// Hold streaks: a win target holds while clearly winning, a draw target while at 0 or better.
    static let winHoldPct: Double = 75 // classifyGameState's missedWin band
    static let drawHoldPct: Double = failBelowPct

    /// A win that slipped to a dead-level position: after this many user moves
    /// within `deadLevelCp` of 0 the play-out ends as a draw, naming the move
    /// the win went at (`DEAD_LEVEL_MOVES`, `DEAD_LEVEL_CP`).
    static let deadLevelMoves = 8
    static let deadLevelCp = 50

    /// `DRAW_ACCEPT_CP`, `DRAW_ACCEPT_MIN_DEPTH`, `DRAW_ACCEPT_QUIET_PLIES` (8 quiet moves each side).
    static let drawAcceptCp = 30
    static let drawAcceptMinDepth = 18
    static let drawAcceptQuietPlies = 16

    /// `RESIGN_CP`: eval (user perspective) at which the progress cue says the engine would resign.
    static let resignCp = 1000

    /// `RESIGN_MIN_DEPTH`: depth at which a resigning score counts (a mate score always does).
    static let resignMinDepth = 16

    // MARK: - Terminal positions

    /// `terminalState`: game over straight from the rules, checked BEFORE any
    /// engine call (an engine score of 0 is ambiguous there). `userColor`
    /// says who delivered a mate; `repetitions` = how many times this position
    /// has now occurred (a bare FEN has no history, so the caller tracks it).
    static func terminalState(fen: String, userColor: BoardSide, repetitions: Int = 1) -> Terminal? {
        guard fen.split(separator: " ").count >= 2 else { return nil }
        switch ChessLogic.status(fen) {
        case .checkmate:
            let mated = ChessLogic.sideToMove(fen)
            return mated == userColor ? .checkmateByOpponent : .checkmateByUser
        case .stalemate:
            return .stalemate
        default:
            break
        }
        // chess.js isDraw(): fifty-move rule, insufficient material.
        if FenMaterial.halfmoveClock(fen) >= 100 || insufficientMaterial(fen) { return .drawRule }
        if repetitions >= 3 { return .drawRule } // threefold, tracked by the session
        return nil
    }

    /// chess.js `isInsufficientMaterial`: K v K, K+minor v K, or only bishops
    /// (either side) all on one square colour.
    static func insufficientMaterial(_ fen: String) -> Bool {
        let (white, black) = FenMaterial.pieceCounts(fen)
        let nonKing = white.total + black.total
        if nonKing == 0 { return true }
        let bishops = white.b + black.b
        let knights = white.n + black.n
        if nonKing == 1 && (bishops == 1 || knights == 1) { return true }
        if nonKing == bishops {
            let colors = FenMaterial.bishopSquareColors(fen)
            let all = colors.white + colors.black
            if all.allSatisfy({ $0 == .dark }) || all.allSatisfy({ $0 == .light }) { return true }
        }
        return false
    }

    /// `PlayoutStartProblem`: why a play-out can't start from a FEN.
    enum StartProblem: String, Equatable, Sendable {
        case invalidFen = "invalid-fen"
        case gameOver = "game-over"
        case wrongSide = "wrong-side"
    }

    /// `playoutStartProblem`: the FEN doesn't parse, the game is already over
    /// (no legal moves or a draw by rule), or it is the opponent's move. A start
    /// must have the user to move with a legal move, or the board sits dead.
    static func playoutStartProblem(fen: String, userColor: BoardSide) -> StartProblem? {
        guard fen.split(separator: " ").count >= 2, Position(fen: fen) != nil else { return .invalidFen }
        if ChessLogic.legalMoves(fen).isEmpty { return .gameOver }
        if FenMaterial.halfmoveClock(fen) >= 100 || insufficientMaterial(fen) { return .gameOver }
        if ChessLogic.sideToMove(fen) != userColor { return .wrongSide }
        return nil
    }

    /// `judgeTerminal`: whether a terminal position achieves the target for the user.
    static func judgeTerminal(_ terminal: Terminal, target: Target) -> Bool {
        switch terminal {
        case .checkmateByUser: return true // over-delivering on a draw target is fine
        case .checkmateByOpponent: return false
        case .stalemate, .drawRule: return target == .draw
        }
    }

    // MARK: - Judging moves

    /// `judgeUserMove`: one non-terminal user move. Any negative score for the
    /// user fails at once with no second look (the start was over +1). The
    /// recommended move (the hint, the reference search's best) never fails.
    /// A move that didn't fail extends the hold streak when it holds the
    /// target's bar; in hold mode `holdMoves` in a row adjudicate a success.
    static func judgeUserMove(
        target: Target, userWinPctBefore: Double? = nil, userWinPctAfter: Double,
        recommended: Bool = false, heldStreak: Int, rules: Rules
    ) -> MoveResult {
        let failBelow = rules.failBelowPct
        let alreadyBelow = (userWinPctBefore ?? 100) < failBelow
        let madeWorse = !alreadyBelow || (userWinPctBefore ?? 0) - userWinPctAfter >= alreadyBelowDropPct
        if !recommended && userWinPctAfter < failBelow && madeWorse {
            return MoveResult(verdict: .fail, heldStreak: 0)
        }
        let holdPct = target == .win ? winHoldPct : drawHoldPct
        let next = userWinPctAfter >= holdPct ? heldStreak + 1 : 0
        if case .hold(let n) = rules, next >= n {
            return MoveResult(verdict: .adjudicatedSuccess, heldStreak: next)
        }
        return MoveResult(verdict: .ok, heldStreak: next)
    }

    /// `resignationAllowed`: whether the opponent may resign the play-out.
    /// Hold mode (the training queue) and draw targets keep it; a win on the
    /// Endgames screen is played to checkmate (web 2026-12-16).
    static func resignationAllowed(rules: Rules, target: Target) -> Bool {
        !rules.toTheEnd || target == .draw
    }

    /// `engineResigns`: after the user's move the engine sees itself at least
    /// `resignCp` down at real depth, or getting mated: a success for either
    /// target. `scoreCp` = the raw side-to-move score (the opponent to move).
    static func engineResigns(scoreCp: Int, depth: Int?) -> Bool {
        let userCp = -scoreCp
        if userCp >= 9000 { return true }
        return userCp >= resignCp && (depth ?? 0) >= resignMinDepth
    }

    // MARK: - Engine accepts the draw

    private static func singlePiece(_ c: FenMaterial.Counts) -> Character? {
        guard c.total == 1, c.p == 0 else { return nil }
        if c.n > 0 { return "n" }
        if c.b > 0 { return "b" }
        if c.r > 0 { return "r" }
        return "q"
    }

    /// `trivialDrawMaterial`: pawnless, one piece each, and a textbook draw:
    /// R/R, Q/Q, B/B, N/N, B/N. Rook vs minor is deliberately left out
    /// (Philidor isn't a free draw; the engine has to fail to make progress first).
    static func trivialDrawMaterial(_ fen: String) -> Bool {
        let (white, black) = FenMaterial.pieceCounts(fen)
        guard let w = singlePiece(white), let b = singlePiece(black) else { return false }
        if w == b { return true }
        return (w == "b" && b == "n") || (w == "n" && b == "b")
    }

    /// `engineAcceptsDraw` (finish mode, draw target): the engine concedes the
    /// half point when the position is dead level at a meaningful depth and no
    /// pawn move or capture happened for `drawAcceptQuietPlies` plies, or when
    /// the material is a textbook draw. `fen` = the position after the user's
    /// move; `scoreCp` = the raw side-to-move score (only its size matters).
    static func engineAcceptsDraw(fen: String, scoreCp: Int, depth: Int?, acceptCp: Int = drawAcceptCp) -> Bool {
        if trivialDrawMaterial(fen) { return true }
        let quiet = FenMaterial.halfmoveClock(fen) >= drawAcceptQuietPlies
        let level = abs(scoreCp) <= acceptCp
        let deep = (depth ?? 0) >= drawAcceptMinDepth
        return quiet && level && deep
    }

    // MARK: - Repetition

    /// Board + side to move + castling + en passant: what threefold repetition compares.
    static func positionKey(_ fen: String) -> String {
        fen.split(separator: " ").prefix(4).joined(separator: " ")
    }
}
