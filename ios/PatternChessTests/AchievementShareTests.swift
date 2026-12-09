import XCTest
@testable import PatternChess

/// The achievement share card and where achievement calls to action go.
@MainActor
final class AchievementShareTests: XCTestCase {
    func testCardRendersAtTwiceOpenGraphSize() throws {
        let input = AchievementCardInput(
            id: "endgame-rescue-1", title: "First Rescue",
            description: "Rescue a dropped point in the endgame trainer.",
            categoryLabel: "Endgames", playerLabel: "magnuscarlsen", flairTitle: "Tactician",
            avatar: Avatar.defaultAvatar("player-1"), rarityLine: AchievementCardInput.rarityLine(3.2))
        let image = try XCTUnwrap(AchievementShare.image(input))
        XCTAssertEqual(image.size.width * image.scale, 2400)
        XCTAssertEqual(image.size.height * image.scale, 1260)
        // TEST_RUNNER_PC_SHOT_DIR=<dir> saves it for a look.
        if let dir = ProcessInfo.processInfo.environment["PC_SHOT_DIR"], let png = image.pngData() {
            try png.write(to: URL(fileURLWithPath: dir).appendingPathComponent("achievement-card.png"))
        }
    }

    func testRarityLine() {
        XCTAssertEqual(AchievementCardInput.rarityLine(3.2), "Only 3.2% of players have this")
        XCTAssertEqual(AchievementCardInput.rarityLine(40), "40% of players have this")
        XCTAssertNil(AchievementCardInput.rarityLine(nil))
    }

    func testLinksOpenTheAppWhereItCan() {
        XCTAssertEqual(AchievementLink(href: "/endgames"), .endgames)
        XCTAssertEqual(AchievementLink(href: "/leaderboards"), .invite)
        XCTAssertNil(AchievementLink(href: "/learn"))
        XCTAssertEqual(AchievementLink(href: "/openings"), .website(URL(string: "https://patternchess.com/openings")!))
        XCTAssertEqual(AchievementLink(href: Achievements.instagramURL), .external(URL(string: Achievements.instagramURL)!))
        // Every action in the catalogue resolves (or is deliberately hidden).
        for def in Achievements.all { if let a = def.action { _ = AchievementLink(href: a.href) } }
    }
}
