import Foundation

/// Play's two pathways (src/bots/pathways.ts): the Checkham City ladder
/// (`BotRoster`) and The Lord of the Board, Kaleth's story
/// (src/bots/lord-of-the-board.json, bundled as-is). Rules are ported from
/// pathways.ts — change both sides together. The server enforces the same
/// unlocks in `bots.recordGame`.
enum PathwayId: String, CaseIterable {
    case checkhamCity = "checkham-city"
    case lordOfTheBoard = "lord-of-the-board"
}

/// Why a story challenger is closed (`StoryLock`), or nil when open.
enum StoryLock: Equatable { case previous, supporter }

/// One challenger. Its text is Kaleth's, verbatim (`*word*` is emphasis).
struct StoryBot: Decodable, Identifiable, Equatable {
    let id: String
    let name: String
    let epithet: String
    /// Rating relative to the player's (Lichess scale).
    let offset: Int
    let color: String
    let scene: String
    /// No words: chittering in the bubble.
    let silent: Bool?
    let style: BotStyle
    /// Opening lines in SAN from move 1 (`StoryStrength.bookMove`).
    let openings: [String]
    let intro: String
    /// The reward line exactly as the story words it.
    let rewardText: String
    /// The panel after the first win.
    let defeat: String
    let quotes: [String: [String]]

    var isSilent: Bool { silent ?? false }

    /// `storyQuote`: a line for the moment.
    func quote(_ kind: QuoteKind) -> String { quotes[kind.rawValue]?.randomElement() ?? "" }
}

struct StoryChapter: Decodable, Identifiable, Equatable {
    let id: String
    let number: Int
    let title: String
    let place: String
    let requiresSupporter: Bool?
    let botIds: [String]

    var needsSupporter: Bool { requiresSupporter ?? false }
}

struct Story: Decodable {
    struct Prologue: Decodable { let scene: String; let title: String; let text: String }
    struct Interlude: Decodable { let afterChapter: String; let title: String; let status: String }
    struct Epilogue: Decodable { let home: String; let deal: String; let dealDone: String }
    struct Deal: Decodable { let botId: String; let positions: Int; let offeredAfter: String }

    let id: String
    let title: String
    let byline: String
    let hero: BotHero
    let prologue: Prologue
    let chapters: [StoryChapter]
    let interlude: Interlude
    let epilogue: Epilogue
    let deal: Deal
    let bots: [StoryBot]

    static let shared: Story = {
        guard let url = Bundle.main.url(forResource: "lord-of-the-board", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let story = try? JSONDecoder().decode(Story.self, from: data)
        else { fatalError("lord-of-the-board.json missing from the bundle") }
        return story
    }()

    /// `GUEST_STORY_BOTS`: signed out, a guest may duel the first challenger (nothing is saved).
    static let guestBots = 1

    func bot(_ id: String) -> StoryBot? { bots.first { $0.id == id } }
    func index(_ id: String) -> Int? { bots.firstIndex { $0.id == id } }
    func chapter(of id: String) -> StoryChapter? { chapters.first { $0.botIds.contains(id) } }

    /// `storyLock`: strictly in order for everyone (supporters never skip);
    /// a `requiresSupporter` chapter also needs Supporter perks.
    func lock(_ id: String, beaten: Set<String>, supporter: Bool) -> StoryLock? {
        guard let i = index(id) else { return .previous }
        if i > 0 && !beaten.contains(bots[i - 1].id) { return .previous }
        if chapter(of: id)?.needsSupporter == true && !supporter { return .supporter }
        return nil
    }

    func isUnlocked(_ id: String, beaten: Set<String>, supporter: Bool) -> Bool {
        lock(id, beaten: beaten, supporter: supporter) == nil
    }

    /// `nextStoryBot`: the first challenger not yet beaten (nil once Apollyon is down).
    func next(beaten: Set<String>) -> StoryBot? { bots.first { !beaten.contains($0.id) } }

    /// Challengers of this story the player has beaten (bot_progress also holds the ladder's).
    func beatenCount(_ beaten: Set<String>) -> Int { bots.filter { beaten.contains($0.id) }.count }

    // MARK: Apollyon's deal

    /// `dealOffered`: Supporter, Lady Imatra beaten, Apollyon not yet beaten.
    func dealOffered(beaten: Set<String>, supporter: Bool) -> Bool {
        supporter && beaten.contains(deal.offeredAfter) && !beaten.contains(deal.botId)
    }

    /// `dealComplete`: accepted, and enough lifetime positions solved.
    func dealComplete(acceptedAt: String?, solved: Int) -> Bool {
        acceptedAt != nil && solved >= deal.positions
    }

    /// `storyRewardsEarned`: every challenger beaten, plus Apollyon once the
    /// deal is done. Supporter perks never earn these.
    func rewardsEarned(beaten: Set<String>, dealAcceptedAt: String?, solved: Int) -> Set<String> {
        var out = Set(bots.map(\.id).filter { beaten.contains($0) })
        if dealComplete(acceptedAt: dealAcceptedAt, solved: solved) { out.insert(deal.botId) }
        return out
    }

    /// `jamesQuote`.
    func heroQuote(_ kind: BotGameSession.Result) -> String { hero.quote(kind.rawValue) }
}

/// Which pathway the player opened last (`rememberPathway` / `lastPathway`,
/// UserDefaults in place of localStorage), and the plan's Play step's opponent.
enum Pathways {
    static let lastKey = "pc:play-pathway"

    static func remember(_ id: PathwayId, defaults: UserDefaults = .standard) {
        defaults.set(id.rawValue, forKey: lastKey)
    }

    static func last(defaults: UserDefaults = .standard) -> PathwayId {
        defaults.string(forKey: lastKey).flatMap(PathwayId.init(rawValue:)) ?? .checkhamCity
    }

    /// `pathwayOfBot`.
    static func pathway(ofBot id: String) -> PathwayId? {
        if BotRoster.shared.bot(id) != nil { return .checkhamCity }
        if Story.shared.bot(id) != nil { return .lordOfTheBoard }
        return nil
    }

    /// `nextOpponent`: the next opponent in the pathway played last, the other
    /// pathway's once that one is finished.
    static func nextOpponent(beaten: Set<String>, pathway: PathwayId) -> (id: String, name: String)? {
        let story = Story.shared.next(beaten: beaten).map { ($0.id, $0.name) }
        let ladder = BotRoster.shared.next(beaten: beaten).map { ($0.id, $0.name) }
        let pick = pathway == .lordOfTheBoard ? (story ?? ladder) : (ladder ?? story)
        return pick.map { (id: $0.0, name: $0.1) }
    }
}
