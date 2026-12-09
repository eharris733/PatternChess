import Foundation

/// A story challenger's move at `elo` (src/bots/storyEngine.ts): its opening
/// line while the game matches one, then Maia with its style at that
/// strength, vetted by Stockfish above 2100. A slip skips the vet (Malluk is
/// stronger than he is smart). If the engine fails, Maia's own move stands.
///
/// The web vets with one MultiPV search. Here chesskit hosts one engine per
/// process and `StockfishEngine` runs MultiPV 1, so the vet scores the
/// engine's best with a plain search, then each of Maia's favourite moves
/// with `go searchmoves <move>`; `StoryStrength.vetMove` picks among them.
enum StoryEngine {
    static func chooseMove(bot: StoryBot, elo: Int, history: [String], sans: [String]) async throws -> String? {
        guard let fen = history.last else { return nil }
        if let san = StoryStrength.bookMove(history: sans, lines: bot.openings, rand: .random(in: 0..<1)),
           let move = ChessLogic.uci(fromSAN: san, in: fen), ChessLogic.apply(move, to: fen) != nil {
            return move.uci
        }
        let cfg = StoryStrength.engineFor(elo)
        let style = StoryStrength.styleAt(bot.style, cfg)
        let odds = try await MaiaEngine.shared.policy(net: cfg.net, history: history)
        let legal = odds.keys.compactMap { BotGameSession.describe($0, in: fen) }
        let slip = MaiaPolicy.rollSlip(style, rand: .random(in: 0..<1))
        let dist = MaiaPolicy.distribution(odds, moves: legal, style: style, slip: slip)
        let maiaMove = MaiaPolicy.sample(dist, rand: .random(in: 0..<1))
        guard let vet = cfg.vet, !slip else { return maiaMove }
        let lines = await vetLines(fen: fen, dist: dist, vet: vet)
        return StoryStrength.vetMove(dist, lines: lines, tolCp: vet.tolCp, rand: .random(in: 0..<1)) ?? maiaMove
    }

    /// The engine's best line plus Maia's top `multiPv - 1` other moves, each
    /// scored from the side to move. Empty when the engine fails.
    static func vetLines(fen: String, dist: [String: Double], vet: StoryStrength.VetConfig) async -> [StoryStrength.PvLine] {
        let engine = StockfishEngine.shared
        guard let best = try? await engine.evaluate(fen: fen, depth: 40, movetimeMs: vet.movetimeMs, timeout: 15),
              let bestMove = best.bestMove else { return [] }
        var lines = [StoryStrength.PvLine(move: bestMove, cp: best.scoreCp)]
        let candidates = dist.filter { $0.value > 0 && $0.key != bestMove }
            .sorted { $0.value != $1.value ? $0.value > $1.value : $0.key < $1.key }
            .prefix(max(0, vet.multiPv - 1))
            .map(\.key)
        let each = max(150, vet.movetimeMs / 3)
        for move in candidates {
            guard let ev = try? await engine.evaluate(fen: fen, depth: 40, movetimeMs: each, searchMoves: [move], timeout: 10),
                  ev.bestMove == nil || ev.bestMove == move else { continue }
            lines.append(StoryStrength.PvLine(move: move, cp: ev.scoreCp))
        }
        return lines
    }

    /// Warm the engine while the intro is on screen (only the vetted bands use it).
    static func preload(elo: Int) {
        guard StoryStrength.engineFor(elo).vet != nil else { return }
        Task.detached(priority: .utility) { try? await StockfishEngine.shared.start() }
    }
}
