import Foundation

/// Cosmetic rewards (src/lib/rewards.ts): the themes, piece sets, avatar items
/// and flairs that path rungs, a few achievements and The Lord of the Board
/// unlock. Everything not listed is free; an active supporter has every
/// path/achievement reward; story rewards are earned only in the story.
/// Unlocks are client-checked, like the web, because they are cosmetic.
enum RewardItem: Hashable, Sendable {
    case theme(String)
    case pieceSet(String)
    /// A `PCBoardSkin`.
    case board(String)
    case avatar(AvatarPart, String)
    case flair(String)
    case streakFreeze

    /// The key gold buys it under (`shopKey`); nil for what gold never buys.
    var shopKey: String? {
        switch self {
        case .theme(let id): "theme:\(id)"
        case .pieceSet(let id): "pieceSet:\(id)"
        default: nil
        }
    }
}

enum RewardUnlock: Hashable, Sendable {
    case rung(Int)
    case achievement(String)
    /// Beat this challenger in The Lord of the Board (`by` names them for hints).
    case story(String, by: String)

    var isStory: Bool {
        switch self {
        case .story: true
        default: false
        }
    }
}

struct Reward: Hashable, Sendable, Identifiable {
    var id: String
    var item: RewardItem
    var unlock: RewardUnlock
}

/// What a player has: `RewardState`.
struct RewardState: Hashable, Sendable {
    /// Lifetime positions trained (the /path metric).
    var trained: Int
    var achievements: Set<String>
    var isSupporter: Bool
    /// Story challengers whose rewards are earned; nil = not loaded.
    var story: Set<String>?
    /// `shopKey`s bought with gold.
    var bought: Set<String> = []
}

enum Rewards {
    private static func r(_ id: String, _ item: RewardItem, _ unlock: RewardUnlock) -> Reward {
        Reward(id: id, item: item, unlock: unlock)
    }

