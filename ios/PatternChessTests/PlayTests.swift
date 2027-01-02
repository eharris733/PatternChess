import AVFoundation
import SwiftUI
import XCTest
@testable import PatternChess

/// The Play tab's maps, story music and board skins. Cases copied from
/// src/bots/worlds.test.ts, src/lib/sceneMusic.test.ts and
/// src/lib/cosmetics.test.ts, plus the iOS-only parts: arriving on a map, the
/// bundled art, and the game screens fitting a small phone.
final class PlayTests: XCTestCase {
    private let bots = BotRoster.shared.bots
    private let story = Story.shared

    // MARK: Worlds

    func testEveryVillainAndChallengerHasAPlace() {
        XCTAssertEqual(Set(PlayWorlds.cityPlaces.keys), Set(bots.map(\.id)))
        XCTAssertEqual(Set(PlayWorlds.storyPlaces.keys), Set(story.bots.map(\.id)))
    }

    func testCaptionsAndCluesComeFromTheBotsOwnText() {
        XCTAssertEqual(PlayWorlds.caption(bots[0].intro), "The docks smell of fish and doubled pawns.")
        XCTAssertEqual(PlayWorlds.clueLine(bots[2].defeat), "She leaves a riddle scratched into the glass.")
        for b in bots {
            XCTAssertTrue(b.intro.hasPrefix(PlayWorlds.caption(b.intro)), b.id)
            XCTAssertTrue(b.defeat.hasSuffix(PlayWorlds.clueLine(b.defeat)), b.id)
        }
        XCTAssertEqual(PlayWorlds.sentences("\"One.\" Two! Three?” Four"), ["\"One.\"", "Two!", "Three?”", "Four"])
        XCTAssertEqual(PlayWorlds.sentences(""), [])
        XCTAssertEqual(StoryCopy.midSentence("The Rookler"), "the Rookler")
        XCTAssertEqual(StoryCopy.midSentence("Pawnguin"), "Pawnguin")
    }

    func testArrivalShowsTheTopOnceThenOpensWhereYouAre() {
        func plan(_ first: Bool, won: String? = nil, reduce: Bool = false) -> PathwayArrival.Plan {
            PathwayArrival.plan(firstVisit: first, won: won, here: "rookler", reduceMotion: reduce)
        }
        XCTAssertEqual(plan(true), .init(start: nil, glide: "rookler", delay: 0.7))
        XCTAssertEqual(plan(false), .init(start: "rookler"))
        XCTAssertEqual(plan(false, won: "en-purrsant"), .init(start: "en-purrsant", glide: "rookler", delay: 1.2))
        XCTAssertEqual(plan(true, reduce: true), .init(start: "rookler"))
        XCTAssertEqual(plan(false, won: "en-purrsant", reduce: true), .init(start: "rookler"))
        // The last opponent beaten: nowhere further to go.
        XCTAssertEqual(PathwayArrival.plan(firstVisit: false, won: "apollyon", here: nil, reduceMotion: true), .init(start: "apollyon"))
    }

    // MARK: Art

    func testPanelsMeetAlongTheSameSlant() {
        for i in 0..<bots.count - 1 {
            let below = Slant.corners(i + 1, of: bots.count), here = Slant.corners(i, of: bots.count)
            // The gutter: bottom-left meets top-left, bottom-right meets top-right, 26 apart in total.
            XCTAssertEqual(here[3] + below[0], 26, "\(i)")
            XCTAssertEqual(here[2] + below[1], 26, "\(i)")
        }
    }

    func testDistrictsLightUpOnceSafe() {
        for i in bots.indices {
            let dark = CityArt.near(i, lit: false), lit = CityArt.near(i, lit: true)
            XCTAssertEqual(dark.buildings, lit.buildings)
            XCTAssertGreaterThan(lit.windows.count, dark.windows.count * 2)
            XCTAssertGreaterThanOrEqual((lit.buildings.last.map { $0.x + $0.w } ?? 0), 1200)
        }
    }

