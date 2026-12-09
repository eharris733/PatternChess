import Foundation

// The Lord of the Board's RPCs (functions/_shared/rpc/bots.ts, the web's
// src/services/db/bots.ts). `bots.progress` carries `story`; finished duels go
// through `API.recordBotGame(… botElo:)`.

/// `bots.progress` → `story`.
struct StoryProgress: Decodable, Equatable {
    /// The player's current strength from rated games (`currentRating`).
    struct Rating: Decodable, Equatable {
        /// Lichess scale.
        var rating: Int
        /// "lichess" or "chess.com".
        var platform: String
        var category: String?
        /// The site's own number before conversion.
        var siteRating: Int
    }

    /// From rated games (Lichess scale), or nil.
    var rating: Rating?
    /// Picked by a player with no rated games.
    var selfRating: Int?
    var dealAcceptedAt: String?
    /// Lifetime positions solved (sum of times_correct).
    var solved: Int
}

extension API {
    /// `setStorySelfRating`: the strength a player with no rated games picked (400–2800).
    @discardableResult
    static func setStorySelfRating(_ rating: Int) async throws -> Int {
        struct Out: Decodable { var selfRating: Int }
        return try await RPCClient.shared.call("bots.setSelfRating", ["rating": .int(rating)], as: Out.self).selfRating
    }

    /// `acceptApollyonDeal`: idempotent; returns when it was first accepted.
    @discardableResult
    static func acceptApollyonDeal() async throws -> String {
        struct Out: Decodable { var dealAcceptedAt: String }
        return try await RPCClient.shared.call("bots.acceptDeal", as: Out.self).dealAcceptedAt
    }
}
