import Foundation

/// The Endgames screen's opponent (src/services/endgameBot.ts +
/// src/hooks/useEndgameOpponent.ts): a Play bot about 200 above the player,
/// the rule the story challengers use (`StoryStrength.targetElo`), played
/// through the story engine (Maia nets with the villain's style, vetted by
/// Stockfish above 2100). The screen names the roster villain nearest that
/// rating; the player may pick any villain instead (the ladder locks don't
/// apply here), remembered per account on the phone.
struct EndgameOpponent: Equatable {
    var bot: Bot
    /// The rating it plays at: the target for the default, the villain's own otherwise.
    var elo: Int
    /// The default "you + 200" pick.
    var isDefault: Bool

    /// `ENDGAME_BOT_OFFSET`.
    static let offset = 200
    /// `ENDGAME_FALLBACK_RATING`: assumed when there's no rating yet.
    static let fallbackRating = 1500

    /// `nearestRosterBot`: the villain nearest `elo`; a tie goes to the stronger one.
    static func nearestRosterBot(_ elo: Int, bots: [Bot] = BotRoster.shared.bots) -> Bot? {
        var best: Bot?
        for b in bots {
            guard let cur = best else { best = b; continue }
            let d = abs(b.elo - elo), bestD = abs(cur.elo - elo)
            if d < bestD || (d == bestD && b.elo > cur.elo) { best = b }
        }
        return best
    }

    /// `defaultEndgameOpponent`: the nearest villain, playing at rating + 200.
    static func defaultFor(rating: Int, bots: [Bot] = BotRoster.shared.bots) -> EndgameOpponent? {
        let elo = StoryStrength.targetElo(rating: rating, offset: offset)
        return nearestRosterBot(elo, bots: bots).map { EndgameOpponent(bot: $0, elo: elo, isDefault: true) }
    }

    /// `endgameOpponent`: the saved pick when it names a villain, else the default.
    static func resolve(rating: Int, pick: String?, bots: [Bot] = BotRoster.shared.bots) -> EndgameOpponent? {
        guard let def = defaultFor(rating: rating, bots: bots) else { return nil }
        guard let pick, let bot = bots.first(where: { $0.id == pick }), bot.id != def.bot.id else { return def }
        return EndgameOpponent(bot: bot, elo: bot.elo, isDefault: false)
    }

    // MARK: - The saved pick

    private static func key(_ userId: String) -> String { "pc:endgame-bot:\(userId)" }

    /// The saved villain id (nil = the default).
    static func savedPick(userId: String?, defaults: UserDefaults = .standard) -> String? {
        guard let userId, let id = defaults.string(forKey: key(userId)),
              BotRoster.shared.bot(id) != nil else { return nil }
        return id
    }

    /// Save the pick; nil (or the default villain) clears it.
    static func savePick(_ botId: String?, userId: String?, defaults: UserDefaults = .standard) {
        guard let userId else { return }
        if let botId { defaults.set(botId, forKey: key(userId)) } else { defaults.removeObject(forKey: key(userId)) }
    }

    // MARK: - Moves

    /// The play-out's reply function: the story engine with this villain's
    /// style at `elo` (no opening lines in an endgame).
    func mover() -> EndgamePlayoutSession.OpponentMover {
        let story = StoryBot(
            id: bot.id, name: bot.name, epithet: "", offset: 0, color: bot.color, scene: "", silent: nil,
            style: bot.style, openings: [], intro: "", rewardText: "", defeat: "", quotes: [:]
        )
        let elo = elo
        return { fens in
            try await StoryEngine.chooseMove(bot: story, elo: elo, history: fens, sans: [])
        }
    }

    /// Warm what this opponent needs while the player looks at the board.
    func preload() { StoryEngine.preload(elo: elo) }
}

/// Who the player is for the opponent rule: their rated strength (`bots.progress`),
/// else the rating they picked on Play, else 1500.
enum EndgameOpponentRating {
    static func load() async -> Int {
        guard let p = try? await API.botProgress() else { return EndgameOpponent.fallbackRating }
        return PlayerStrength.effectiveRating(fromGames: p.story?.rating?.rating, selfRating: p.story?.selfRating)
            ?? EndgameOpponent.fallbackRating
    }
}

/// The first visit to Endgames (src/lib/endgamesIntro.ts) starts the easiest
/// play-out, the one with the fewest pieces, under a one-time bubble.
/// Remembered per account on the phone.
enum EndgamesIntro {
    private static func key(_ userId: String) -> String { "pc:endgames-intro:\(userId)" }

    static func pending(userId: String?, defaults: UserDefaults = .standard) -> Bool {
        guard let userId else { return false }
        return defaults.string(forKey: key(userId)) != "done"
    }

    static func finish(userId: String?, defaults: UserDefaults = .standard) {
        guard let userId else { return }
        defaults.set("done", forKey: key(userId))
    }

    static func reset(userId: String?, defaults: UserDefaults = .standard) {
        guard let userId else { return }
        defaults.removeObject(forKey: key(userId))
    }

    /// `pieceCount`: pieces on the board, kings and pawns included.
    static func pieceCount(_ fen: String) -> Int {
        (fen.split(separator: " ").first ?? "").filter(\.isLetter).count
    }

    /// `fewestPieces`: the item with the fewest pieces (the first on a tie), or nil.
    static func fewestPieces<T>(_ items: [T], fen: (T) -> String) -> T? {
        var best: T?
        var bestN = Int.max
        for item in items {
            let n = pieceCount(fen(item))
            if n < bestN { best = item; bestN = n }
        }
        return best
    }
}
