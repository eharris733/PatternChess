import Foundation

/// The journey's wording (src/i18n/en.json: journey.*, armory.*, perk.*, prize.*, gold.*).
@MainActor
enum JourneyCopy {
    static func perk(_ kind: String, _ v: Int) -> String {
        switch kind {
        case "positions": "+\(v)% gold from positions"
        case "endgames": "+\(v)% gold from endgames"
        case "openings": "+\(v)% gold from openings"
        case "mastery": "+\(v)% gold from mastered positions"
        case "all": "+\(v)% gold from everything"
        case "rent": "+\(v)% estate rent"
        default: "Jumps cost \(v)% less"
        }
    }

    static func perkChip(_ kind: String, _ v: Int) -> String {
        switch kind {
        case "all": "+\(v)% everything"
        case "jumps": "Jumps −\(v)%"
        default: "+\(v)% \(kind)"
        }
    }

    static func perk(_ item: GearItem, level: Int = 1) -> String { perk(item.perk, item.perkValue(level)) }

    static func next(after map: String) -> JourneyMapDef? {
        let maps = JourneyEngine.shared.maps
        guard let i = maps.firstIndex(where: { $0.id == map }), i + 1 < maps.count else { return nil }
        return maps[i + 1]
    }

    static func title(_ p: JourneyPrize, map: String) -> String {
        switch p {
        case .item(let id): JourneyEngine.shared.item(id)?.name ?? id
        case .estate(let id): JourneyEngine.shared.estate(id)?.name ?? id
        case .gold(let n): "\(n) gold"
        case .freeze: "Streak freeze"
        case .hammer: "Blacksmith's hammer"
        case .book: "A chapter"
        case .gate: next(after: map).map { "Gate to the \($0.name)" } ?? "The last gate"
        }
    }

    static func sub(_ p: JourneyPrize) -> String {
        switch p {
        case .item(let id): JourneyEngine.shared.item(id).map { perk($0) } ?? ""
        case .estate(let id): "Pays \(JourneyEngine.shared.estate(id)?.rent ?? 0) gold a day you train"
        case .gold: "A purse of gold"
        case .freeze: "Keeps your streak through a missed day"
        case .hammer: "One free item upgrade"
        case .book: "An article from the library"
        case .gate: "Opens the next map"
        }
    }

    static func plural(_ n: Int, _ one: String, _ many: String) -> String { "\(n.formatted()) \(n == 1 ? one : many)" }

    static func toNext(_ r: KnightRankProgress) -> String {
        guard let next = r.next else { return "\(plural(r.positionsToRenown, "position", "positions")) to ★\(r.renown + 1)" }
        if r.positionsToNext > 0 { return "\(plural(r.positionsToNext, "position", "positions")) to \(next.name)" }
        if r.daysToNext > 0 { return "\(plural(r.daysToNext, "more day", "more days")) trained to \(next.name)" }
        return "\(next.name) is next"
    }

    /// "12 positions", or the payout's name.
    static func tallyLine(_ reason: String, count n: Int) -> String {
        switch reason {
        case "position": plural(n, "position", "positions")
        case "practice": plural(n, "practice solve", "practice solves")
        case "opening": plural(n, "opening review", "opening reviews")
        case "redemption": plural(n, "try-again solved", "try-agains solved")
        case "endgame": plural(n, "endgame held", "endgames held")
        case "mastery": plural(n, "position mastered", "positions mastered")
        case "endgame_mastery": plural(n, "endgame mastered", "endgames mastered")
        case "course": plural(n, "lesson finished", "lessons finished")
        case "bot_win": plural(n, "challenger beaten", "challengers beaten")
        case "bot_repeat": plural(n, "rematch won", "rematches won")
        case "daily_plan": "Today's plan finished"
        case "rent": "Estate rent"
        case "rank": "Rank purse"
        default: reason.replacingOccurrences(of: "_", with: " ").capitalized
        }
    }

    static let tour = [
        "This is your knight. It moves like the chess piece: two squares one way, then one to the side.",
        "From here it can reach the glowing squares. Each one holds a prize, and the dotted lines show the jump.",
        "Your first jump is free. Pick a glowing square, on the board or in the list.",
        "Every item has a perk, and rarer items have bigger ones. Wear it from the Armory tab any time.",
        "Training earns gold. Finish a session and come back: the glowing squares always show your next jumps.",
    ]
}
