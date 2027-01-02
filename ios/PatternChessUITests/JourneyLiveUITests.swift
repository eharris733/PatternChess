import XCTest

/// The knight's journey against a local backend, signed in as a test account
/// with due blunders and no gear yet: the tour and the free first jump, the
/// armory, estates, a drill that pays, and the Richest board. Screenshots go
/// to `PC_SHOT_DIR`; same environment as EndgamesLiveUITests.
final class JourneyLiveUITests: XCTestCase {
    private var app: XCUIApplication!
    private var env: [String: String] { ProcessInfo.processInfo.environment }

    private func launch(_ extra: [String: String] = [:]) throws {
        continueAfterFailure = false
        try XCTSkipIf(env["PC_DEV_EMAIL"] == nil, "needs a local backend and a test account")
        app = XCUIApplication()
        for key in ["PC_API_BASE_URL", "PC_DEV_EMAIL", "PC_DEV_PASSWORD", "PC_DEBUG_THEME"] {
            if let v = env[key] { app.launchEnvironment[key] = v }
        }
        app.launchEnvironment["PC_RESET_SESSION"] = "1"
        app.launchEnvironment["PC_SKIP_TOURS"] = "1"
        if let look = env["PC_APPEARANCE"] { app.launchArguments = ["-pc:appearance", look] }
        app.launchEnvironment.merge(extra) { _, new in new }
        app.launch()
        let notNow = XCUIApplication(bundleIdentifier: "com.apple.springboard").buttons["Not Now"]
        if notNow.waitForExistence(timeout: 6) { notNow.tap() }
    }