    /// `REWARDS`.
    static let all: [Reward] = [
        r("rung-10-walnut", .theme("walnut"), .rung(10)),
        r("rung-25-chessnut", .pieceSet("chessnut"), .rung(25)),
        r("rung-50-beanie", .avatar(.accessory, "beanie"), .rung(50)),
        r("rung-50-freeze", .streakFreeze, .rung(50)),
        r("rung-100-tournament", .theme("tournament"), .rung(100)),
        r("rung-200-fantasy", .pieceSet("fantasy"), .rung(200)),
        r("rung-200-freeze", .streakFreeze, .rung(200)),
        r("rung-350-shades", .avatar(.accessory, "shades"), .rung(350)),
        r("rung-350-sticker", .pieceSet("sticker"), .rung(350)),
        r("rung-500-midnight", .theme("midnight"), .rung(500)),
        r("rung-500-freeze", .streakFreeze, .rung(500)),
        r("rung-750-celtic", .pieceSet("celtic"), .rung(750)),
        r("rung-1000-crown", .avatar(.accessory, "crown"), .rung(1000)),
        r("rung-1000-spatial", .pieceSet("spatial"), .rung(1000)),
        r("ach-streak-7-eyepatch", .avatar(.accessory, "eyepatch"), .achievement("streak-7")),
        r("ach-streak-30-rose", .theme("rose"), .achievement("streak-30")),
        r("ach-opening-master-10-slate", .theme("slate"), .achievement("opening-master-10")),
        r("ach-master-50-rhosgfx", .pieceSet("rhosgfx"), .achievement("master-50")),
        r("ach-endgame-rescue-5-mohawk", .avatar(.hair, "mohawk"), .achievement("endgame-rescue-5")),
        r("ach-invite-1-pink", .avatar(.hairColor, "pink"), .achievement("invite-1")),
        // The Lord of the Board (Kaleth's rewards, in story order; every piece set comes with its board).
        r("story-radomir-rough-wooden", .pieceSet("rough-wooden"), .story("radomir", by: "Radomir")),
        r("story-radomir-board", .board("rough-wooden"), .story("radomir", by: "Radomir")),
        r("story-loche-adept", .flair("adept"), .story("loche", by: "Loche")),
        r("story-ida-class-clown", .flair("class-clown"), .story("ida-valaris", by: "Ida Valaris")),
        r("story-graegan-hunter", .flair("hunter"), .story("graegan", by: "the Graegan")),
        r("story-graegan-cloak", .avatar(.outfit, "hunter-cloak"), .story("graegan", by: "the Graegan")),
        r("story-aeryn-rebel", .flair("rebel"), .story("aeryn", by: "Aeryn")),
        r("story-aeryn-chivalric", .pieceSet("chivalric"), .story("aeryn", by: "Aeryn")),
        r("story-aeryn-board", .board("chivalric"), .story("aeryn", by: "Aeryn")),
        r("story-brun-liberator", .flair("liberator"), .story("lord-brun", by: "Lord Brun")),
        r("story-brun-dallenhorn", .pieceSet("dallenhorn"), .story("lord-brun", by: "Lord Brun")),
        r("story-brun-board", .board("dallenhorn"), .story("lord-brun", by: "Lord Brun")),
        r("story-malluk-ascendant", .flair("ascendant"), .story("malluk", by: "Malluk of Khy")),
        r("story-malluk-robe", .avatar(.outfit, "angelic-robe"), .story("malluk", by: "Malluk of Khy")),
        r("story-malluk-wings", .avatar(.back, "angel-wings"), .story("malluk", by: "Malluk of Khy")),
        r("story-imogen-ascendant-set", .pieceSet("ascendant"), .story("imogen", by: "Imogen")),
        r("story-imogen-board", .board("ascendant"), .story("imogen", by: "Imogen")),
        r("story-imatra-avenger", .flair("avenger"), .story("lady-imatra", by: "Lady Imatra")),
        r("story-imatra-oathkeeper", .avatar(.outfit, "oathkeeper-armor"), .story("lady-imatra", by: "Lady Imatra")),
        r("story-imatra-chaos", .pieceSet("chaos"), .story("lady-imatra", by: "Lady Imatra")),
        r("story-imatra-board", .board("chaos"), .story("lady-imatra", by: "Lady Imatra")),
        r("story-apollyon-lord", .flair("lord-of-the-board"), .story("apollyon", by: "Apollyon")),
        r("story-apollyon-crown", .avatar(.accessory, "dispossessed-crown"), .story("apollyon", by: "Apollyon")),
        r("story-apollyon-robe", .avatar(.outfit, "fallen-robe"), .story("apollyon", by: "Apollyon")),
        r("story-apollyon-wings", .avatar(.back, "fallen-wings"), .story("apollyon", by: "Apollyon")),
    ]

    /// `rewardsFor`: the rewards that grant this item (empty = free for everyone).
    static func rewardsFor(_ item: RewardItem) -> [Reward] { all.filter { $0.item == item } }

    /// `rewardUnlocked`.
    static func unlocked(_ reward: Reward, _ state: RewardState) -> Bool {
        switch reward.unlock {
        case .story(let bot, _):
            return state.story?.contains(bot) ?? false
        case .rung(let at):
            let earned = state.trained >= at
            return reward.item == .streakFreeze ? earned : earned || state.isSupporter
        case .achievement(let id):
            let earned = state.achievements.contains(id)
            return reward.item == .streakFreeze ? earned : earned || state.isSupporter
        }
    }

    /// `itemAvailable`: free, or unlocked by any reward that grants it.
    static func available(_ item: RewardItem, _ state: RewardState) -> Bool {
        if let key = item.shopKey, state.bought.contains(key) { return true }
        let gates = rewardsFor(item)
        return gates.isEmpty || gates.contains { unlocked($0, state) }
    }

    /// `isStoryItem`: earned only in the story (a lock never leads to checkout).
    static func isStoryItem(_ item: RewardItem) -> Bool {
        let gates = rewardsFor(item)
        return !gates.isEmpty && gates.allSatisfy { $0.unlock.isStory }
    }

