import XCTest
@testable import PatternChess

/// The journey's shared rules (Resources/journey.js) and how the app reads the
/// server, one with the journey and one without.
@MainActor
final class JourneyTests: XCTestCase {
    private let engine = JourneyEngine.shared

    private func state(_ json: String) throws -> JourneyState { try JSONDecoder().decode(JourneyState.self, from: Data(json.utf8)) }

    private func fresh(gold: Int = 0, baron: Bool = false, firstJump: Bool = true) throws -> JourneyState {
        let maps = engine.maps.enumerated().map { i, m in "{\"id\":\"\(m.id)\",\"open\":\(i == 0),\"at\":\"\(m.start)\",\"claimed\":[]}" }
        return try state("""
        {"gold":\(gold),"baron":\(baron),"currentMap":"hamlet","maps":[\(maps.joined(separator: ","))],"items":[{"id":"kettle-hat","level":1,"equipped":true}],
         "hammers":0,"introAt":null,"hiddenSlots":[],"firstJump":\(firstJump),"rentPerDay":0,"rentThrough":null,"perks":{"jumps":0},"owned":1,"paid":[],"granted":[]}
        """)
    }

    func testTablesLoad() {
        XCTAssertEqual(engine.maps.map(\.id), ["hamlet", "village", "city", "kingdom"])
        XCTAssertEqual(engine.items.count, 64)
        XCTAssertEqual(engine.ranks.count, 12)
        XCTAssertEqual(engine.rankPurse(3), 300)
        XCTAssertEqual(engine.renownPurse, 1500)
    }

    /// Every picture the screens ask for draws something.
    func testEveryPictureDraws() {
        for i in engine.items { XCTAssertFalse(engine.picture(item: i.id).runs.isEmpty, i.id) }
        for m in engine.maps { for s in m.squares.values { XCTAssertFalse(engine.picture(prize: s.prize).runs.isEmpty, "\(m.id) \(s.sq)") } }
        for r in engine.ranks { XCTAssertFalse(engine.picture(badge: r.n).runs.isEmpty) }
        let parts = Avatar.resolve(nil, seed: "x")
        XCTAssertFalse(engine.bust([], parts, baron: false).runs.isEmpty)
        XCTAssertNotEqual(engine.bust(["kettle-hat"], parts, baron: false), engine.bust([], parts, baron: false))
        XCTAssertFalse(engine.knight(["kettle-hat"], parts, banner: true).runs.isEmpty)
    }

    /// Every face the app's builder offers draws on the knight.
    func testEveryAppFaceDraws() {
        for part in Avatar.builderParts {
            for o in Avatar.options(part) {
                var p = Avatar.resolve(nil, seed: "x")
                p[part] = o.id
                XCTAssertFalse(engine.bust([], p, baron: false).runs.isEmpty, "\(part) \(o.id)")
            }
        }
    }

    func testRanks() {
        let low = engine.rank(TrainingTotals(minutes: 0, activeDays: 0, positions: 0))
        XCTAssertEqual(low?.current.name, "Peasant")
        // Positions alone don't make a rank: days trained count too.
        XCTAssertEqual(engine.rank(TrainingTotals(minutes: 0, activeDays: 1, positions: 700))?.number, 1)
        XCTAssertEqual(engine.rank(TrainingTotals(minutes: 0, activeDays: 30, positions: 700))?.current.name, "Vanguard")
        let top = engine.rank(TrainingTotals(minutes: 0, activeDays: 2000, positions: 100_000))
        XCTAssertNil(top?.next)
        XCTAssertGreaterThan(top?.renown ?? 0, 0)
    }

    func testFirstJumpIsFreeThenCosts() throws {
        let first = engine.options(try fresh(), map: "hamlet")
        XCTAssertTrue(first.options.contains { $0.kind == .go })
        XCTAssertTrue(first.options.filter { $0.kind == .go }.allSatisfy { $0.cost == 0 })
        let broke = engine.options(try fresh(firstJump: false), map: "hamlet")
        XCTAssertFalse(broke.options.contains { $0.kind == .go })
        XCTAssertTrue(engine.options(try fresh(gold: 10_000, firstJump: false), map: "hamlet").options.contains { $0.kind == .go && $0.cost > 0 })
        // A map whose gate isn't claimed sells nothing.
        XCTAssertFalse(engine.options(try fresh(gold: 10_000, firstJump: false), map: "city").options.contains { $0.kind == .go })
    }

    func testRentDays() {
        XCTAssertEqual(engine.rentDays("2027-01-01", today: "2027-01-01"), 0)
        XCTAssertEqual(engine.rentDays("2026-12-30", today: "2027-01-01"), 2)
        XCTAssertEqual(engine.rentDays("2026-11-01", today: "2027-01-01"), 7)
        XCTAssertGreaterThanOrEqual(engine.rentDays(nil, today: "2027-01-01"), 0)
    }

    func testHiddenGearIsNotShown() throws {
        var s = try fresh()
        XCTAssertEqual(engine.shownItems(s), ["kettle-hat"])
        s.hiddenSlots = ["helm"]
        XCTAssertEqual(engine.shownItems(s), [])
    }

