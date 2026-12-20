import XCTest
@testable import PatternChess

/// The Lord of the Board on iOS. Cases copied from src/bots/story.test.ts
/// (data, unlocks, the deal, adaptive strength, the opening book, pathway
/// routing), plus the iOS-only parts: SAN parity of the opening lines with
/// ChessLogic, the RPC shapes and the engine vet.
final class StoryTests: XCTestCase {
    private let story = Story.shared
    private var ids: [String] { story.bots.map(\.id) }

    // MARK: Data

    func testTenChallengersWithKalethsOffsetsApollyonAtPlus600() {
        XCTAssertEqual(story.title, "The Lord of the Board")
        XCTAssertEqual(story.bots.map(\.offset), [-400, -300, -200, -100, 0, 100, 200, 300, 400, 600])
        XCTAssertEqual(story.chapters.flatMap(\.botIds), ids)
        XCTAssertEqual(story.chapters.map(\.needsSupporter), [false, true])
        XCTAssertEqual(story.deal.botId, "apollyon")
        XCTAssertEqual(story.deal.positions, 3000)
        XCTAssertEqual(story.deal.offeredAfter, "lady-imatra")
        XCTAssertTrue(story.bot("graegan")?.isSilent == true)
        XCTAssertEqual(story.bot("malluk")?.style.blunderRate, 0.02)
    }

    func testBotIdsAreUniqueAcrossPathwaysAndApartFromTheSlugs() {
        let all = BotRoster.shared.bots.map(\.id) + ids
        XCTAssertEqual(Set(all).count, all.count)
        for p in PathwayId.allCases { XCTAssertFalse(all.contains(p.rawValue)) }
        XCTAssertEqual(Pathways.pathway(ofBot: "radomir"), .lordOfTheBoard)
        XCTAssertEqual(Pathways.pathway(ofBot: BotRoster.shared.bots[0].id), .checkhamCity)
        XCTAssertNil(Pathways.pathway(ofBot: "nobody"))
    }

    /// The book compares the game's SANs with the lines: ChessLogic must write them exactly as chess.js does.
    func testEveryOpeningLineIsLegalSANAsChessLogicWritesIt() {
        for bot in story.bots {
            for line in bot.openings {
                var fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
                for san in line.split(separator: " ").map(String.init) {
                    guard let move = ChessLogic.uci(fromSAN: san, in: fen), let applied = ChessLogic.apply(move, to: fen) else {
                        return XCTFail("\(bot.id): \(san) in \(line)")
                    }
                    XCTAssertEqual(applied.san, san, "\(bot.id): \(line)")
                    fen = applied.fen
                }
            }
        }
    }

    func testEveryChallengerHasLinesForEveryMomentAndRewards() {
        for bot in story.bots {
            for kind in [QuoteKind.greet, .check, .botCapture, .yourCapture, .win, .loss, .draw] {
                XCTAssertFalse(bot.quote(kind).isEmpty, "\(bot.id) \(kind)")
            }
            XCTAssertFalse(StoryReward.forBot(bot.id).isEmpty, bot.id)
        }
        XCTAssertEqual(StoryReward.all.count, 25)
        XCTAssertEqual(StoryReward.forBot("apollyon").map(\.title), [
            "The Lord of the Board title", "Dispossessed Crown for your avatar",
            "Fallen Angel skin for your avatar", "Fallen wings for your avatar",
        ])
        XCTAssertEqual(StoryReward.forBot("radomir").first?.profileField, .pieceSet)
        XCTAssertEqual(StoryReward.forBot("radomir").map(\.title), ["Rough Wooden pieces", "Rough Wooden board"])
        XCTAssertEqual(StoryReward.forBot("radomir").last?.profileField, .boardSkin)
        XCTAssertEqual(StoryReward.forBot("loche").first?.profileField, .flair)
        XCTAssertNil(StoryReward.forBot("graegan").last?.profileField)
    }

    func testEveryPortraitAndSceneIsInTheAssetCatalog() {
        for id in [story.hero.id] + ids {
            for expr in ["neutral", "smug", "shocked"] {
                XCTAssertNotNil(UIImage(named: "story-portrait-\(id)-\(expr)"), "\(id) \(expr)")
            }
        }
        for scene in Set(story.bots.map(\.scene) + [story.prologue.scene, "home"]) {
            XCTAssertNotNil(UIImage(named: "story-scene-\(scene)"), scene)
        }
    }