    /// The first rung that unlocks the item (the number beside a lock).
    static func rung(_ item: RewardItem) -> Int? {
        for g in rewardsFor(item) { if case .rung(let at) = g.unlock { return at } }
        return nil
    }

    /// `unlockHint`: what unlocks a locked item.
    static func unlockHint(_ item: RewardItem) -> String? {
        guard let gate = rewardsFor(item).first else { return nil }
        switch gate.unlock {
        case .rung(let at):
            return "Unlocks at \(grouped(at)) positions trained"
        case .story(let bot, let by):
            return bot == "apollyon" ? "Beat Apollyon in The Lord of the Board, or take his deal" : "Beat \(by) in The Lord of the Board"
        case .achievement(let id):
            return Achievements.def(id).map { "Unlocks with the \($0.title) achievement" } ?? "Unlocks with an achievement"
        }
    }

    private static func grouped(_ n: Int) -> String {
        let f = NumberFormatter()
        f.numberStyle = .decimal
        f.locale = Locale(identifier: "en_US")
        return f.string(from: NSNumber(value: n)) ?? "\(n)"
    }
}

// MARK: - The Lord of the Board (src/bots/pathways.ts)

enum StoryRewardRules {
    /// `STORY_BOTS` ids, in story order (src/bots/lord-of-the-board.json).
    static let botIds = ["radomir", "loche", "ida-valaris", "graegan", "aeryn", "lord-brun", "malluk", "imogen", "lady-imatra", "apollyon"]
    /// `STORY.deal`: Apollyon's deal is done after this many positions solved.
    static let dealBotId = "apollyon"
    static let dealPositions = 3000

    /// `storyRewardsEarned`: every challenger beaten, plus Apollyon once the deal is done.
    static func rewardsEarned(beaten: Set<String>, dealAcceptedAt: String?, solved: Int) -> Set<String> {
        var out = Set(botIds.filter { beaten.contains($0) })
        if dealAcceptedAt != nil, solved >= dealPositions { out.insert(dealBotId) }
        return out
    }
}

// MARK: - Flair (src/lib/flair.ts)

enum FlairTrack: String, CaseIterable, Sendable {
    case supporter, consistency, time, skill, story

    /// `FLAIR_TRACK_LABEL`.
    var label: String {
        switch self {
        case .consistency: "Consistency"
        case .time: "Time put in"
        case .skill: "Skill"
        case .supporter: "Baron"
        case .story: "The Lord of the Board"
        }
    }
}

enum FlairIcon: Sendable { case flame, calendar, clock, opening, endgame, trophy, heart, portal }
enum FlairTone: Sendable { case gold, accent, correct, inaccuracy, mistake }

struct FlairDef: Hashable, Sendable, Identifiable {
    var id: String
    var title: String
    var track: FlairTrack
    var icon: FlairIcon
    var tone: FlairTone
    /// Achievement id, `supporter:early|active`, or `story:<botId>`.
    var unlockedBy: String
}

struct EvaluatedFlair: Hashable, Sendable, Identifiable {
    var def: FlairDef
    var unlocked: Bool
    /// The unlocking achievement with its progress (nil for supporter/story flairs).
    var requirement: EvaluatedAchievement?
    var id: String { def.id }
}

enum Flair {
    static let storyPrefix = "story:"
    static let supporterEarly = "supporter:early"
    static let supporterActive = "supporter:active"

    /// `FLAIR_TRACK_ORDER`.
    static let trackOrder: [FlairTrack] = [.supporter, .consistency, .time, .skill, .story]