    func testTheArtIsBundled() {
        for i in bots.indices {
            XCTAssertNotNil(UIImage(named: "city-landmark-\(i)"))
            XCTAssertNotNil(UIImage(named: "city-clue-\(i)"))
        }
        for name in ["city-signal", "music-on", "music-off", "story-scene-sanctuary"] { XCTAssertNotNil(UIImage(named: name), name) }
    }

    // MARK: Story music

    func testEveryTrackNamesAStorySceneAndAFileThatPlays() throws {
        let tracks = StoryMusicManifest.shared.tracks
        XCTAssertEqual(Set(tracks.keys), ["village", "forest", "classroom"])
        for (scene, track) in tracks {
            XCTAssertNotNil(UIImage(named: "story-scene-\(scene)"), scene)
            XCTAssertTrue(track.volume > 0 && track.volume <= 1, scene)
            let player = try AVAudioPlayer(contentsOf: try XCTUnwrap(track.url, scene))
            XCTAssertGreaterThan(player.duration, 20, scene)
        }
        func has(_ bot: String) -> Bool { tracks[story.bot(bot)?.scene ?? ""] != nil }
        XCTAssertTrue(has("radomir"))
        XCTAssertTrue(has("loche"))
        XCTAssertFalse(has("aeryn"))
    }

    func testMusicNeedsItsButtonTheSoundSettingAndNoOtherAudio() {
        let m = StoryMusicManifest.shared
        func plays(_ scene: String?, on: Bool = true, sounds: Bool = true, other: Bool = false) -> Bool {
            StoryMusic.track(for: scene, in: m, on: on, sounds: sounds, otherAudio: other) != nil
        }
        XCTAssertTrue(plays("village"))
        XCTAssertFalse(plays("keep"))
        XCTAssertFalse(plays(nil))
        XCTAssertFalse(plays("village", on: false))
        XCTAssertFalse(plays("village", sounds: false))
        XCTAssertFalse(plays("village", other: true))
    }