    // MARK: Unlocks

    func testRunsStrictlyInOrder() {
        XCTAssertNil(story.lock(ids[0], beaten: [], supporter: false))
        XCTAssertEqual(story.lock(ids[1], beaten: [], supporter: true), .previous)
        XCTAssertNil(story.lock(ids[1], beaten: [ids[0]], supporter: false))
        XCTAssertEqual(story.lock("nobody", beaten: [], supporter: true), .previous)
    }

    func testChapterTwoNeedsSupporterAndSupporterNeverSkips() {
        let ch1 = Set(ids.prefix(4))
        XCTAssertEqual(story.lock(ids[4], beaten: ch1, supporter: false), .supporter)
        XCTAssertNil(story.lock(ids[4], beaten: ch1, supporter: true))
        XCTAssertEqual(story.lock(ids[5], beaten: ch1, supporter: true), .previous)
    }

    func testNamesTheNextChallengerAndCountsOnlyStoryWins() {
        XCTAssertEqual(story.next(beaten: [])?.id, ids[0])
        XCTAssertNil(story.next(beaten: Set(ids)))
        let mixed: Set<String> = [ids[0], BotRoster.shared.bots[0].id, BotRoster.shared.bots[1].id]
        XCTAssertEqual(story.beatenCount(mixed), 1)
        XCTAssertEqual(Story.guestBots, 1)
    }

    // MARK: Apollyon's deal

    func testDealIsOfferedToASupporterPastLadyImatra() {
        let pastImatra = Set(ids.prefix(9))
        XCTAssertTrue(story.dealOffered(beaten: pastImatra, supporter: true))
        XCTAssertFalse(story.dealOffered(beaten: pastImatra, supporter: false))
        XCTAssertFalse(story.dealOffered(beaten: Set(ids.prefix(8)), supporter: true))
        XCTAssertFalse(story.dealOffered(beaten: Set(ids), supporter: true))
    }

    func testDealPaysOutAt3000PositionsSolved() {
        XCTAssertFalse(story.dealComplete(acceptedAt: nil, solved: 9999))
        XCTAssertFalse(story.dealComplete(acceptedAt: "2026-12-01", solved: 2999))
        XCTAssertTrue(story.dealComplete(acceptedAt: "2026-12-01", solved: 3000))
        let pastImatra = Set(ids.prefix(9))
        XCTAssertTrue(story.rewardsEarned(beaten: pastImatra, dealAcceptedAt: "2026-12-01", solved: 3000).contains("apollyon"))
        XCTAssertFalse(story.rewardsEarned(beaten: pastImatra, dealAcceptedAt: nil, solved: 0).contains("apollyon"))
        XCTAssertFalse(story.rewardsEarned(beaten: [BotRoster.shared.bots[0].id], dealAcceptedAt: nil, solved: 0).contains(BotRoster.shared.bots[0].id))
    }

    // MARK: Adaptive strength

    func testTargetsThePlayerPlusTheOffsetClamped() {
        XCTAssertEqual(StoryStrength.targetElo(rating: 1500, offset: -400), 1100)
        XCTAssertEqual(StoryStrength.targetElo(rating: 1500, offset: 600), 2100)
        XCTAssertEqual(StoryStrength.targetElo(rating: 500, offset: -400), StoryStrength.eloMin)
        XCTAssertEqual(StoryStrength.targetElo(rating: 2900, offset: 600), StoryStrength.eloMax)
        // Rounded half up to 10, like Math.round.
        XCTAssertEqual(StoryStrength.targetElo(rating: 1505, offset: 0), 1510)
        XCTAssertEqual(StoryStrength.targetElo(rating: 1504, offset: 0), 1500)
    }

