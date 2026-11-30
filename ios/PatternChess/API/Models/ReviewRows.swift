import Foundation

/// `reviews.*` (functions/_shared/rpc/reviews.ts).
struct ReviewAnswerRow: Codable, Equatable {
    var ply: Int
    var answer: ReviewClass
    var verdict: ReviewClass
    var better: Better?

    struct Better: Codable, Equatable {
        var uci: String
        var ok: Bool
    }
}

struct SavedReview: Decodable, Equatable {
    var gameId: String
    var answers: [ReviewAnswerRow]
    var score: Int
    var maxScore: Int

    enum CodingKeys: String, CodingKey {
        case gameId = "game_id"
        case answers, score
        case maxScore = "max_score"
    }
}

struct ReviewCandidate: Decodable, Equatable {
    var gameId: String
    var opponent: String

    enum CodingKeys: String, CodingKey {
        case gameId = "game_id"
        case opponent
    }
}

extension API {
    static func saveReview(gameId: String, answers: [ReviewAnswerRow], score: Int, maxScore: Int) async throws {
        try await RPCClient.shared.send("reviews.save", [
            "gameId": .string(gameId),
            "answers": .of(answers),
            "score": .int(score),
            "maxScore": .int(maxScore),
        ])
    }

    static func review(gameId: String) async throws -> SavedReview? {
        try await RPCClient.shared.call("reviews.get", ["gameId": .string(gameId)], as: SavedReview?.self)
    }

    /// The plan's bonus step: the newest unreviewed game from the last 48 hours.
    static func reviewCandidate() async throws -> ReviewCandidate? {
        try await RPCClient.shared.call("reviews.candidate", as: ReviewCandidate?.self)
    }
}
