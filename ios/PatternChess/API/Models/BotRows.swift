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
}

/// `bots.recordGame`: the stored game, whether it was the first win, and who it unlocked.
struct RecordedBotGame: Decodable, Equatable {
    var gameId: String
    var firstWin: Bool
    var unlocked: String?
}

extension API {
    /// `getBotProgress`.
    static func botProgress() async throws -> BotProgress {
        try await RPCClient.shared.call("bots.progress", as: BotProgress.self)
    }

    /// `recordBotGame`: `moves` is SAN movetext ("1. e4 e5 2. Nf3").
    static func recordBotGame(botId: String, userColor: BoardSide, result: String, moves: String, playerName: String?) async throws -> RecordedBotGame {
        try await RPCClient.shared.call("bots.recordGame", [
            "botId": .string(botId),
            "userColor": .string(userColor.rawValue),
            "result": .string(result),
            "moves": .string(moves),
            "playerName": playerName.map(RPCValue.string),
        ], as: RecordedBotGame.self)
    }
}