    func testBandsSlipsNetsSharpeningThenTheVet() {
        let low = StoryStrength.engineFor(600)
        XCTAssertEqual(low.net, 1100)
        XCTAssertEqual(low.blunderRate, 0.15, accuracy: 1e-9)
        XCTAssertEqual(low.sharpnessMul, 0.55, accuracy: 1e-9)
        XCTAssertNil(low.vet)
        XCTAssertEqual(StoryStrength.engineFor(1450).net, 1400)
        XCTAssertEqual(StoryStrength.engineFor(1450).blunderRate, 0)
        XCTAssertEqual(StoryStrength.engineFor(1800).net, 1700)
        XCTAssertEqual(StoryStrength.engineFor(1800).sharpnessMul, 1.3, accuracy: 1e-9)
        XCTAssertEqual(StoryStrength.engineFor(2100).net, 1900)
        XCTAssertNil(StoryStrength.engineFor(2100).vet)
        XCTAssertEqual(StoryStrength.engineFor(2100).sharpnessMul, 1.6, accuracy: 1e-9)
        let v = StoryStrength.engineFor(2500).vet!
        XCTAssertLessThan(v.tolCp, StoryStrength.engineFor(2200).vet!.tolCp)
        XCTAssertLessThan(StoryStrength.engineFor(2900).vet!.tolCp, v.tolCp)
        XCTAssertEqual(StoryStrength.engineFor(3000).vet, StoryStrength.VetConfig(tolCp: 6, movetimeMs: 1200, multiPv: 5))
        XCTAssertEqual(StoryStrength.engineFor(2100 + 1).vet?.tolCp, 80)
    }

    func testKeepsABotsOwnSlipRateAtAnyStrength() {
        let malluk = BotStyle(sharpness: 1, blunderRate: 0.02)
        XCTAssertEqual(StoryStrength.styleAt(malluk, StoryStrength.engineFor(2300)).blunderRate, 0.02)
        XCTAssertLessThan(StoryStrength.styleAt(BotStyle(sharpness: 1.2), StoryStrength.engineFor(700)).sharpness, 1.2)
    }

    func testVetsTheBotsFavouriteAmongMovesNearTheBest() {
        let lines = [
            StoryStrength.PvLine(move: "e2e4", cp: 40),
            StoryStrength.PvLine(move: "d2d4", cp: 30),
            StoryStrength.PvLine(move: "g2g4", cp: -150),
        ]
        let dist = ["g2g4": 0.9, "d2d4": 0.1]
        XCTAssertEqual(StoryStrength.vetMove(dist, lines: lines, tolCp: 20, rand: 0.5), "d2d4")
        XCTAssertEqual(StoryStrength.vetMove(["g2g4": 1], lines: lines, tolCp: 20, rand: 0.5), "e2e4")
        XCTAssertNil(StoryStrength.vetMove(dist, lines: [], tolCp: 20, rand: 0.5))
    }

    // MARK: Player strength

    func testPrefersGamesOverTheSelfRating() {
        XCTAssertEqual(PlayerStrength.effectiveRating(fromGames: 1700, selfRating: 1200), 1700)
        XCTAssertEqual(PlayerStrength.effectiveRating(fromGames: nil, selfRating: 1200), 1200)
        XCTAssertNil(PlayerStrength.effectiveRating(fromGames: nil, selfRating: nil))
        XCTAssertEqual(PlayerStrength.selfRatings.map(\.rating), [800, 1200, 1600, 2000])
        XCTAssertEqual(PlayerStrength.normalize(1234), 1230)
        XCTAssertEqual(PlayerStrength.normalize(9000), 2800)
        XCTAssertEqual(PlayerStrength.normalize(10), 400)
    }