    /// `FLAIRS`.
    static let all: [FlairDef] = [
        FlairDef(id: "regular", title: "Regular", track: .consistency, icon: .flame, tone: .mistake, unlockedBy: "streak-7"),
        FlairDef(id: "unstoppable", title: "Iron Will", track: .consistency, icon: .flame, tone: .gold, unlockedBy: "streak-30"),
        FlairDef(id: "clockwork", title: "Metronome", track: .consistency, icon: .calendar, tone: .accent, unlockedBy: "active-days-100"),
        FlairDef(id: "committed", title: "Steady Hand", track: .time, icon: .clock, tone: .inaccuracy, unlockedBy: "time-10h"),
        FlairDef(id: "grinder", title: "Marathoner", track: .time, icon: .clock, tone: .gold, unlockedBy: "time-50h"),
        FlairDef(id: "theorist", title: "Theorist", track: .skill, icon: .opening, tone: .correct, unlockedBy: "opening-master-10"),
        FlairDef(id: "endgame-medic", title: "Escape Artist", track: .skill, icon: .endgame, tone: .inaccuracy, unlockedBy: "endgame-rescue-5"),
        FlairDef(id: "pattern-master", title: "Pattern Seer", track: .skill, icon: .trophy, tone: .gold, unlockedBy: "master-50"),
        FlairDef(id: "early-supporter", title: "Founding Baron", track: .supporter, icon: .heart, tone: .gold, unlockedBy: supporterEarly),
        FlairDef(id: "patron", title: "Baron", track: .supporter, icon: .heart, tone: .accent, unlockedBy: supporterActive),
        FlairDef(id: "adept", title: "Adept", track: .story, icon: .portal, tone: .correct, unlockedBy: "story:loche"),
        FlairDef(id: "class-clown", title: "Class Clown", track: .story, icon: .portal, tone: .inaccuracy, unlockedBy: "story:ida-valaris"),
        FlairDef(id: "hunter", title: "Hunter", track: .story, icon: .portal, tone: .mistake, unlockedBy: "story:graegan"),
        FlairDef(id: "rebel", title: "Rebel", track: .story, icon: .portal, tone: .accent, unlockedBy: "story:aeryn"),
        FlairDef(id: "liberator", title: "Liberator", track: .story, icon: .portal, tone: .correct, unlockedBy: "story:lord-brun"),
        FlairDef(id: "ascendant", title: "Ascendant", track: .story, icon: .portal, tone: .gold, unlockedBy: "story:malluk"),
        FlairDef(id: "avenger", title: "Avenger", track: .story, icon: .portal, tone: .mistake, unlockedBy: "story:lady-imatra"),
        FlairDef(id: "lord-of-the-board", title: "Lord of the Board", track: .story, icon: .portal, tone: .gold, unlockedBy: "story:apollyon"),
    ]

    /// `flairById`: unknown ids are nil (and never render).
    static func byId(_ id: String?) -> FlairDef? {
        guard let id, !id.isEmpty else { return nil }
        return all.first { $0.id == id }
    }

    /// `evaluateFlairs`: active supporters unlock everything but the story
    /// titles, which only the story earns.
    static func evaluate(_ achievements: [EvaluatedAchievement], supporterActive active: Bool, supporterEarly early: Bool,
                         storyEarned: Set<String>) -> [EvaluatedFlair] {
        let byId = Dictionary(achievements.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        return all.map { f in
            if f.unlockedBy.hasPrefix(storyPrefix) {
                return EvaluatedFlair(def: f, unlocked: storyEarned.contains(String(f.unlockedBy.dropFirst(storyPrefix.count))), requirement: nil)
            }
            if f.unlockedBy == supporterEarly { return EvaluatedFlair(def: f, unlocked: early || active, requirement: nil) }
            if f.unlockedBy == supporterActive { return EvaluatedFlair(def: f, unlocked: active, requirement: nil) }
            let req = byId[f.unlockedBy]
            return EvaluatedFlair(def: f, unlocked: active || (req?.earned ?? false), requirement: req)
        }
    }
}

// MARK: - The reward reveal (src/components/rewards/RewardRevealHost.tsx)

/// What this device has already revealed (`pc:rewards-seen:<uid>`).
struct RewardSeenRecord: Codable, Equatable, Sendable {
    var ids: [String]
    /// Achievement rewards have been seeded too.
    var ach: Bool
    /// Story rewards have been seeded too.
    var story: Bool
}

/// Which newly earned rewards to show once. The first evaluation only seeds
/// the seen-set, so history never pops up; achievement and story rewards are
/// judged only once their progress is known, and seeded silently the first
/// time it is. Rewards a supporter has only because of the perk are never
/// "revealed". Streak freezes are banked through the server (`freezeRungs`).
enum RewardReveal {
    /// `FREEZE_RUNGS`: the rungs that bank a streak freeze.
    static let freezeRungs: [Int] = Rewards.all.compactMap { r in
        if r.item == .streakFreeze, case .rung(let at) = r.unlock { return at }
        return nil
    }

