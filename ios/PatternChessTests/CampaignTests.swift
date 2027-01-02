import XCTest
@testable import PatternChess

/// The campaign's stops and lines, the trophy case, and the journey tour's order.
@MainActor
final class CampaignTests: XCTestCase {
    private func store() throws -> UserDefaults {
        let d = try XCTUnwrap(UserDefaults(suiteName: "campaign-tests"))
        d.removePersistentDomain(forName: "campaign-tests")
        return d
    }

    func testStopStatus() {
        func s(_ signedIn: Bool = true, done: Bool = false, played: Bool = false, n: Int = 3, limit: Bool = false) -> Campaign.StopStatus {
            Campaign.status(signedIn: signedIn, stopDone: done, played: played, available: n, limitReached: limit)
        }
        XCTAssertEqual(s(), .todo)
        XCTAssertEqual(s(false), .skip)
        XCTAssertEqual(s(done: true), .done)
        XCTAssertEqual(s(played: true, n: 0), .done)
        XCTAssertEqual(s(n: 0), .skip)
        XCTAssertEqual(s(limit: true), .skip)
    }

    func testDoneStopsArePerPlayer() throws {
        let d = try store()
        Campaign.markDone("a", bot: "radomir", defaults: d)
        Campaign.markDone("a", bot: "loche", defaults: d)
        XCTAssertEqual(Campaign.doneStops("a", defaults: d), ["radomir", "loche"])
        XCTAssertEqual(Campaign.doneStops("b", defaults: d), [])
        XCTAssertEqual(Campaign.doneStops(nil, defaults: d), [])
    }

    func testNoLineIsSaidTwiceInAGame() {
        let deck = LineDeck(["greet": ["a", "b", "b", " "], "check": ["x"]])
        let first = [deck.next(.greet), deck.next(.greet)]
        XCTAssertEqual(Set(first.compactMap { $0 }), ["a", "b"])
        XCTAssertNil(deck.next(.greet))
        XCTAssertEqual(deck.next(.check), "x")
        XCTAssertNil(deck.next(.check))
        XCTAssertNil(deck.next(.win))
        deck.newGame()
        // The deal carries on: the rematch opens where it stopped.
        XCTAssertEqual(deck.next(.greet), first[0])
        deck.newGame()
        deck.mark(.greet, "a")
        XCTAssertEqual(deck.next(.greet), "b")
        XCTAssertTrue(deck.once("No deal."))
        XCTAssertFalse(deck.once("No deal."))
    }

    func testEveryChallengerHasAGreetingForARematch() {
        for bot in Story.shared.bots {
            let deck = LineDeck(bot.quotes)
            deck.mark(.greet, bot.quotes["greet"]?.first ?? "")
            deck.newGame()
            XCTAssertNotNil(deck.next(.greet), bot.id)
        }
    }

    func testTheTourWaitsForTheJumpAndResumes() {
        XCTAssertEqual(JourneyView.tourStart(firstJump: true, saved: 0), 1)
        XCTAssertEqual(JourneyView.tourStart(firstJump: true, saved: 2), 2)
        XCTAssertEqual(JourneyView.tourStart(firstJump: true, saved: 6), 1)
        XCTAssertEqual(JourneyView.tourStart(firstJump: false, saved: 3), 4)
        XCTAssertEqual(JourneyView.tourStart(firstJump: false, saved: 6), 6)
        XCTAssertNil(JourneyView.tourStart(firstJump: false, saved: 7))
        XCTAssertEqual(JourneyCopy.tour.count, 6)
    }

    func testTrophyCaseOrder() {
        var metrics = AchievementMetrics()
        metrics[.longestStreakDays] = 3
        let all = Achievements.evaluate(metrics)
        XCTAssertGreaterThan(all.count, 6)
        let ids = all.map(\.id)
        let ready = [AchievementPurse(id: ids[5], amount: 25, at: nil)], won = [AchievementPurse(id: ids[4], amount: 10, at: nil)]
        let slots = TrophyCase.slots(all, ready: ready, collected: won)
        XCTAssertEqual(slots.count, 6)
        XCTAssertEqual(slots[0].kind, .ready(25))
        XCTAssertEqual(slots[1].kind, .won)
        XCTAssertEqual(Set(slots.map(\.id)).count, 6)
        // Already earned without gold never fills past the first three.
        XCTAssertLessThanOrEqual(slots.filter { $0.kind == .won }.count, 2)
    }

    func testBrilliantNeedsAPositionUnderPlusThree() {
        XCTAssertEqual(ReviewLogic.brilliantMaxEvalBeforeCp, 300)
    }

    func testTheMusicIsInTheApp() {
        for (scene, track) in StoryMusicManifest.shared.tracks { XCTAssertNotNil(track.url, scene) }
        XCTAssertEqual(StoryMusicManifest.shared.tracks.count, 3)
    }

    func testTheStarterSwordDraws() {
        XCTAssertEqual(JourneyEngine.shared.item("wooden-sword")?.name, "Wooden Sword")
        XCTAssertFalse(JourneyEngine.shared.picture(item: "wooden-sword").runs.isEmpty)
    }

    func testVaultShieldKeepsItsShape() {
        let rows = VaultArt.stamp(["w...w", "w...w", "w.w.w", "w.w.w", ".w.w."])
        XCTAssertEqual(Set(rows.map(\.count)), [12])
        XCTAssertTrue(rows[3].contains("w"))
    }

    func testUpgradesChangeTheLook() throws {
        let e = JourneyEngine.shared, parts = Avatar.resolve(nil, seed: "x")
        let sword = try XCTUnwrap(e.item("wooden-sword"))
        XCTAssertEqual(sword.nextLook(1), 3)
        XCTAssertEqual(sword.nextLook(3), 5)
        XCTAssertNil(sword.nextLook(5))
        XCTAssertEqual(e.picture(item: sword.id, level: 2), e.picture(item: sword.id))
        XCTAssertNotEqual(e.picture(item: sword.id, level: 3), e.picture(item: sword.id))
        XCTAssertNotEqual(e.knight([sword.id], parts, banner: true, levels: [sword.id: 5]), e.knight([sword.id], parts, banner: true))
        XCTAssertEqual(e.knight([sword.id], parts, banner: true, levels: [sword.id: 1]), e.knight([sword.id], parts, banner: true))
    }

    func testTheJumpQuestionIsPerAccount() throws {
        let d = try store()
        XCTAssertFalse(JumpConfirm.off("a", defaults: d))
        JumpConfirm.turnOff("a", defaults: d)
        XCTAssertTrue(JumpConfirm.off("a", defaults: d))
        XCTAssertFalse(JumpConfirm.off("b", defaults: d))
        XCTAssertFalse(JumpConfirm.off(nil, defaults: d))
    }
}