    func testAGuestsPickStaysOnThePhone() throws {
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "story-tests-\(UUID().uuidString)"))
        XCTAssertNil(PlayerStrength.guestRating(defaults: defaults))
        PlayerStrength.setGuestRating(1555, defaults: defaults)
        XCTAssertEqual(PlayerStrength.guestRating(defaults: defaults), 1560)
    }

    // MARK: Opening book

    func testFollowsAMatchingLineElseNothing() {
        let lines = ["e4 e5 f4 exf4", "e4 e5 d4 exd4", "d4 e5"]
        XCTAssertEqual(StoryStrength.bookMove(history: [], lines: lines, rand: 0), "e4")
        XCTAssertEqual(StoryStrength.bookMove(history: ["e4", "e5"], lines: lines, rand: 0), "f4")
        XCTAssertEqual(StoryStrength.bookMove(history: ["e4", "e5"], lines: lines, rand: 0.99), "d4")
        XCTAssertNil(StoryStrength.bookMove(history: ["e4", "c5"], lines: lines, rand: 0))
        XCTAssertNil(StoryStrength.bookMove(history: ["e4", "e5", "f4", "exf4"], lines: lines, rand: 0))
    }

    // MARK: Pathway routing

    func testNextOpponentFollowsThePathwayPlayedLast() throws {
        let city = BotRoster.shared.bots[0].id
        XCTAssertEqual(Pathways.nextOpponent(beaten: [], pathway: .lordOfTheBoard)?.id, "radomir")
        XCTAssertEqual(Pathways.nextOpponent(beaten: [], pathway: .checkhamCity)?.id, city)
        XCTAssertEqual(Pathways.nextOpponent(beaten: Set(ids), pathway: .lordOfTheBoard)?.id, city)
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "story-tests-\(UUID().uuidString)"))
        XCTAssertEqual(Pathways.last(defaults: defaults), .checkhamCity)
        Pathways.remember(.lordOfTheBoard, defaults: defaults)
        XCTAssertEqual(Pathways.last(defaults: defaults), .lordOfTheBoard)
    }

    // MARK: Text and RPC shapes

    func testStoryTextItalicisesKalethsEmphasis() {
        let runs = StoryText.runs("The people, and *things* there, are not friendly.")
        XCTAssertEqual(runs.map(\.text), ["The people, and ", "things", " there, are not friendly."])
        XCTAssertEqual(runs.map(\.emphasis), [false, true, false])
        XCTAssertEqual(StoryText.runs("No stars.").map(\.text), ["No stars."])
        XCTAssertEqual(StoryText.paragraphs("One.\n\nTwo."), ["One.", "Two."])
        XCTAssertEqual(StoryCopy.midSentence("The Graegan"), "the Graegan")
        XCTAssertEqual(StoryCopy.playsLike(1100, offset: -400), "Plays like 1100 (you −400)")
        XCTAssertEqual(StoryCopy.playsLike(nil, offset: 0), "your level")
    }

    func testDecodesStoryProgressAndTheNextChallenger() throws {
        let json = """
        {"progress":[{"bot_id":"radomir","wins":1,"losses":2,"draws":0,"beaten_at":"2026-12-03T10:00:00.000Z"}],
         "beaten":["radomir"],
         "story":{"rating":{"rating":1520,"platform":"lichess","category":"blitz","siteRating":1520},
                  "selfRating":null,"dealAcceptedAt":null,"solved":42}}
        """
        let p = try JSONDecoder().decode(BotProgress.self, from: Data(json.utf8))
        XCTAssertEqual(p.story?.rating?.rating, 1520)
        XCTAssertEqual(p.story?.solved, 42)
        XCTAssertNil(p.story?.selfRating)
        let old = try JSONDecoder().decode(BotProgress.self, from: Data(#"{"progress":[],"beaten":[]}"#.utf8))
        XCTAssertNil(old.story)
        let rec = try JSONDecoder().decode(RecordedBotGame.self, from: Data(#"{"gameId":"g","firstWin":true,"unlocked":null,"next":"loche"}"#.utf8))
        XCTAssertEqual(rec.next, "loche")
        XCTAssertNil(rec.unlocked)
    }

    // MARK: Engine

    /// A challenger opens from its book, then plays legal moves at every band (the vet included).
    func testChallengersPlayTheirBookThenLegalMovesAtEveryBand() async throws {
        let start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
        let radomir = try XCTUnwrap(story.bot("radomir"))
        let first = try await StoryEngine.chooseMove(bot: radomir, elo: 600, history: [start], sans: [])
        let firstSans = Set(radomir.openings.map { String($0.split(separator: " ")[0]) })
        let san = try XCTUnwrap(first.map { ChessLogic.san($0, in: start) })
        XCTAssertTrue(firstSans.contains(san), san)
        // Off every line: Maia (and above 2100 Stockfish) take over.
        let afterNh3 = "rnbqkbnr/pppppppp/8/8/8/7N/PPPPPPPP/RNBQKB1R b KQkq - 1 1"
        let offBook = "rnbqkbnr/pppp1ppp/8/4p3/8/7N/PPPPPPPP/RNBQKB1R w KQkq - 0 2"
        let apollyon = try XCTUnwrap(story.bot("apollyon"))
        for elo in [700, 1500, 2000, 2600] {
            let move = try await StoryEngine.chooseMove(bot: apollyon, elo: elo, history: [start, afterNh3, offBook], sans: ["Nh3", "e5"])
            let uci = try XCTUnwrap(move, "no move at \(elo)")
            XCTAssertTrue(ChessLogic.legalMoves(offBook).contains(uci), "\(uci) at \(elo)")
        }
    }
}
