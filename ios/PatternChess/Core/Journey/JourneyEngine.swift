import Foundation
import JavaScriptCore

/// One row of pixels of the web's pixel art (`PixelRun`).
struct PixelRun: Decodable, Hashable {
    var x: Int
    var y: Int
    var w: Int
    var color: String
}

/// A square picture made of runs.
struct PixelPicture: Decodable, Hashable {
    var runs: [PixelRun]
    var size: Int
}

enum JourneyPrize: Hashable, Decodable {
    case item(String), estate(String), gold(Int), freeze, hammer, book, gate

    private enum Keys: String, CodingKey { case type, id, amount }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        switch try c.decode(String.self, forKey: .type) {
        case "item": self = .item(try c.decode(String.self, forKey: .id))
        case "estate": self = .estate(try c.decode(String.self, forKey: .id))
        case "gold": self = .gold(try c.decode(Int.self, forKey: .amount))
        case "freeze": self = .freeze
        case "hammer": self = .hammer
        case "gate": self = .gate
        default: self = .book
        }
    }

    var type: String {
        switch self {
        case .item: "item"
        case .estate: "estate"
        case .gold: "gold"
        case .freeze: "freeze"
        case .hammer: "hammer"
        case .book: "book"
        case .gate: "gate"
        }
    }
}

struct JourneySquare: Decodable, Hashable {
    var sq: String
    var prize: JourneyPrize
    var cost: Int
    var crown: Bool
}

struct JourneyMapDef: Decodable, Identifiable, Hashable {
    struct Look: Decodable, Hashable { var light: String; var dark: String; var ground: String }
    var id: String
    var name: String
    var size: Int
    var start: String
    var gate: String?
    var squares: [String: JourneySquare]
    var look: Look
}

struct GearItem: Decodable, Identifiable, Hashable {
    var id: String
    var name: String
    var slot: String
    var rarity: String
    var color: String
    var perk: String
    /// By level, from level 1.
    var perkValues: [Int]
    /// The gold to go up from each level (nil at the top).
    var upgradeCosts: [Int?]
    /// The next level that changes the look, from each level (nil: none).
    var nextLooks: [Int?]

    func perkValue(_ level: Int) -> Int { perkValues[min(max(level, 1), perkValues.count) - 1] }
    func nextLook(_ level: Int) -> Int? { nextLooks[min(max(level, 1), nextLooks.count) - 1] }
    func upgradeCost(_ level: Int) -> Int? { upgradeCosts[min(max(level, 1), upgradeCosts.count) - 1] }
}

struct KnightRank: Decodable, Hashable {
    var n: Int
    var name: String
    var positions: Int
    var activeDays: Int
}

struct KnightRankProgress: Decodable, Hashable {
    var current: KnightRank
    var number: Int
    var next: KnightRank?
    var positionsToNext: Int
    var daysToNext: Int
    var fraction: Double
    var renown: Int
    var positionsToRenown: Int

    /// The high-water mark for the rank-up banner: rank number plus Renown stars.
    var level: Int { number + renown }
}

enum JumpKind: String, Decodable { case go, short, locked, closed, travel }

struct JumpOption: Decodable, Hashable, Identifiable {
    var sq: String
    var kind: JumpKind
    var cost: Int
    var square: JourneySquare
    var id: String { sq }
}

/// The knight's journey rules and pixel art: the web's own code
/// (ios/journey/entry.ts, bundled to Resources/journey.js by
/// ios/scripts/build-journey.sh) run in JavaScriptCore, so the app and the
/// site can't drift. Pictures are cached: each is drawn from JS once.
@MainActor
final class JourneyEngine {
    static let shared = JourneyEngine()

    struct Estate: Decodable, Hashable { var id: String; var name: String; var rent: Int }
    private struct Tables: Decodable {
        var maps: [JourneyMapDef] = []
        var items: [GearItem] = []
        var estates: [Estate] = []
        var ranks: [KnightRank] = []
        var renownPurse = 0
        var rankPurses: [Int] = []
        var rentHoldDays = 7
        var positionGold = 5
        var shop: [ShopItem] = []
        var faces: [String: [AvatarOption]] = [:]
        var assistPrices: [String: Int] = [:]
    }
    struct ShopItem: Decodable { var kind: String; var id: String; var price: Int }
    struct Options: Decodable { var options: [JumpOption]; var cheapest: JumpOption? }

    private let root: JSValue?
    private let tables: Tables
    private let itemsById: [String: GearItem]
    private let estatesById: [String: Estate]
    private var pictures: [String: PixelPicture] = [:]

    private init() {
        let context = JSContext()
        context?.exceptionHandler = { _, e in
            #if DEBUG
            NSLog("[journey.js] %@", e?.toString() ?? "error")
            #endif
        }
        if let url = Bundle.main.url(forResource: "journey", withExtension: "js"), let js = try? String(contentsOf: url, encoding: .utf8) {
            context?.evaluateScript(js)
        }
        root = context?.objectForKeyedSubscript("PCJourney") ?? context?.evaluateScript("PCJourney")
        tables = Self.decode(root, "data", []) ?? Tables()
        itemsById = Dictionary(uniqueKeysWithValues: tables.items.map { ($0.id, $0) })
        estatesById = Dictionary(uniqueKeysWithValues: tables.estates.map { ($0.id, $0) })
    }

    private static func decode<T: Decodable>(_ root: JSValue?, _ fn: String, _ args: [Any]) -> T? {
        guard let s = root?.invokeMethod(fn, withArguments: args), s.isString, let data = s.toString().data(using: .utf8) else { return nil }
        do {
            return try JSONDecoder().decode(T.self, from: data)
        } catch {
            #if DEBUG
            NSLog("[journey.js] %@ decode: %@", fn, "\(error)")
            #endif
            return nil
        }
    }

