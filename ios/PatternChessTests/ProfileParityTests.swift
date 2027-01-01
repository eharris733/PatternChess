import XCTest
@testable import PatternChess

/// avatar-fixtures.json is the web's own output (scripts/ios/gen-avatar-fixtures.ts
/// runs src/lib/avatar.ts), so a player's avatar looks the same on both.
final class AvatarTests: XCTestCase {
    struct Fixtures: Decodable {
        struct Default: Decodable { let seed: String; let parts: AvatarParts }
        struct Rendered: Decodable { let parts: AvatarParts; let runs: [[RunValue]] }
        struct Sanitize: Decodable { let out: AvatarParts? }
        let defaults: [Default]
        let rendered: [Rendered]
        let sanitize: [Sanitize]
    }

    enum RunValue: Decodable, Equatable {
        case int(Int), string(String)
        init(from decoder: Decoder) throws {
            let c = try decoder.singleValueContainer()
            if let n = try? c.decode(Int.self) { self = .int(n) } else { self = .string(try c.decode(String.self)) }
        }
    }

    private func fixtures() throws -> Fixtures {
        let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "avatar-fixtures", withExtension: "json"))
        return try JSONDecoder().decode(Fixtures.self, from: Data(contentsOf: url))
    }

    func testDefaultAvatarsMatchTheWeb() throws {
        for d in try fixtures().defaults {
            XCTAssertEqual(Avatar.defaultAvatar(d.seed), d.parts, "seed \(d.seed)")
        }
    }

    func testPixelsMatchTheWeb() throws {
        let f = try fixtures()
        XCTAssertGreaterThan(f.rendered.count, 50)
        for r in f.rendered {
            let mine = Avatar.runs(r.parts).map { [RunValue.int($0.x), .int($0.y), .int($0.w), .string($0.color)] }
            XCTAssertEqual(mine, r.runs, "\(r.parts)")
        }
    }

    func testSanitize() throws {
        let f = try fixtures()
        // An unknown hair id is rejected; a stored avatar without `back` reads as 'none'.
        XCTAssertNil(f.sanitize[0].out)
        XCTAssertNil(Avatar.sanitize(AvatarParts(background: "sky", skin: "s3", hair: "not-a-hair", hairColor: "brown", eyes: "wide",
                                                 mouth: "flat", outfit: "suit", outfitColor: "gold", accessory: "none")))
        let legacy = try JSONDecoder().decode(AvatarParts.self, from: Data(#"{"background":"sky","skin":"s3","hair":"spiky","hairColor":"brown","eyes":"wide","mouth":"flat","outfit":"suit","outfitColor":"gold","accessory":"none"}"#.utf8))
        XCTAssertEqual(legacy.back, "none")
        XCTAssertEqual(Avatar.sanitize(legacy), legacy)
        XCTAssertEqual(f.sanitize[1].out?.back, "none")
    }

    func testEveryPartHasOptions() {
        for part in AvatarPart.allCases { XCTAssertFalse(Avatar.options(part).isEmpty, part.rawValue) }
        XCTAssertEqual(Set(Avatar.builderParts), Set(AvatarPart.allCases).subtracting([.facialHair, .cheeks]))
    }
}

final class AchievementTests: XCTestCase {
    private func row(kind: String = "tactic", cycle: Int, correct: Int, attempted: Int) -> BlunderStatRow {
        try! JSONDecoder().decode(BlunderStatRow.self, from: Data(
            #"{"id":"r","kind":"\#(kind)","cycle_number":\#(cycle),"times_correct":\#(correct),"times_attempted":\#(attempted)}"#.utf8))
    }

    func testCatalogMatchesTheWeb() {
        XCTAssertEqual(Achievements.all.count, 63)
        XCTAssertEqual(Set(Achievements.all.map(\.id)).count, Achievements.all.count)
        // Learn isn't released on any surface, so its achievements stay hidden.
        XCTAssertFalse(Achievements.shown.contains { $0.metric == .learnChapters })
        XCTAssertEqual(Achievements.def("time-10h")?.threshold, 600)
    }

    /// Each follow achievement opens its channel and writes its own column.
    func testFollowAchievementsUnlockFromTheirOwnColumn() throws {
        let ids = ["follow-instagram", "follow-tiktok", "follow-youtube"]
        let setup = Achievements.all.filter { $0.category == .setup }.map(\.id)
        XCTAssertEqual(Array(setup.drop { !ids.contains($0) }.prefix(3)), ids)
        for id in ids {
            let def = try XCTUnwrap(Achievements.def(id))
            XCTAssertNotNil(Achievements.followField[def.metric])
            XCTAssertTrue(def.action?.href.hasPrefix("https://") == true)
        }
        var profile = try JSONDecoder().decode(ProfileRow.self, from: Data(#"{"id":"u","followed_tiktok":true}"#.utf8))
        var m = AchievementMetricsBuilder.metrics(.init(profile: profile))
        XCTAssertEqual(m[.followedTiktok], 1)
        XCTAssertEqual(m[.followedYoutube], 0)
        profile = profile.applying([.followedYoutube: .bool(true)])
        m = AchievementMetricsBuilder.metrics(.init(profile: profile))
        XCTAssertEqual(m[.followedYoutube], 1)
    }

    func testUnknownMetricsAreNeverEarned() {
        var m = AchievementMetrics()
        m[.reviewed] = 1
        let ev = Achievements.evaluate(m)
        XCTAssertTrue(ev.first { $0.id == "review-1" }!.earned)
        XCTAssertFalse(ev.first { $0.id == "games-10" }!.earned)
        XCTAssertEqual(ev.first { $0.id == "games-10" }!.value, 0)
    }

    func testStatTotalsUseTheRecallFloor() {
        let s = BlunderStatTotals(rows: [
            row(cycle: 4, correct: 4, attempted: 5),   // 80%: mastered
            row(cycle: 4, correct: 3, attempted: 5),   // 60%: not
            row(kind: "opening", cycle: 5, correct: 9, attempted: 10),
            row(kind: "endgame", cycle: 1, correct: 2, attempted: 2),
        ])
        XCTAssertEqual(s.mastered, 2)
        XCTAssertEqual(s.openingMastered, 1)
        XCTAssertEqual(s.openingSolved, 9)
        XCTAssertEqual(s.endgameSolved, 2)
        XCTAssertEqual(s.reviewed, 18)
        XCTAssertEqual(s.totalBlunders, 4)
    }

    func testProgressLabels() {
        let def = Achievements.def("time-10h")!
        XCTAssertEqual(Achievements.progressLabel(EvaluatedAchievement(def: def, value: 581, earned: false, fraction: 0.9)), "9h 41m/10h")
        let review = Achievements.def("review-1000")!
        XCTAssertEqual(Achievements.progressLabel(EvaluatedAchievement(def: review, value: 1200, earned: true, fraction: 1)), "1,000/1,000")
        XCTAssertEqual(Achievements.rarityLabel(0.4), "<1% of players")
        XCTAssertEqual(Achievements.rarityLabel(12.4), "12% of players")
        XCTAssertEqual(Achievements.rarityLabel(3.5), "3.5% of players")
        XCTAssertNil(Achievements.rarityLabel(nil))
    }

    func testBookDepth() {
        XCTAssertTrue(BookDepthRow(status: "in_book").stayedInBook())
        XCTAssertTrue(BookDepthRow(status: "user_left", reason: "past_book", ply: 24, bookEndPly: 20).stayedInBook())
        XCTAssertFalse(BookDepthRow(status: "user_left", reason: "not_in_book", ply: 12, bookEndPly: nil).stayedInBook())
        XCTAssertTrue(BookDepthRow(status: "theory_end", bookEndPly: nil).stayedInBook())
        XCTAssertFalse(BookDepthRow(status: "opponent_left", bookEndPly: 8).stayedInBook())
        XCTAssertFalse(BookDepthRow(status: "skipped").stayedInBook())
    }

    func testRatingGainNeedsThreeGamesAfterJoining() {
        let day: TimeInterval = 86_400
        let joined = Date(timeIntervalSince1970: 1_000 * day)
        func g(_ d: Double, _ r: Int, _ cat: TimeControlCategory = .blitz, _ p: String = "lichess") -> RatedGamePoint {
            RatedGamePoint(platform: p, category: cat, playedAt: joined.addingTimeInterval(d * day), rating: r)
        }
        let games = [g(-5, 1000), g(1, 1500), g(2, 1520), g(3, 1560), g(1, 1200, .rapid), g(2, 1400, .rapid)]
        XCTAssertEqual(AchievementMetricsBuilder.ratingGained(games, joinedAt: joined, preferred: []), 60)
        XCTAssertEqual(AchievementMetricsBuilder.ratingGained(games, joinedAt: joined, preferred: [.rapid]), 0)
        XCTAssertEqual(AchievementMetricsBuilder.ratingGained(games, joinedAt: nil, preferred: []), 560)
    }

    func testRanks() {
        XCTAssertEqual(Ranks.rankFor(0).current.name, "Pawn")
        XCTAssertEqual(Ranks.rankFor(9).remainingToNext, 1)
        XCTAssertEqual(Ranks.rankFor(10).current.name, "Knight")
        XCTAssertEqual(Ranks.rankFor(30).fraction, 0.5, accuracy: 0.001)
        XCTAssertNil(Ranks.rankFor(2500).next)
    }
}

final class RewardTests: XCTestCase {
    private func state(trained: Int = 0, achievements: Set<String> = [], supporter: Bool = false, story: Set<String>? = []) -> RewardState {
        RewardState(trained: trained, achievements: achievements, isSupporter: supporter, story: story)
    }

    func testRungsAchievementsAndSupporters() {
        XCTAssertTrue(Rewards.available(.theme("classic"), state()))
        XCTAssertFalse(Rewards.available(.theme("walnut"), state(trained: 9)))
        XCTAssertTrue(Rewards.available(.theme("walnut"), state(trained: 10)))
        XCTAssertFalse(Rewards.available(.theme("slate"), state(trained: 5000)))
        XCTAssertTrue(Rewards.available(.theme("slate"), state(achievements: ["opening-master-10"])))
        XCTAssertTrue(Rewards.available(.pieceSet("rhosgfx"), state(supporter: true)))
        XCTAssertTrue(Rewards.available(.avatar(.accessory, "crown"), state(supporter: true)))
    }

    func testStoryItemsAreEarnedOnly() {
        XCTAssertFalse(Rewards.available(.pieceSet("chaos"), state(trained: 5000, supporter: true)))
        XCTAssertTrue(Rewards.available(.pieceSet("chaos"), state(story: ["lady-imatra"])))
        XCTAssertFalse(Rewards.available(.pieceSet("chaos"), state(story: nil)))
        XCTAssertTrue(Rewards.isStoryItem(.avatar(.back, "fallen-wings")))
        XCTAssertFalse(Rewards.isStoryItem(.theme("walnut")))
        XCTAssertEqual(Rewards.unlockHint(.pieceSet("dallenhorn")), "Beat Lord Brun in The Lord of the Board")
        XCTAssertEqual(Rewards.unlockHint(.theme("rose")), "Unlocks with the Unstoppable achievement")
        XCTAssertEqual(Rewards.unlockHint(.avatar(.accessory, "crown")), "Unlocks at 1,000 positions trained")
    }

    func testStreakFreezesNeverComeFromSupport() {
        let freeze = Rewards.all.first { $0.id == "rung-50-freeze" }!
        XCTAssertFalse(Rewards.unlocked(freeze, state(trained: 10, supporter: true)))
        XCTAssertTrue(Rewards.unlocked(freeze, state(trained: 50)))
    }

    func testStoryPieceSetsAreBundled() {
        for set in [PCPieceSet.roughWooden, .chivalric, .dallenhorn, .ascendant, .chaos] {
            XCTAssertTrue(Rewards.isStoryItem(.pieceSet(set.rawValue)), set.rawValue)
            XCTAssertNotNil(UIImage(named: set.imageName("wK")), set.rawValue)
        }
        XCTAssertEqual(PCPieceSet(rawValue: "rough-wooden"), .roughWooden)
        XCTAssertEqual(PCPieceSet.chaos.label, "Planes of Chaos")
    }

    func testStoryEarnedIncludesTheDeal() {
        XCTAssertEqual(StoryRewardRules.rewardsEarned(beaten: ["radomir", "nobody"], dealAcceptedAt: nil, solved: 5000), ["radomir"])
        XCTAssertEqual(StoryRewardRules.rewardsEarned(beaten: [], dealAcceptedAt: "2026-12-01T00:00:00.000Z", solved: 2999), [])
        XCTAssertEqual(StoryRewardRules.rewardsEarned(beaten: [], dealAcceptedAt: "2026-12-01T00:00:00.000Z", solved: 3000), ["apollyon"])
    }
}

final class FlairTests: XCTestCase {
    func testEvaluateFlairs() {
        var m = AchievementMetrics()
        m[.longestStreakDays] = 8
        let achievements = Achievements.evaluate(m)
        let free = Flair.evaluate(achievements, supporterActive: false, supporterEarly: false, storyEarned: ["loche"])
        func unlocked(_ list: [EvaluatedFlair], _ id: String) -> Bool { list.first { $0.id == id }!.unlocked }
        XCTAssertTrue(unlocked(free, "regular"))
        XCTAssertFalse(unlocked(free, "unstoppable"))
        XCTAssertTrue(unlocked(free, "adept"))
        XCTAssertFalse(unlocked(free, "patron"))
        XCTAssertFalse(unlocked(free, "early-supporter"))

        let active = Flair.evaluate(achievements, supporterActive: true, supporterEarly: false, storyEarned: [])
        XCTAssertTrue(unlocked(active, "pattern-master"))
        XCTAssertTrue(unlocked(active, "early-supporter"))
        XCTAssertFalse(unlocked(active, "lord-of-the-board"))

        let lapsed = Flair.evaluate(achievements, supporterActive: false, supporterEarly: true, storyEarned: [])
        XCTAssertTrue(unlocked(lapsed, "early-supporter"))
        XCTAssertFalse(unlocked(lapsed, "patron"))
    }

    func testUnknownFlairNeverRenders() {
        XCTAssertNil(Flair.byId("made-up"))
        XCTAssertNil(Flair.byId(""))
        XCTAssertEqual(Flair.byId("class-clown")?.title, "Class Clown")
    }
}

final class EventRegionTests: XCTestCase {
    func testSavedRegion() {
        XCTAssertEqual(EventRegions.savedRegion(country: "US", state: "MA"), EventsRegion(country: "US", state: "MA"))
        XCTAssertEqual(EventRegions.savedRegion(country: nil, state: "TX"), EventsRegion(country: "US", state: "TX"))
        XCTAssertEqual(EventRegions.savedRegion(country: "GB-ENG", state: "MA"), EventsRegion(country: "GB-ENG", state: nil))
        XCTAssertNil(EventRegions.savedRegion(country: "XX", state: nil))
    }

    func testGuesses() {
        XCTAssertEqual(EventRegions.guessState(timezone: "America/Indiana/Knox"), "IN")
        XCTAssertEqual(EventRegions.guessState(timezone: "America/New_York"), "NY")
        XCTAssertEqual(EventRegions.guess(locatedCountry: nil, locatedRegion: nil, timezone: "Europe/Berlin"), EventsRegion(country: "DE", state: nil))
        XCTAssertEqual(EventRegions.guess(locatedCountry: "US", locatedRegion: "WA", timezone: "America/Los_Angeles"), EventsRegion(country: "US", state: "WA"))
        XCTAssertEqual(EventRegions.name(EventsRegion(country: "US", state: "MA")), "Massachusetts")
        XCTAssertEqual(EventRegions.name(EventsRegion(country: "BR", state: nil)), "Brazil")
        XCTAssertEqual(EventRegions.states.count, 51)
    }
}
