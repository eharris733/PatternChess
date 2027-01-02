import SwiftUI

// MARK: - Copy (the web's en.json eg.* / egDrill.* strings, verbatim)

@MainActor
enum EGCopy {
    static let pageTitle = "Endgames"
    static let choose = "Choose an ending"
    /// `eg.chooseCount`.
    static func chooseCount(done: Int, goal: Int) -> String { "Today's workout: \(done) of \(goal) endgames" }
    static let noGames = "No games yet. Once your chess.com or Lichess games are synced and analyzed, this tab finds the endgames where you dropped points so you can replay them."
    static let introBody = "Play it out against a bot rated about 200 above you."

    /// `eg.typeOne.*`: one scenario's type ("Rook endgame").
    static func typeOne(_ t: EndgameType) -> String {
        switch t {
        case .pawn: "Pawn endgame"
        case .rook: "Rook endgame"
        case .minor: "Minor-piece endgame"
        case .queen: "Queen endgame"
        case .rookMinor: "Rook + minor piece"
        case .queenMinor: "Queen + minor piece"
        case .mixed: "Mixed endgame"
        }
    }

    /// `eg.pill.*` / `eg.goal.*`.
    static func goal(_ target: Adjudication.Target, prefixed: Bool) -> String {
        switch (target, prefixed) {
        case (.win, false): "Win it"
        case (.draw, false): "Hold the draw"
        case (.win, true): "Goal: win it"
        case (.draw, true): "Goal: hold the draw"
        }
    }

    /// `eg.goal.mateBot` / `eg.goal.drawBot` without the name.
    static func goalVerb(_ target: Adjudication.Target) -> String {
        target == .win ? "Checkmate" : "Draw against"
    }

    /// `eg.result.*` under a pass.
    static func passedDetail(_ s: EndgamePlayoutSession, botName: String) -> String {
        let moves = max(1, s.history.count)
        if s.terminal == .checkmateByUser { return moves == 1 ? "checkmate in 1 move" : "checkmate in \(moves) moves" }
        if s.terminal != nil { return moves == 1 ? "a draw in 1 move" : "a draw in \(moves) moves" }
        if s.adjudication == .resigned { return "\(botName) resigned" }
        return "\(botName) accepted the draw"
    }

    /// The failed play-out with no slip to name (`failedMessage`).
    static func failedMessage(_ s: EndgamePlayoutSession) -> String {
        switch s.terminal {
        case .checkmateByOpponent: "Checkmated — the point slipped away again."
        case .stalemate: "Stalemate — the win slipped away."
        case .drawRule: "Drawn by rule — the win slipped away."
        default: s.target == .win ? "That move gives up the win." : "That move gives up the draw."
        }
    }

    /// `LOST_AFTER_SLIP_CP`: a dropped win the engine scores below this (user's view) reads "Lost", not "Draw".
    static let lostAfterSlipCp = 150

    /// `eg.result.won/held/draw/lost`.
    static func verdict(_ s: EndgamePlayoutSession) -> String {
        if s.phase == .passed { return s.target == .win ? "Won" : "Held" }
        let after = s.slip?.evalAfterSlip
        let failedWinIsDraw = s.target == .win && s.terminal != .checkmateByOpponent
            && (s.slip?.drawnOut == true || s.terminal == .stalemate || s.terminal == .drawRule || after == nil || -(after ?? 0) > -lostAfterSlipCp)
        return failedWinIsDraw ? "Draw" : "Lost"
    }

    /// `sr.comesBack`, beside the mastery boxes.
    static func comesBack(days: Int) -> String {
        days == 1 ? "Comes back tomorrow" : "Comes back in \(days) days"
    }

    static func shortDate(_ d: Date) -> String {
        d.formatted(.dateTime.month(.abbreviated).day())
    }
}

/// "Win it" / "Hold the draw": green for a dropped win, gold for a dropped draw.
struct EndgameGoalPill: View {
    let target: Adjudication.Target
    var prefixed = false

    var body: some View {
        let color = target == .win ? PC.correctText : PC.mistakeText
        Text(EGCopy.goal(target, prefixed: prefixed))
            .font(PCFont.pill)
            .foregroundStyle(color)
            .lineLimit(1)
            .fixedSize()
            .padding(.horizontal, 8)
            .padding(.vertical, 4)
            .overlay(Rectangle().strokeBorder(color, lineWidth: PC.border))
            .accessibilityIdentifier("endgame-goal-pill")
    }
}

extension API {
    /// Opponent names for the scenario cards (`games.byIds`, the caller's own games).
    static func gameOpponents(ids: [String]) async throws -> [String: String] {
        struct Row: Decodable { var id: String; var opponent: String? }
        var out: [String: String] = [:]
        for start in stride(from: 0, to: ids.count, by: 100) {
            let chunk = Array(ids[start..<min(start + 100, ids.count)])
            let rows = try await RPCClient.shared.call(
                "games.byIds", ["ids": .array(chunk.map { .string($0) })], as: [Row].self
            )
            for r in rows { if let o = r.opponent, !o.isEmpty { out[r.id] = o } }
        }
        return out
    }
}
