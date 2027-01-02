import Foundation

/// Someone to play an ending against (`Rival`, src/services/endgameBot.ts).
struct EndgameRival: Identifiable, Equatable {
    enum Source { case stockfish, city, story }
    var id: String
    var name: String
    /// One line about them.
    var about: String
    var from: Source
    var style: BotStyle

    static let stockfishId = "stockfish"

    static let stockfish = EndgameRival(
        id: stockfishId, name: "Stockfish", about: "The strongest engine. It never slips.", from: .stockfish,
        style: BotStyle(sharpness: 0) // unused: the play-out's engine replies
    )

    init(id: String, name: String, about: String, from: Source, style: BotStyle) {
        self.id = id
        self.name = name
        self.about = about
        self.from = from
        self.style = style
    }

    init(_ b: Bot) { self.init(id: b.id, name: b.name, about: b.tagline, from: .city, style: b.style) }
    init(_ b: StoryBot) { self.init(id: b.id, name: b.name, about: b.epithet, from: .story, style: b.style) }
}

/// The Endgames screen's opponent (src/services/endgameBot.ts +
/// src/hooks/useEndgameOpponent.ts): a Play bot about 200 above the player,
/// the rule the story challengers use (`StoryStrength.targetElo`), played
/// through the story engine (Maia nets with the villain's style, vetted by
/// Stockfish above 2100). The screen names the roster villain nearest that
/// rating; the player may pick Stockfish at full strength or any character of
/// the two Play stories instead (the ladder locks don't apply here),
/// remembered per account on the phone.
struct EndgameOpponent: Equatable {
    var bot: EndgameRival
    /// The rating it plays at: the target for the default, their own otherwise; nil = full strength.
    var elo: Int?
    /// The default "you + 200" pick.
    var isDefault: Bool

    /// `opponentStrength`: "1200", or "full strength" for Stockfish.
    var strength: String { Self.strength(elo) }
    static func strength(_ elo: Int?) -> String { elo.map(String.init) ?? "full strength" }

    /// `ENDGAME_BOT_OFFSET`.
    static let offset = 200
    /// `ENDGAME_FALLBACK_RATING`: assumed when there's no rating yet.
    static let fallbackRating = 1500

    /// `rivals`: everyone you can pick, with the rating each plays at for a player rated `rating`.
    static func rivals(rating: Int, bots: [Bot] = BotRoster.shared.bots) -> [(rival: EndgameRival, elo: Int?)] {
        [(.stockfish, nil)]
            + bots.map { (EndgameRival($0), $0.elo) }
            + Story.shared.bots.map { (EndgameRival($0), StoryStrength.targetElo(rating: rating, offset: $0.offset)) }
    }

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

    /// `DEFAULT_ENDGAME_RIVAL_ID`: the campaign character every play-out defaults to.
    static let defaultRivalId = "graegan"

    /// `defaultEndgameOpponent`: the Graegan, playing at rating + 200.
    static func defaultFor(rating: Int, bots: [Bot] = BotRoster.shared.bots) -> EndgameOpponent? {
        let elo = StoryStrength.targetElo(rating: rating, offset: offset)
        let rival = Story.shared.bot(defaultRivalId).map { EndgameRival($0) } ?? nearestRosterBot(elo, bots: bots).map { EndgameRival($0) }
        return rival.map { EndgameOpponent(bot: $0, elo: elo, isDefault: true) }
    }

    /// `endgameOpponent`: the saved pick when it names someone, else the default.
    static func resolve(rating: Int, pick: String?, bots: [Bot] = BotRoster.shared.bots) -> EndgameOpponent? {
        guard let def = defaultFor(rating: rating, bots: bots) else { return nil }
        guard let pick, pick != def.bot.id,
              let r = rivals(rating: rating, bots: bots).first(where: { $0.rival.id == pick }) else { return def }
        return EndgameOpponent(bot: r.rival, elo: r.elo, isDefault: false)
    }

    // MARK: - The saved pick

    private static func key(_ userId: String) -> String { "pc:endgame-bot:\(userId)" }

    /// The saved rival id (nil = the default).
    static func savedPick(userId: String?, defaults: UserDefaults = .standard) -> String? {
        guard let userId, let id = defaults.string(forKey: key(userId)),
              id == EndgameRival.stockfishId || BotRoster.shared.bot(id) != nil || Story.shared.bot(id) != nil
        else { return nil }
        return id
    }

    /// Save the pick; nil (or the default villain) clears it.
    static func savePick(_ botId: String?, userId: String?, defaults: UserDefaults = .standard) {
        guard let userId else { return }
        if let botId { defaults.set(botId, forKey: key(userId)) } else { defaults.removeObject(forKey: key(userId)) }
    }

    // MARK: - Moves

    /// The play-out's reply function: the story engine with this rival's
    /// style at `elo` (no opening lines in an endgame). nil for Stockfish: the
    /// play-out's own engine replies.
    func mover() -> EndgamePlayoutSession.OpponentMover? {
        guard let elo else { return nil }
        let story = StoryBot(
            id: bot.id, name: bot.name, epithet: "", offset: 0, color: "", scene: "", silent: nil,
            style: bot.style, openings: [], intro: "", rewardText: "", defeat: "", quotes: [:]
        )
        return { fens in
            try await StoryEngine.chooseMove(bot: story, elo: elo, history: fens, sans: [])
        }
    }

    /// Warm what this opponent needs while the player looks at the board.
    func preload() { if let elo { StoryEngine.preload(elo: elo) } }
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

/// The first play-out ever shows a one-time bubble (src/lib/endgamesIntro.ts);
/// the screen itself always opens on the list. Remembered per account on the phone.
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
}
