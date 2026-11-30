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
    ///   only on checkmate; a draw target on a draw by rule or when the engine
    ///   accepts the draw (`engineAcceptsDraw`).
    /// The fail rules are the same in both modes.
    enum Rules: Equatable, Sendable {
        case hold(holdMoves: Int)
        case finish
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

    // Win target: the user must keep converting.
    static let winFailBelowPct: Double = 60
    static let winHoldPct: Double = 75 // classifyGameState's missedWin band
    static let winSingleMoveDropPct: Double = 15 // isTrainable

    // Draw target: the user must stay out of a lost position.
    static let drawFailBelowPct: Double = 25 // classifyGameState's alreadyLosing band
    /// `DRAW_HOLD_PCT` (also the scenario verifier's "holdable" bar).
    static let drawHoldPct: Double = 40

    /// `DRAW_ACCEPT_CP`, `DRAW_ACCEPT_MIN_DEPTH`, `DRAW_ACCEPT_QUIET_PLIES` (8 quiet moves each side).
    static let drawAcceptCp = 30
    static let drawAcceptMinDepth = 18
    static let drawAcceptQuietPlies = 16

    /// `RESIGN_CP`: eval (user perspective) at which the progress cue says the engine would resign.
    static let resignCp = 1000

    /// `CONFIRM_ACCEPT_DROP_PCT`: a move within this many points of the best move is as good as best.
    static let confirmAcceptDropPct: Double = 5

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

    /// `judgeTerminal`: whether a terminal position achieves the target for the user.
    static func judgeTerminal(_ terminal: Terminal, target: Target) -> Bool {
        switch terminal {
        case .checkmateByUser: return true // over-delivering on a draw target is fine
        case .checkmateByOpponent: return false
        case .stalemate, .drawRule: return target == .draw
        }
    }

    // MARK: - Judging moves

    /// `judgeUserMove`: one non-terminal user move. A qualifying move extends
    /// the hold streak; in hold mode `holdMoves` in a row adjudicate a success
    /// (in finish mode the streak is only a meter). A move that gives up the
    /// target fails at once. Moves in between neither fail nor extend: the
    /// streak resets, so "held" always means consecutively held.
    static func judgeUserMove(
        target: Target, userWinPctBefore: Double, userWinPctAfter: Double, heldStreak: Int, rules: Rules
    ) -> MoveResult {
        switch target {
        case .win:
            if userWinPctAfter < winFailBelowPct || userWinPctBefore - userWinPctAfter >= winSingleMoveDropPct {
                return MoveResult(verdict: .fail, heldStreak: 0)
            }
        case .draw:
            if userWinPctAfter < drawFailBelowPct {
                return MoveResult(verdict: .fail, heldStreak: 0)
            }
        }
        return passedMove(target: target, userWinPctAfter: userWinPctAfter, heldStreak: heldStreak, rules: rules)
    }

    /// Streak bookkeeping for a move that didn't fail.
    private static func passedMove(target: Target, userWinPctAfter: Double, heldStreak: Int, rules: Rules) -> MoveResult {
        let holdPct = target == .win ? winHoldPct : drawHoldPct
        let next = userWinPctAfter >= holdPct ? heldStreak + 1 : 0
        if case .hold(let n) = rules, next >= n {
            return MoveResult(verdict: .adjudicatedSuccess, heldStreak: next)
        }
        return MoveResult(verdict: .ok, heldStreak: next)
    }

    /// `confirmSlip`: second opinion on a move `judgeUserMove` failed, from
    /// longer searches of the positions before and after it (the horizon can
    /// make the engine's own best move look like it throws the result). A move
    /// only stays a slip when a better move existed:
    /// - the hinted move, or the deeper search's best move, is never a slip;
    /// - a move within `confirmAcceptDropPct` of the best one isn't either;
    /// - anything else is re-judged with the deeper numbers.
    static func confirmSlip(
        target: Target, rules: Rules, heldStreak: Int, playedUci: String,
        hintUci: String?, deepBestUci: String?, userWinPctBefore: Double, userWinPctAfter: Double
    ) -> MoveResult {
        let recommended = playedUci == hintUci || playedUci == deepBestUci
        if recommended || userWinPctBefore - userWinPctAfter < confirmAcceptDropPct {
            return passedMove(target: target, userWinPctAfter: userWinPctAfter, heldStreak: heldStreak, rules: rules)
        }
        return judgeUserMove(
            target: target, userWinPctBefore: userWinPctBefore, userWinPctAfter: userWinPctAfter,
            heldStreak: heldStreak, rules: rules
        )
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
    static func engineAcceptsDraw(fen: String, scoreCp: Int, depth: Int?) -> Bool {
        if trivialDrawMaterial(fen) { return true }
        let quiet = FenMaterial.halfmoveClock(fen) >= drawAcceptQuietPlies
        let level = abs(scoreCp) <= drawAcceptCp
        let deep = (depth ?? 0) >= drawAcceptMinDepth
        return quiet && level && deep
    }

    // MARK: - Repetition

    /// Board + side to move + castling + en passant: what threefold repetition compares.
    static func positionKey(_ fen: String) -> String {
        fen.split(separator: " ").prefix(4).joined(separator: " ")
    }
}