    private func shot(_ name: String) {
        guard let dir = env["PC_SHOT_DIR"] else { return }
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: dir).appendingPathComponent("\(name).png"))
    }

    private func el(_ id: String) -> XCUIElement { app.descendants(matching: .any)[id].firstMatch }

    private func waitFor(_ e: XCUIElement, _ timeout: TimeInterval = 30, file: StaticString = #filePath, line: UInt = #line) {
        if !e.waitForExistence(timeout: timeout) { shot("failed") }
        XCTAssertTrue(e.exists, "missing \(e)", file: file, line: line)
    }

    private func reach(_ e: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        for _ in 0..<12 where !(e.exists && e.isHittable) { app.swipeUp(velocity: .slow) }
        XCTAssertTrue(e.exists && e.isHittable, "can't reach \(e)", file: file, line: line)
    }

    func test1TourFirstJumpAndArmory() throws {
        try launch(["PC_DEBUG_SHEET": "journey"])
        if el("backpay-ok").waitForExistence(timeout: 4) { shot("00-backpay"); el("backpay-ok").tap() }
        waitFor(el("journey-tour"))
        shot("01-tour-knight")
        el("journey-tour-next").tap()
        sleep(1)
        shot("02-tour-squares")
        el("journey-tour-next").tap()
        waitFor(el("journey-tour-jump"))
        shot("03-tour-jump")
        // The Cudgel: gear, so the tour goes on to the armory.
        let jump = el("jump-d2")
        reach(jump)
        shot("04-rows")
        jump.tap()
        waitFor(el("journey-reveal"))
        sleep(1)
        shot("05-reveal")
        for id in ["reveal-equip", "reveal-collect", "reveal-gate"] where el(id).exists { el(id).tap(); break }
        sleep(2)
        shot("06-tour-armory-card")
        waitFor(el("journey-tour-open-armory"))
        do {
            reach(el("journey-tour-open-armory"))
            el("journey-tour-open-armory").tap()
            waitFor(el("journey-tour"))
            sleep(1)
            shot("06b-tour-gear")
            el("journey-tour-next").tap()
        }
        waitFor(el("journey-tour"))
        sleep(1)
        shot("07-tour-train")
        el("journey-tour-next").tap()
        app.swipeDown(velocity: .fast)
        app.swipeDown(velocity: .fast)
        app.buttons["Armory"].firstMatch.tap()
        waitFor(el("armory"))
        shot("08-armory")
        app.swipeUp()
        sleep(1)
        shot("09-armory-more")
        app.swipeDown(velocity: .fast)
        app.swipeDown(velocity: .fast)
        app.buttons["Estates"].firstMatch.tap()
        waitFor(el("estates"))
        shot("10-estates")
    }

    func test2TodayAccountAndLeaderboard() throws {
        try launch()
        if el("backpay-ok").waitForExistence(timeout: 12) { shot("20-backpay"); el("backpay-ok").tap() }
        waitFor(el("gold-chip"))
        sleep(2)
        shot("21-today")
        waitFor(el("knight-hero"))
        reach(el("trophy-case"))
        shot("22-trophy-case")
        app.swipeUp()
        sleep(1)
        shot("22b-more")
        for _ in 0..<5 { app.swipeDown(velocity: .fast) }
        el("knight-hero-journey").tap()
        waitFor(el("journey-board"))
        sleep(1)
        shot("23-map")
        el("journey-close").tap()
        sleep(1)
        app.swipeDown(velocity: .fast)
        app.swipeDown(velocity: .fast)
        sleep(1)
        waitFor(el("account-button"))
        el("account-button").tap()
        waitFor(el("knight-rank"))
        sleep(1)
        shot("24-account")
        el("account-avatar").tap()
        sleep(1)
        shot("25-builder")
    }

    func test3DrillPaysGold() throws {
        try launch()
        if el("backpay-ok").waitForExistence(timeout: 12) { el("backpay-ok").tap() }
        waitFor(el("plan-step-train"))
        el("plan-step-train").tap()
        let board = el("drill-board")
        waitFor(board)
        // The seeded back-rank mates, by placement.
        let answers = ["3R2K1": "d1d8", "4R1K1": "e1e8", "2R4K": "c1c8", "K5R1": "g1g8"]
        for n in 1...4 {
            sleep(2)
            for b in app.buttons.allElementsBoundByIndex where b.identifier.hasSuffix("-skip") && b.isHittable { b.tap(); sleep(1) }
            let placement = ((board.value as? String) ?? "").split(separator: " ").first.map(String.init) ?? ""
            guard let uci = answers[placement.split(separator: "/").last.map(String.init) ?? ""] else { shot("failed"); return XCTFail("unknown board \(placement)") }
            let c = Array(uci)
            for sq in [String(c[0...1]), String(c[2...3])] {
                let q = Array(sq), file = Int(q[0].asciiValue!) - 97, rank = Int(String(q[1]))!
                board.coordinate(withNormalizedOffset: CGVector(dx: (Double(file) + 0.5) / 8, dy: (Double(8 - rank) + 0.5) / 8)).tap()
            }
            if n == 1 { _ = el("gold-pop").waitForExistence(timeout: 3); shot("31-gold-pop") }
            waitFor(el("drill-next"))
            el("drill-next").tap()
        }
        waitFor(el("gold-tally-total"))
        sleep(2)
        shot("32-tally")
        app.swipeUp()
        sleep(1)
        shot("33-tally-more")
    }

    func test4RichestBoard() throws {
        try launch(["PC_DEBUG_TAB": "insights"])
        waitFor(app.buttons["Leaderboard"].firstMatch)
        app.buttons["Leaderboard"].firstMatch.tap()
        waitFor(app.buttons["Richest"])
        app.buttons["Richest"].tap()
        sleep(3)
        shot("40-richest")
    }

    /// With gear, gold and a claimed square: the armory's detail card, an
    /// upgrade, a paid jump, and a Baron square that leads to the paywall.
    func test5GearPaidJumpAndBaronSquare() throws {
        try launch(["PC_DEBUG_SHEET": "journey", "PC_DEBUG_JOURNEY": "armory"])
        waitFor(el("armory"))
        sleep(1)
        shot("50-armory")
        reach(el("armory-item-patched-tunic"))
        el("armory-item-patched-tunic").tap()
        reach(el("armory-equip"))
        shot("51-detail")
        el("armory-equip").tap()
        waitFor(el("armory-take-off"))
        reach(el("armory-upgrade"))
        let before = el("journey-gold").label
        el("armory-upgrade").tap()
        sleep(2)
        XCTAssertNotEqual(el("journey-gold").label, before)
        shot("52-upgraded")
        app.swipeDown(velocity: .fast)
        app.swipeDown(velocity: .fast)
        app.buttons["Map"].firstMatch.tap()
        waitFor(el("journey-board"))
        el("sq-a5").tap()
        waitFor(el("journey-crown"))
        sleep(1)
        shot("53-crown")
        el("crown-become").tap()
        sleep(3)
        shot("54-paywall")
    }

    func test6PaidJump() throws {
        try launch(["PC_DEBUG_SHEET": "journey"])
        let jump = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'jump-'")).firstMatch
        waitFor(jump)
        reach(jump)
        jump.tap()
        waitFor(el("jump-confirm-go"))
        sleep(1)
        shot("59-confirm")
        el("jump-confirm-go").tap()
        waitFor(el("journey-reveal"))
        sleep(1)
        shot("60-reveal-item")
        let equip = el("reveal-equip")
        if equip.exists { equip.tap() } else { el("reveal-collect").tap() }
        sleep(2)
        shot("61-after")
        XCTAssertFalse(el("journey-error").exists)
        // It asked once: the next jump goes straight through.
        reach(jump)
        jump.tap()
        waitFor(el("journey-reveal"))
        XCTAssertFalse(el("jump-confirm-go").exists)
    }

    func test7RankUp() throws {
        try XCTSkipIf(env["PC_RANK_UID"] == nil)
        app = nil
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchArguments = ["-pc:rank-seen:\(env["PC_RANK_UID"]!)", "3"]
        for key in ["PC_API_BASE_URL", "PC_DEV_EMAIL", "PC_DEV_PASSWORD"] { app.launchEnvironment[key] = env[key] }
        app.launchEnvironment["PC_RESET_SESSION"] = "1"
        app.launch()
        waitFor(el("rank-up"))
        sleep(1)
        shot("70-rank-up")
        el("rank-up-continue").tap()
    }

    /// A server without the journey (production until it ships): nothing of it
    /// shows, and a drill still saves and finishes.
    func test8ServerWithoutTheJourney() throws {
        try launch()
        waitFor(el("account-button"))
        sleep(4)
        XCTAssertFalse(el("gold-chip").exists)
        XCTAssertFalse(el("knight-hero").exists)
        XCTAssertFalse(el("trophy-case").exists)
        shot("80-today-old-server")
        el("account-button").tap()
        waitFor(el("rank-badge"))
        shot("81-account-old-server")
    }

    /// Gold buys a theme, which is worn at once; one it can't cover says how far off it is.
    func test9BuyAThemeAndPieces() throws {
        try launch(["PC_DEBUG_ACCOUNT_SCROLL": "Look"])
        waitFor(el("account-button"))
        sleep(3)
        el("account-button").tap()
        let slate = el("theme-slate")
        waitFor(slate)
        reach(slate)
        sleep(1)
        shot("90-look")
        slate.tap()
        sleep(2)
        shot("91-buy")
        waitFor(el("buy-look"))
        sleep(1)
        shot("91-buy")
        el("buy-confirm").tap()
        sleep(4)
        shot("92-worn")
        XCTAssertTrue(slate.waitForExistence(timeout: 10))
        let worn = NSPredicate(format: "label CONTAINS 'selected'")
        expectation(for: worn, evaluatedWith: slate)
        waitForExpectations(timeout: 15)
        sleep(1)
        shot("92-worn")
        // 2,000 - 400 = 1,600 left; every piece set is covered, so spend down to one that isn't.
        for set in ["rhosgfx", "celtic"] {
            buyPieces(set)
        }
        // 450 left: Spatial costs 900.
        reachPieces("spatial")
        el("pieces-spatial").tap()
        waitFor(el("buy-baron"))
        XCTAssertEqual(el("buy-balance").label, "You have 450. 450 more to go.")
        sleep(1)
        shot("93-short")
    }

    private func reachPieces(_ set: String) {
        let e = el("pieces-\(set)")
        for _ in 0..<8 where !e.isHittable {
            let y = app.scrollViews.containing(.any, identifier: "pieces-\(set)").allElementsBoundByIndex.last!
            y.swipeLeft(velocity: .slow)
        }
        if !e.isHittable { shot("failed-pieces") }
        XCTAssertTrue(e.isHittable, set)
    }

    private func buyPieces(_ set: String) {
        reachPieces(set)
        el("pieces-\(set)").tap()
        waitFor(el("buy-confirm"))
        el("buy-confirm").tap()
        expectation(for: NSPredicate(format: "label CONTAINS 'selected'"), evaluatedWith: el("pieces-\(set)"))
        waitForExpectations(timeout: 15)
    }

    /// The newer faces: pick some, save, and they are still there on a fresh launch.
    func testANewFace() throws {
        try launch(["PC_DEBUG_ACCOUNT_SUB": "avatar"])
        waitFor(el("account-button"))
        sleep(3)
        el("account-button").tap()
        for (part, option) in [("skin", "orc"), ("hair", "braid"), ("hairColor", "teal"), ("facialHair", "beard"), ("cheeks", "freckles")] {
            waitFor(el("avatar-part-\(part)"))
            reach(el("avatar-part-\(part)"))
            el("avatar-part-\(part)").tap()
            reach(el("avatar-option-\(part)-\(option)"))
            if part == "hair" { shot("95-hair") }
            el("avatar-option-\(part)-\(option)").tap()
        }
        XCTAssertTrue(el("avatar-save").isHittable)
        shot("96-face")
        el("avatar-save").tap()
        sleep(3)
        XCTAssertEqual(el("avatar-save").label.lowercased(), "avatar saved")
        try launch()
        waitFor(el("account-button"))
        sleep(4)
        shot("97-today-face")
    }

    /// Today's first visit: three steps, then it stays away. Then collecting, and what gold is.
    func testCTodayTourCollectAndExplainer() throws {
        try launch(["PC_SKIP_TOURS": "0"])
        if el("backpay-ok").waitForExistence(timeout: 12) { el("backpay-ok").tap() }
        for n in 1...3 {
            waitFor(el("dash-tour"))
            sleep(1)
            shot("a\(n)-today-tour")
            el("dash-tour-next").tap()
        }
        sleep(1)
        XCTAssertFalse(el("dash-tour").exists)
        for _ in 0..<5 { app.swipeDown(velocity: .fast) }
        sleep(1)
        shot("a4-today")
        let collect = el("notice-achievements-go")
        if collect.exists {
            reach(collect)
            shot("a5-notices")
            collect.tap()
            waitFor(el("achievement-gold-toast"))
            shot("a6-collected")
            XCTAssertFalse(collect.waitForExistence(timeout: 2))
        }
        for _ in 0..<5 { app.swipeDown(velocity: .fast) }
        sleep(7)
        el("gold-chip").tap()
        waitFor(el("gold-explainer-ok"))
        sleep(1)
        shot("a7-explainer")
        el("gold-explainer-ok").tap()
        sleep(1)
        el("gold-chip").tap()
        waitFor(el("armory"))
    }

    /// Play: the campaign door, the tactics stop, its drill, the duel it leads to, and paid help.
    func testDCampaignStopAndDuel() throws {
        try launch(["PC_DEBUG_TAB": "play"])
        waitFor(el("pathway-lord-of-the-board"))
        sleep(2)
        shot("b1-door")
        XCTAssertFalse(el("pathway-checkham-city").exists)
        el("pathway-lord-of-the-board").tap()
        waitFor(el("story-hero"))
        let start = el("campaign-stop-start")
        reach(start)
        sleep(1)
        shot("b2-stop")
        start.tap()
        solveStop()
        waitFor(el("complete-duel"))
        sleep(1)
        shot("b3-to-duel")
        el("complete-duel").tap()
        waitFor(el("story-intro-text"))
        sleep(1)
        shot("b4-intro")
        if !el("story-start").exists { app.buttons["1400"].firstMatch.tap() }
        waitFor(el("story-start"))
        el("story-start").tap()
        let duel = el("story-board")
        waitFor(duel)
        sleep(2)
        shot("b5-duel")
        waitFor(el("story-hint"))
        el("story-hint").tap()
        sleep(3)
        shot("b6-hint")
        XCTAssertTrue(el("story-hint").label.hasPrefix("Hint shown"), el("story-hint").label)
        move(duel, "e2e4")
        let back = el("story-takeback")
        expectation(for: NSPredicate(format: "isEnabled == true"), evaluatedWith: back)
        waitForExpectations(timeout: 40)
        sleep(1)
        shot("b7-after-move")
        back.tap()
        sleep(3)
        shot("b8-taken-back")
        XCTAssertFalse(back.isEnabled)
        el("story-draw").tap(); sleep(1); el("story-draw").tap(); sleep(1)
        shot("b9-draw-refused")
    }

    private func solveStop() {
        let board = el("drill-board")
        waitFor(board)
        let answers = ["3R2K1": "d1d8", "4R1K1": "e1e8", "2R4K": "c1c8", "K5R1": "g1g8"]
        for _ in 1...3 {
            sleep(2)
            for b in app.buttons.allElementsBoundByIndex where b.identifier.hasSuffix("-skip") && b.isHittable { b.tap(); sleep(1) }
            let placement = ((board.value as? String) ?? "").split(separator: " ").first.map(String.init) ?? ""
            guard let uci = answers[placement.split(separator: "/").last.map(String.init) ?? ""] else { shot("failed"); return XCTFail("unknown board \(placement)") }
            move(board, uci)
            waitFor(el("drill-next"))
            el("drill-next").tap()
        }
    }

    private func move(_ board: XCUIElement, _ uci: String) {
        let c = Array(uci)
        for sq in [String(c[0...1]), String(c[2...3])] {
            let q = Array(sq), file = Int(q[0].asciiValue!) - 97, rank = Int(String(q[1]))!
            board.coordinate(withNormalizedOffset: CGVector(dx: (Double(file) + 0.5) / 8, dy: (Double(8 - rank) + 0.5) / 8)).tap()
        }
    }

    /// The Games tab as the castle's records.
    func testEVault() throws {
        try launch(["PC_DEBUG_TAB": "games"])
        waitFor(el("vault-header"))
        waitFor(el("game-row"))
        sleep(1)
        shot("c1-vault")
    }

    /// Production before the new server code: the knight leads Today, with nothing
    /// to collect and no paid help in a duel.
    func testFServerWithoutCollectingOrHelp() throws {
        try launch()
        waitFor(el("knight-hero"))
        sleep(4)
        XCTAssertFalse(el("notice-achievements-go").exists)
        shot("d1-today")
        try launch(["PC_DEBUG_TAB": "play"])
        waitFor(el("pathway-lord-of-the-board"))
        el("pathway-lord-of-the-board").tap()
        waitFor(el("story-hero"))
        reach(el("campaign-stop-start"))
        shot("d2-stop")
        el("campaign-stop-start").tap()
        solveStop()
        waitFor(el("complete-duel"))
        el("complete-duel").tap()
        waitFor(el("story-start"))
        el("story-start").tap()
        waitFor(el("story-board"))
        sleep(2)
        XCTAssertFalse(el("story-hint").exists)
        XCTAssertFalse(el("story-takeback").exists)
        shot("d3-duel")
    }

    /// A server without the shop: no prices, no newer faces.
    func testBNoShopNoNewFaces() throws {
        try launch(["PC_DEBUG_ACCOUNT_SUB": "avatar"])
        waitFor(el("account-button"))
        sleep(3)
        el("account-button").tap()
        waitFor(el("avatar-part-skin"))
        XCTAssertFalse(el("avatar-part-facialHair").exists)
        el("avatar-part-skin").tap()
        waitFor(el("avatar-option-skin-s1"))
        XCTAssertFalse(el("avatar-option-skin-orc").exists)
        shot("98-old-builder")
    }
}