    /// A server without gold answers null or something else: no gold, no failed save.
    func testDrillRepliesFromEitherServer() throws {
        func gold(_ json: String) throws -> DrillGold? {
            struct Body: Decodable { var data: DrillWriteReply? }
            return try JSONDecoder().decode(Body.self, from: Data(json.utf8)).data?.gold
        }
        XCTAssertNil(try gold(#"{"data":null}"#))
        XCTAssertNil(try gold(#"{"data":true}"#))
        XCTAssertNil(try gold(#"{"data":{"id":"x"}}"#))
        let g = try gold(#"{"data":{"gold":{"earned":12,"reason":"position","breakdown":{"base":5,"gear":1,"streak":0,"combo":0,"baron":6,"total":12},"combo":3}}}"#)
        XCTAssertEqual(g?.earned, 12)
        XCTAssertEqual(g?.breakdown?.baron, 6)
    }

    func testTallyAddsUpToWhatWasPaid() {
        let store = GoldStore()
        XCTAssertFalse(store.on)
        store.pay("position", GoldBreakdown(base: 5, gear: 1, streak: 1, combo: 0, baron: 7, total: 14))
        store.pay("position", GoldBreakdown(base: 5, gear: 0, streak: 1, combo: 1, baron: 7, total: 14))
        store.paid(DrillGold(earned: 0, reason: nil, breakdown: nil, combo: 0))
        let lines = GoldTally.lines(store.session)
        XCTAssertEqual(lines.first?.label, "2 positions")
        XCTAssertEqual(lines.map(\.amount).reduce(0, +), store.sessionTotal)
        XCTAssertEqual(store.sessionTotal, 28)
    }

    func testBotGameFromEitherServer() throws {
        let old = try JSONDecoder().decode(RecordedBotGame.self, from: Data(#"{"gameId":"g","firstWin":true,"unlocked":null,"next":null}"#.utf8))
        XCTAssertNil(old.gold)
        let new = try JSONDecoder().decode(RecordedBotGame.self, from: Data(#"{"gameId":"g","firstWin":false,"unlocked":null,"next":null,"gold":20,"gear":[],"repeatPaid":true}"#.utf8))
        XCTAssertEqual(new.gold, 20)
    }

    /// The Swift list of face options is the web's, in its order and colours.
    func testFaceOptionsMatchTheWeb() {
        for part in AvatarPart.allCases {
            XCTAssertEqual(Avatar.allOptions(part).map { "\($0.id)|\($0.label)|\($0.color ?? "")" },
                           JourneyEngine.shared.faceOptions(part).map { "\($0.id)|\($0.label)|\($0.color ?? "")" }, part.rawValue)
        }
    }

    func testANewFaceSurvivesAndEveryOptionDraws() throws {
        var p = Avatar.defaultAvatar("x")
        let plain = JourneyEngine.shared.bust([], p, baron: false)
        for part in [AvatarPart.facialHair, .cheeks] {
            for o in Avatar.allOptions(part) where o.id != "none" {
                var q = p
                q[part] = o.id
                XCTAssertNotEqual(JourneyEngine.shared.bust([], q, baron: false), plain, o.id)
            }
        }
        p.skin = "orc"; p.hair = "braid"; p.hairColor = "teal"; p.eyes = "lashes"; p.mouth = "lips"
        p[.facialHair] = "beard"; p[.cheeks] = "freckles"
        XCTAssertEqual(Avatar.sanitize(p), p)
        XCTAssertEqual(try JSONDecoder().decode(AvatarParts.self, from: JSONEncoder().encode(p)), p)
        XCTAssertFalse(Avatar.runs(p).isEmpty)
        // None is left out of the JSON: an older server refuses keys it doesn't know.
        p[.facialHair] = "none"; p[.cheeks] = "none"
        let keys = try XCTUnwrap(JSONSerialization.jsonObject(with: JSONEncoder().encode(p)) as? [String: Any]).keys
        XCTAssertFalse(keys.contains("facialHair") || keys.contains("cheeks"))
    }

    func testGoldOpensWhatItBought() {
        var s = RewardState(trained: 0, achievements: [], isSupporter: false, story: [])
        XCTAssertFalse(Rewards.available(.theme("walnut"), s))
        s.bought = ["theme:walnut"]
        XCTAssertTrue(Rewards.available(.theme("walnut"), s))
        XCTAssertFalse(Rewards.available(.pieceSet("chessnut"), s))
        XCTAssertEqual(JourneyEngine.shared.price(.theme("walnut")), 250)
        XCTAssertEqual(JourneyEngine.shared.price(.pieceSet("spatial")), 900)
        // Story sets, free looks and avatar items have no price.
        XCTAssertNil(JourneyEngine.shared.price(.pieceSet("chaos")))
        XCTAssertNil(JourneyEngine.shared.price(.theme("default")))
        XCTAssertNil(JourneyEngine.shared.price(.avatar(.accessory, "crown")))
        // Everything locked by the path or an achievement has one.
        for r in Rewards.all where r.item.shopKey != nil && !r.unlock.isStory { XCTAssertNotNil(JourneyEngine.shared.price(r.item), r.id) }
    }
}
