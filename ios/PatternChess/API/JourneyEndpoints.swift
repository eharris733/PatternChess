import Foundation

/// A payout's parts (`GoldBreakdown`, src/lib/gold.ts).
struct GoldBreakdown: Codable, Equatable {
    var base: Int
    var gear: Int
    var streak: Int
    var combo: Int
    var baron: Int
    var total: Int
}

/// What a drill write paid (`DrillGold`, functions/_shared/gold.ts).
struct DrillGold: Decodable, Equatable {
    var earned: Int
    var reason: String?
    var breakdown: GoldBreakdown?
    var combo: Int?
}

/// A drill write's answer. A server without gold answers something else (or
/// null): that reads as no gold, never as a failed save.
struct DrillWriteReply: Decodable {
    var gold: DrillGold?
    private enum Keys: String, CodingKey { case gold }
    init(from decoder: Decoder) throws {
        gold = try? decoder.container(keyedBy: Keys.self).decode(DrillGold.self, forKey: .gold)
    }
}

/// `gold.state`.
struct GoldState: Decodable {
    struct Paid: Decodable { var reason: String; var amount: Int; var rank: Int?; var renown: Int? }
    var balance: Int
    var paid: [Paid]
}

/// `gold.multiplier`.
struct GoldMultiplier: Decodable, Equatable {
    struct StreakPart: Decodable, Equatable { var bonus: Double }
    var baron: Bool
    /// What the gear adds to a solved position.
    var gear: Double?
    var streak: StreakPart
    /// The streak's part, in percent.
    var streakPct: Int { Int((streak.bonus * 100).rounded()) }
    /// What a solved position pays, before the combo.
    var positionRate: Double {
        (1 + (gear ?? 0) + streak.bonus) * (baron ? 2 : 1)
    }

    private enum Keys: String, CodingKey { case baron, gear, streak }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        baron = (try? c.decode(Bool.self, forKey: .baron)) ?? false
        gear = try? c.decode(Double.self, forKey: .gear)
        streak = (try? c.decode(StreakPart.self, forKey: .streak)) ?? StreakPart(bonus: 0)
    }
}

/// One achievement's gold.
struct AchievementPurse: Decodable, Equatable, Identifiable {
    var id: String
    var amount: Int
    var at: String?
}

/// `achievements.ready`.
struct AchievementPurses: Decodable, Equatable {
    var ready: [AchievementPurse]
    var collected: [AchievementPurse]
}

/// `achievements.collect`.
struct AchievementPayout: Decodable {
    var paid: [AchievementPurse]
    var total: Int
    var balance: Int
    var ready: [AchievementPurse]
}

struct OwnedGear: Codable, Hashable, Identifiable {
    var id: String
    var level: Int
    var equipped: Bool
}

/// `journey.state`, and every journey / armory write's answer.
struct JourneyState: Decodable, Equatable {
    struct MapState: Decodable, Equatable, Identifiable {
        var id: String
        var open: Bool
        var at: String
        var claimed: [String]
    }
    var gold: Int
    var baron: Bool
    var currentMap: String
    var maps: [MapState]
    var items: [OwnedGear]
    var hammers: Int
    var introAt: String?
    var hiddenSlots: [String]
    var firstJump: Bool
    var rentPerDay: Int
    var rentThrough: String?
    var perks: [String: Int]
}

struct JourneyJump: Decodable {
    var travel: Bool
    var prize: JourneyPrize?
    var cost: Int
    var nextMap: String?
    var state: JourneyState

    private enum Keys: String, CodingKey { case travel, prize, cost, nextMap }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        travel = try c.decode(Bool.self, forKey: .travel)
        prize = try c.decodeIfPresent(JourneyPrize.self, forKey: .prize)
        cost = try c.decode(Int.self, forKey: .cost)
        nextMap = try c.decodeIfPresent(String.self, forKey: .nextMap)
        state = try JourneyState(from: decoder)
    }
}