    static func seenKey(_ uid: String) -> String { "pc:rewards-seen:\(uid)" }

    /// The new seen-set and the rewards to reveal now (cosmetics only).
    static func evaluate(
        _ state: RewardState, achievementsKnown: Bool, storyKnown: Bool, seen: RewardSeenRecord?
    ) -> (record: RewardSeenRecord, fresh: [Reward]) {
        var byProgress = state
        byProgress.isSupporter = false
        let earned = Rewards.all.filter { r in
            guard r.item != .streakFreeze else { return false }
            switch r.unlock {
            case .rung: break
            case .story: if !storyKnown { return false }
            case .achievement: if !achievementsKnown { return false }
            }
            return Rewards.unlocked(r, byProgress)
        }.map(\.id)

        guard let rec = seen else {
            return (RewardSeenRecord(ids: earned, ach: achievementsKnown, story: storyKnown), [])
        }
        var seenIds = rec.ids
        func add(_ ids: [String]) { for id in ids where !seenIds.contains(id) { seenIds.append(id) } }
        if achievementsKnown && !rec.ach {
            // The first time achievements are judged here: their rewards are history.
            add(earned.filter { id in Rewards.all.contains { r in
                if r.id == id, case .achievement = r.unlock { return true }
                return false
            } })
        }
        if storyKnown && !rec.story {
            add(earned.filter { id in Rewards.all.contains { $0.id == id && $0.unlock.isStory } })
        }
        let fresh = earned.filter { !seenIds.contains($0) }
        add(fresh)
        let record = RewardSeenRecord(ids: seenIds, ach: rec.ach || achievementsKnown, story: rec.story || storyKnown)
        return (record, Rewards.all.filter { fresh.contains($0.id) })
    }

    /// `rewardTitle`: "Walnut theme", "Beanie for your avatar", "The Hunter title".
    static func title(_ item: RewardItem) -> String {
        switch item {
        case .theme(let id): return "\(PCTheme(rawValue: id)?.label ?? id) theme"
        case .pieceSet(let id): return "\(PCPieceSet(rawValue: id)?.label ?? id) pieces"
        case .board(let id): return "\(PCBoardSkin(rawValue: id)?.label ?? id) board"
        case .avatar(let part, let id):
            let label = Avatar.options(part).first { $0.id == id }?.label ?? id
            switch part {
            case .hairColor: return "\(label) hair for your avatar"
            case .hair: return "\(label) hairstyle for your avatar"
            case .outfit: return "\(label) skin for your avatar"
            default: return "\(label) for your avatar"
            }
        case .flair(let id): return "The \(Flair.byId(id)?.title ?? id) title"
        case .streakFreeze: return "A streak freeze"
        }
    }

    /// `unlockedFor`: "100 positions trained", the achievement's title, or the story beat.
    static func unlockedFor(_ reward: Reward) -> String {
        switch reward.unlock {
        case .rung(let at): return "\(at.formatted(.number.locale(Locale(identifier: "en_US")))) positions trained"
        case .story(_, let by): return "Beating \(by) in The Lord of the Board"
        case .achievement(let id): return Achievements.def(id)?.title ?? "Achievement"
        }
    }
}
