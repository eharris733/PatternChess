import Foundation

/// `achievements.rarity`: share of trained players holding each achievement
/// (cached 1 h server-side; `pct` is empty below 20 players).
struct AchievementRarity: Codable, Hashable, Sendable {
    var players: Int
    var pct: [String: Double]

    init(players: Int = 0, pct: [String: Double] = [:]) {
        self.players = players
        self.pct = pct
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        players = (try? c.decodeIfPresent(Int.self, forKey: .players)) ?? 0
        pct = (try? c.decodeIfPresent([String: Double].self, forKey: .pct)) ?? [:]
    }

    enum CodingKeys: String, CodingKey { case players, pct }
}

/// `referral.summary` (InviteCard).
struct ReferralSummary: Codable, Hashable, Sendable {
    var rewardsEarned: Int
    var perksUntil: String?
    var positionsNeeded: Int

    init(rewardsEarned: Int = 0, perksUntil: String? = nil, positionsNeeded: Int = 20) {
        self.rewardsEarned = rewardsEarned
        self.perksUntil = perksUntil
        self.positionsNeeded = positionsNeeded
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        rewardsEarned = (try? c.decodeIfPresent(Int.self, forKey: .rewardsEarned)) ?? 0
        perksUntil = try? c.decodeIfPresent(String.self, forKey: .perksUntil)
        positionsNeeded = (try? c.decodeIfPresent(Int.self, forKey: .positionsNeeded)) ?? 20
    }

    enum CodingKeys: String, CodingKey { case rewardsEarned, perksUntil, positionsNeeded }
}

/// `events.locate`: Cloudflare's guess at the caller's country (events code,
/// or a plain ISO country) and US state. Nothing is stored server-side.
struct EventsLocation: Codable, Hashable, Sendable {
    var country: String?
    var region: String?
}

/// `profile.resendConfirm`.
struct ResendConfirmResult: Codable, Hashable, Sendable {
    var sent: Bool
    var reason: String?
}

/// The story half of `bots.progress`: who's beaten and Apollyon's deal, for
/// story rewards (`storyRewardsEarned`). Decoded on its own so it never
/// depends on the bot ladder's model.
struct StoryRewardProgress: Decodable, Hashable, Sendable {
    var beaten: [String]
    var dealAcceptedAt: String?
    var solved: Int

    init(beaten: [String] = [], dealAcceptedAt: String? = nil, solved: Int = 0) {
        self.beaten = beaten
        self.dealAcceptedAt = dealAcceptedAt
        self.solved = solved
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        beaten = (try? c.decodeIfPresent([String].self, forKey: .beaten)) ?? []
        let story = try? c.nestedContainer(keyedBy: StoryKeys.self, forKey: .story)
        dealAcceptedAt = (try? story?.decodeIfPresent(String.self, forKey: .dealAcceptedAt)) ?? nil
        solved = (try? story?.decodeIfPresent(Int.self, forKey: .solved)) ?? 0
    }

    enum CodingKeys: String, CodingKey { case beaten, story }
    enum StoryKeys: String, CodingKey { case dealAcceptedAt, solved }

    /// Challengers whose story rewards are earned.
    var earned: Set<String> { StoryRewardRules.rewardsEarned(beaten: Set(beaten), dealAcceptedAt: dealAcceptedAt, solved: solved) }
}

/// Profile-screen RPCs (achievements, flair, invite, email, events). New
/// wrappers live here so `Endpoints.swift` stays the shared core.
extension API {
    private static var client: RPCClient { RPCClient.shared }

    /// `recordAchievements`: newly earned ids, for "N% of players" (repeats are no-ops).
    static func recordAchievements(_ ids: [String]) async throws {
        guard !ids.isEmpty else { return }
        try await client.send("achievements.record", ["ids": .strings(ids)])
    }

    /// `getAchievementRarity`.
    static func achievementRarity() async throws -> AchievementRarity {
        try await client.call("achievements.rarity", as: AchievementRarity?.self) ?? AchievementRarity()
    }

    /// `countBookDepthGames` input: every non-skipped deviation row's exit columns.
    static func bookDepthRows() async throws -> [BookDepthRow] {
        try await client.call("openings.bookDepthRows", as: [BookDepthRow].self)
    }

    /// `getReferralSummary` (InviteCard).
    static func referralSummary() async throws -> ReferralSummary {
        try await client.call("referral.summary", as: ReferralSummary?.self) ?? ReferralSummary()
    }

    /// `recordShare`: +1 `shares_count` (the share achievements).
    static func incrementShares() async throws {
        let _: Int? = try await client.call("profile.incrementShares")
    }

    /// `recordOpeningReview`: opening training started from the openings screen (achievements).
    static func incrementOpeningReviews() async throws {
        let _: Int? = try await client.call("profile.incrementOpeningReviews")
    }

    /// `resendContactConfirm`: mails the confirm link again (429 at most once a minute, five a day).
    static func resendConfirm() async throws -> ResendConfirmResult {
        try await client.call("profile.resendConfirm", as: ResendConfirmResult.self)
    }

    /// `locateForEvents`: the events card's first guess.
    static func locateForEvents() async throws -> EventsLocation {
        try await client.call("events.locate", as: EventsLocation?.self) ?? EventsLocation()
    }

    /// `claimPathReward`: banks the streak freeze of a reached rung (the server
    /// re-checks the rung, once per rung, cap 2).
    static func claimPathReward(rung: Int) async throws -> PathRewardClaim {
        try await client.call("profile.claimPathReward", ["rung": .int(rung)], as: PathRewardClaim.self)
    }

    /// `bots.progress`, read for story rewards only.
    static func storyRewardProgress() async throws -> StoryRewardProgress {
        try await client.call("bots.progress", as: StoryRewardProgress.self)
    }
}

/// `profile.claimPathReward`.
struct PathRewardClaim: Decodable, Sendable {
    var granted: Bool
    var reason: String?
    var streakFreezes: Int?

    enum CodingKeys: String, CodingKey {
        case granted, reason
        case streakFreezes
    }
}
