import Foundation

/// `bots.progress` (functions/_shared/rpc/bots.ts).
struct BotRecord: Decodable, Equatable {
    var botId: String
    var wins: Int
    var losses: Int
    var draws: Int
    var beatenAt: String?

    enum CodingKeys: String, CodingKey {
        case botId = "bot_id"
        case wins, losses, draws
        case beatenAt = "beaten_at"
    }
}

struct BotProgress: Decodable, Equatable {
    var progress: [BotRecord]
    var beaten: [String]
    /// The Lord of the Board for this player (`StoryProgress`, API/StoryEndpoints.swift).
    var story: StoryProgress? = nil
}

/// `bots.recordGame`: the stored game, whether it was the first win, and who it unlocked.
struct RecordedBotGame: Decodable, Equatable {
    var gameId: String
    var firstWin: Bool
    var unlocked: String?
    /// On a first win, the next bot in the pathway (even when a Supporter chapter keeps it closed).
    var next: String? = nil
    /// Gold this win paid, armory gear a story win gave, and whether a rematch still paid today (nil on a server without gold).
    var gold: Int? = nil
    var gear: [String]? = nil
    var repeatPaid: Bool? = nil
}

extension API {
    /// `getBotProgress`.
    static func botProgress() async throws -> BotProgress {
        try await RPCClient.shared.call("bots.progress", as: BotProgress.self)
    }

    /// `recordBotGame`: `moves` is SAN movetext ("1. e4 e5 2. Nf3"). Story
    /// challengers also send the rating they played at (`botElo`, required there).
    static func recordBotGame(botId: String, userColor: BoardSide, result: String, moves: String, playerName: String?,
                              botElo: Int? = nil) async throws -> RecordedBotGame {
        var args: [String: RPCValue?] = [
            "botId": .string(botId),
            "userColor": .string(userColor.rawValue),
            "result": .string(result),
            "moves": .string(moves),
            "playerName": playerName.map(RPCValue.string),
        ]
        if let botElo { args["botElo"] = .int(botElo) }
        return try await RPCClient.shared.call("bots.recordGame", args, as: RecordedBotGame.self)
    }
}