    private func ask<T: Decodable>(_ fn: String, _ args: Any...) -> T? { Self.decode(root, fn, args) }

    private static func text(_ v: some Encodable) -> String {
        (try? JSONEncoder().encode(v)).flatMap { String(data: $0, encoding: .utf8) } ?? "null"
    }

    // MARK: Tables

    var maps: [JourneyMapDef] { tables.maps }
    var items: [GearItem] { tables.items }
    var ranks: [KnightRank] { tables.ranks }
    var renownPurse: Int { tables.renownPurse }
    var rentHoldDays: Int { tables.rentHoldDays }
    var positionGold: Int { tables.positionGold }
    /// What a theme or piece set costs in gold (src/lib/cosmeticShop.ts); nil when it isn't sold.
    func price(_ item: RewardItem) -> Int? {
        guard let key = item.shopKey else { return nil }
        return tables.shop.first { "\($0.kind):\($0.id)" == key }?.price
    }
    /// The web's face options, the newer ones included (`AVATAR_OPTIONS`).
    func faceOptions(_ part: AvatarPart) -> [AvatarOption] { tables.faces[part.rawValue] ?? [] }
    /// What a hint or take-back costs in a campaign duel.
    func assistPrice(_ a: GoldStore.Assist) -> Int { tables.assistPrices[a.rawValue] ?? 0 }
    func map(_ id: String) -> JourneyMapDef? { maps.first { $0.id == id } }
    func item(_ id: String?) -> GearItem? { id.flatMap { itemsById[$0] } }
    func estate(_ id: String) -> Estate? { estatesById[id] }
    func rankPurse(_ n: Int) -> Int { tables.rankPurses.indices.contains(n - 1) ? tables.rankPurses[n - 1] : 0 }
    func rankName(_ n: Int) -> String? { ranks.first { $0.n == n }?.name }

    // MARK: Rules

    private struct MapView: Encodable { var at: String; var claimed: [String]; var open: Bool }
    private struct Purse: Encodable { var gold: Int; var baron: Bool; var discountPct: Int; var firstJump: Bool }

    func options(_ s: JourneyState, map id: String) -> Options {
        guard let m = s.maps.first(where: { $0.id == id }) else { return Options(options: [], cheapest: nil) }
        return ask("options", id, Self.text(MapView(at: m.at, claimed: m.claimed, open: m.open)),
                   Self.text(Purse(gold: s.gold, baron: s.baron, discountPct: s.perks["jumps"] ?? 0, firstJump: s.firstJump)))
            ?? Options(options: [], cheapest: nil)
    }

    func rank(_ t: TrainingTotals) -> KnightRankProgress? { ask("rank", t.positions, t.activeDays) }
    func rentDays(_ last: String?, today: String) -> Int { ask("days", (last as Any?) ?? NSNull(), today) ?? 0 }
    /// A player's usual day, to price a perk in gold (`TypicalDay`).
    struct TypicalDay: Encodable { var positions: Int; var openings: Int; var endgames: Int; var rent: Int }
    /// What a new item's perk is worth a day; nil for perks that don't pay daily.
    func perDay(_ item: GearItem, _ day: TypicalDay) -> Int? { ask("perDay", item.perk, item.perkValue(1), Self.text(day)) }

    /// The cheapest jump from where the knight stands.
    func cheapest(_ s: JourneyState) -> JumpOption? { options(s, map: s.currentMap).cheapest }

    func multiplier(_ m: Double) -> String { ask("multiplier", m) ?? "×1" }
    func short(_ n: Int) -> String { ask("short", n) ?? "\(n)" }
    func shownItems(_ s: JourneyState) -> [String] { ask("shown", Self.text(s.items), Self.text(s.hiddenSlots)) ?? [] }

    // MARK: Pictures

    private func picture(_ key: String, _ make: () -> PixelPicture?) -> PixelPicture {
        if let p = pictures[key] { return p }
        let p = make() ?? PixelPicture(runs: [], size: 1)
        if pictures.count > 600 { pictures.removeAll() }
        pictures[key] = p
        return p
    }

    func picture(item id: String, level: Int = 1) -> PixelPicture { picture("item:\(id):\(level)") { ask("item", id, level) } }
    func picture(badge n: Int) -> PixelPicture { picture("badge:\(n)") { ask("badge", n) } }
    func picture(prize: JourneyPrize) -> PixelPicture {
        switch prize {
        case .item(let id): picture(item: id)
        case .estate(let id): picture("estate:\(id)") { ask("prize", "estate", id) }
        default: picture("prize:\(prize.type)") { ask("prize", prize.type, "") }
        }
    }
    func bust(_ loadout: [String], _ parts: AvatarParts, baron: Bool) -> PixelPicture {
        let face = Self.text(parts.ordered), worn = Self.text(loadout)
        return picture("bust:\(baron)\(worn)\(face)") { ask("bust", worn, Self.text(parts), baron) }
    }
    /// `levels`: the player's own gear levels by item, so upgrades show.
    func knight(_ loadout: [String], _ parts: AvatarParts, banner: Bool, levels: [String: Int] = [:]) -> PixelPicture {
        let face = Self.text(parts.ordered), worn = Self.text(loadout)
        let ups = loadout.map { "\(levels[$0] ?? 1)" }.joined(separator: ",")
        return picture("knight:\(banner)\(worn)\(ups)\(face)") { ask("knight", worn, Self.text(parts), banner, Self.text(levels)) }
    }
}

private extension AvatarParts {
    /// The parts in a fixed order, as a cache key (a dictionary's JSON order isn't stable).
    var ordered: [String] { AvatarPart.allCases.map { self[$0] } }
}