extension API {
    private struct GoldAmount: Decodable { var gold: Int; var breakdown: GoldBreakdown? }
    private struct Shown: Decodable { var shown: [String] }

    static func goldState() async throws -> GoldState { try await RPCClient.shared.call("gold.state", as: GoldState.self) }
    static func goldMultiplier() async throws -> GoldMultiplier { try await RPCClient.shared.call("gold.multiplier", as: GoldMultiplier.self) }
    /// The finished plan's bonus, once a day (0 when it isn't due).
    static func claimDailyGold(localDate: String) async throws -> (gold: Int, breakdown: GoldBreakdown?) {
        let r = try await RPCClient.shared.call("gold.claimDaily", ["localDate": .string(localDate)], as: GoldAmount.self)
        return (r.gold, r.breakdown)
    }

    /// Achievements earned and not collected, and the ones collected.
    static func achievementPurses() async throws -> AchievementPurses { try await RPCClient.shared.call("achievements.ready", as: AchievementPurses.self) }
    /// Pays the ids asked for, once each.
    static func collectAchievements(_ ids: [String]) async throws -> AchievementPayout {
        try await RPCClient.shared.call("achievements.collect", ["ids": .array(ids.map { .string($0) })], as: AchievementPayout.self)
    }

    private struct Assist: Decodable { var charged: Int; var balance: Int }
    /// A paid hint or take-back in a campaign duel. Throws `short` when it isn't covered.
    static func buyDuelAssist(botId: String, kind: String, gameKey: String, ply: Int) async throws -> (charged: Int, balance: Int) {
        let r = try await RPCClient.shared.call("bots.buyAssist", [
            "botId": .string(botId), "kind": .string(kind), "gameKey": .string(gameKey), "ply": .int(ply),
        ], as: Assist.self)
        return (r.charged, r.balance)
    }

    private struct Owned: Decodable { var owned: [String] }
    private struct Bought: Decodable { var balance: Int }
    /// The themes and piece sets bought with gold (`<kind>:<id>` keys).
    static func ownedCosmetics() async throws -> Set<String> { Set(try await RPCClient.shared.call("cosmetics.owned", as: Owned.self).owned) }
    /// Buys one; returns the balance left. Throws `short` when it isn't covered.
    static func buyCosmetic(kind: String, id: String) async throws -> Int {
        try await RPCClient.shared.call("cosmetics.buy", ["kind": .string(kind), "id": .string(id)], as: Bought.self).balance
    }

    static func journeyState() async throws -> JourneyState { try await RPCClient.shared.call("journey.state", as: JourneyState.self) }
    static func journeyJump(map: String, square: String) async throws -> JourneyJump {
        try await RPCClient.shared.call("journey.jump", ["map": .string(map), "square": .string(square)], as: JourneyJump.self)
    }
    static func collectRent(localDate: String) async throws -> Int {
        try await RPCClient.shared.call("journey.collectRent", ["localDate": .string(localDate)], as: GoldAmount.self).gold
    }
    static func journeyIntroDone() async throws { try await RPCClient.shared.send("journey.introDone") }

    static func equip(_ itemId: String) async throws -> JourneyState {
        try await RPCClient.shared.call("armory.equip", ["itemId": .string(itemId)], as: JourneyState.self)
    }
    static func unequip(slot: String) async throws -> JourneyState {
        try await RPCClient.shared.call("armory.unequip", ["slot": .string(slot)], as: JourneyState.self)
    }
    static func upgrade(_ itemId: String, hammer: Bool) async throws -> JourneyState {
        try await RPCClient.shared.call("armory.upgrade", ["itemId": .string(itemId), "hammer": .bool(hammer)], as: JourneyState.self)
    }
    static func setSlotHidden(_ slot: String, _ hidden: Bool) async throws -> JourneyState {
        try await RPCClient.shared.call("armory.setHidden", ["slot": .string(slot), "hidden": .bool(hidden)], as: JourneyState.self)
    }
}