    @MainActor
    func testTheMusicButtonIsRemembered() throws {
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "play-tests-\(UUID().uuidString)"))
        let music = StoryMusic(defaults: defaults)
        XCTAssertTrue(music.on)
        music.setOn(false)
        music.play("village")
        XCTAssertNil(music.playing)
        XCTAssertEqual(defaults.string(forKey: StoryMusic.key), "0")
        XCTAssertFalse(StoryMusic(defaults: defaults).on)
    }

    // MARK: Board skins

    func testEveryStoryPieceSetComesWithItsBoard() {
        for skin in PCBoardSkin.allCases {
            XCTAssertEqual(skin.label, PCPieceSet(rawValue: skin.rawValue)?.label)
            XCTAssertNotNil(UIImage(named: skin.imageName), skin.rawValue)
            XCTAssertEqual(Rewards.rewardsFor(.board(skin.rawValue)).map(\.unlock), Rewards.rewardsFor(.pieceSet(skin.rawValue)).map(\.unlock))
            XCTAssertTrue(Rewards.isStoryItem(.board(skin.rawValue)))
            XCTAssertEqual(RewardReveal.title(.board(skin.rawValue)), "\(skin.label) board")
        }
        func by(_ bot: String) -> [RewardItem] {
            Rewards.all.filter { if case .story(let id, _) = $0.unlock { id == bot } else { false } }.map(\.item)
        }
        XCTAssertEqual(by("radomir"), [.pieceSet("rough-wooden"), .board("rough-wooden")])
        XCTAssertEqual(by("imogen"), [.pieceSet("ascendant"), .board("ascendant")])
        // The duel's own list is the same rewards in the same order.
        XCTAssertEqual(StoryReward.all.map(\.id), Rewards.all.filter(\.unlock.isStory).map(\.id))
        for r in StoryReward.all { XCTAssertEqual(r.rewardItem.map(RewardReveal.title), r.title) }
    }

    @MainActor
    func testASkinReplacesTheThemesSquares() {
        let look = LookModel.shared
        defer { look.apply(theme: nil, pieceSet: nil) }
        look.apply(theme: "walnut", pieceSet: nil, boardSkin: "chaos")
        XCTAssertEqual(Appearance.boardSkin, .chaos)
        XCTAssertEqual(UIColor(PC.boardDark), UIColor(Color(PCBoardSkin.chaos.dark.ui)))
        look.apply(theme: "walnut", pieceSet: nil, boardSkin: "not-a-board")
        XCTAssertNil(Appearance.boardSkin)
        XCTAssertEqual(UIColor(PC.boardDark), UIColor(Color(PCTheme.walnut.palette.boardDark.ui)))
    }

    /// The renderer once drew only the first square of these SVGs: check all 64.
    func testEveryBoardHasAll64Squares() throws {
        for skin in PCBoardSkin.allCases {
            let side = 80
            var px = [UInt8](repeating: 0, count: side * side * 4)
            let ctx = try XCTUnwrap(CGContext(data: &px, width: side, height: side, bitsPerComponent: 8, bytesPerRow: side * 4,
                                              space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
            ctx.draw(try XCTUnwrap(UIImage(named: skin.imageName)?.cgImage), in: CGRect(x: 0, y: 0, width: side, height: side))
            for row in 0..<8 {
                for col in 0..<8 {
                    var sum = [0, 0, 0]
                    for y in 2..<8 { for x in 2..<8 { for c in 0..<3 { sum[c] += Int(px[((row * 10 + y) * side + col * 10 + x) * 4 + c]) } } }
                    let mean = sum.map { $0 / 36 }
                    func off(_ t: RGBA) -> Int { abs(mean[0] - t.r) + abs(mean[1] - t.g) + abs(mean[2] - t.b) }
                    let light = (row + col) % 2 == 0
                    XCTAssertLessThan(off(light ? skin.light : skin.dark), off(light ? skin.dark : skin.light), "\(skin.rawValue) \(row),\(col): \(mean)")
                }
            }
        }
    }

    // MARK: Screens

    /// The screen before every game fits without scrolling, on an iPhone SE and an iPhone 17.
    @MainActor
    func testIntrosFitWithoutScrolling() async throws {
        let saved = PlayerStrength.guestRating()
        PlayerStrength.setGuestRating(1500)
        defer { if let saved { PlayerStrength.setGuestRating(saved) } else { UserDefaults.standard.removeObject(forKey: PlayerStrength.guestKey) } }
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.first as? UIWindowScene)
        for (w, h, top, name) in [(375.0, 667.0, 20.0, "se"), (402.0, 840.0, 62.0, "17")] {
            let screens: [(String, AnyView)] = bots.map { ($0.id, AnyView(BotGameView(bot: $0))) }
                + story.bots.map { ($0.id, AnyView(StoryGameView(bot: $0))) }
            for (id, view) in screens {
                let host = UIHostingController(rootView: view.environment(AppModel(signedOut: true)).environment(AppRouter()))
                let window = UIWindow(windowScene: scene)
                window.frame = CGRect(x: 0, y: 0, width: w, height: h)
                window.rootViewController = host
                window.makeKeyAndVisible()
                host.additionalSafeAreaInsets.top = top - window.safeAreaInsets.top
                try await Task.sleep(for: .milliseconds(350))
                window.layoutIfNeeded()
                if let dir = ProcessInfo.processInfo.environment["PC_SHOT_DIR"] {
                    let image = UIGraphicsImageRenderer(bounds: window.bounds).image { _ in window.drawHierarchy(in: window.bounds, afterScreenUpdates: true) }
                    try? image.pngData()?.write(to: URL(fileURLWithPath: dir).appendingPathComponent("fit-\(name)-\(id).png"))
                }
                XCTAssertFalse(Self.scrolls(host.view), "\(id) scrolls at \(name)")
                window.isHidden = true
                window.rootViewController = nil
            }
        }
        StoryMusic.shared.stop()
    }

    private static func scrolls(_ view: UIView) -> Bool {
        view is UIScrollView || view.subviews.contains(where: scrolls)
    }
}
