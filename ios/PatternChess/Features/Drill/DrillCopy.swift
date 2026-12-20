import Foundation

/// The drill's words and small pure rules, ported from the web's
/// DrillPanel.tsx (`costPhrase`, `numberedSan`, `drillPosition`),
/// TrainingCompleteScreen.tsx (the session-end copy), OpeningVerdictPanel.tsx
/// and src/lib/drillWalkthrough.ts. English copy is verbatim from
/// src/i18n/en.json.
enum DrillCopy {
    /// `DRILL_TRIES` (trainingStore): misses on one position before the answer shows.
    static let tries = 3

    // MARK: Panel

    /// The session's name (`train.bar.*`): "Today's blunders" while it's the plan's, "Missed ones" when a miss is back.
    static func title(opening: Bool, today: Bool, returning: Bool) -> String {
        if returning { return "Missed ones" }
        if today { return opening ? "Today's openings" : "Today's blunders" }
        return opening ? "Openings" : "Blunders"
    }

    /// `train.bar.left`.
    static func left(_ n: Int) -> String { "\(n) left" }

    /// "In your game you played Qe6. Find a better move."
    static func yourGame(san: String) -> String { "In your game you played \(san). Find a better move." }

    /// "In 3 games you played 4…h6 here."
    static func openingYouPlayed(san: String, games: Int) -> String {
        games <= 1 ? "In your game you played \(san) here." : "In \(games) games you played \(san) here."
    }

    static let findBook = "Find the book move."

    /// `gameSourceLine`: "From your blitz game against magnus, Dec 3." Nil without an opponent's name.
    static func source(opponent: String?, playedAt: Date?, timeControl: String?, now: Date = Date()) -> String? {
        guard let name = opponent?.trimmingCharacters(in: .whitespaces), !name.isEmpty, name != "?" else { return nil }
        let kind = TimeControlCategory.of(timeControl).map { $0.rawValue + " game" } ?? "game"
        let when = playedAt.map { ", " + gameDate($0, now: now) } ?? ""
        return "From your \(kind) against \(name)\(when)."
    }

    /// "Dec 3", with the year when it isn't this one.
    static func gameDate(_ d: Date, now: Date = Date()) -> String {
        Calendar.current.isDate(d, equalTo: now, toGranularity: .year)
            ? d.formatted(.dateTime.month(.abbreviated).day())
            : d.formatted(.dateTime.month(.abbreviated).day().year())
    }

    // MARK: Mastery boxes (MasteryBoxes.tsx)

    /// "2/4 mastery".
    static func mastery(_ cycle: Int) -> String {
        let total = SpacedRepetition.ladderLength
        return "\(min(total, max(0, cycle)))/\(total) mastery"
    }

    /// `sr.comesBack`: "Comes back tomorrow" / "Comes back in 3 days".
    static func comesBack(_ next: Date?, now: Date = Date()) -> String {
        let days = next.map { max(1, Int(($0.timeIntervalSince(now) / 86_400).rounded())) } ?? 1
        return days == 1 ? "Comes back tomorrow" : "Comes back in \(days) days"
    }

    static func sideToPlay(_ side: BoardSide) -> String { side == .white ? "White to play" : "Black to play" }

    /// "Move 2 of 3" in a multi-move line.
    static func moveOf(at: Int, total: Int) -> String { "Move \(at) of \(total)" }

    static let notBook = "Not book"
    static let best = "Best move"
    static let good = "Good move"
    static let answer = "The answer"
    static let playIt = "Play it on the board."
    static let lineBest = "Best line"
    static let lineGame = "Your game"
    static let calculating = "Calculating…"

    /// "Your move: Nf3" beside the engine swing.
    static func yourMove(san: String) -> String { "Your move: \(san)" }

    /// "Solved before it was due" (`sr.practiced`).
    static func practiced(_ due: Date) -> String {
        "Practice. Mastery moves when it's due on \(due.formatted(.dateTime.month(.abbreviated).day()))."
    }

    /// `numberedSan`: "4…h6" / "12.Nf3", a move with its number from the position it was played in.
    static func numberedSan(fen: String, uci: String) -> String? {
        guard let m = UCIMove(uci), let a = ChessLogic.apply(m, to: fen) else { return nil }
        let n = ChessLogic.moveNumber(fen)
        return ChessLogic.sideToMove(fen) == .black ? "\(n)…\(a.san)" : "\(n).\(a.san)"
    }

    // MARK: Session

    /// One segment per position: solved first try, missed, the one on the board, or still to come.
    enum Segment: Equatable { case solved, missed, current, pending }

    static func segments(results: [Bool], total: Int, current: Bool) -> [Segment] {
        let n = max(total, results.count)
        return (0..<n).map { i in
            if i < results.count { return results[i] ? .solved : .missed }
            return current && i == results.count ? .current : .pending
        }
    }

    // MARK: Session end (TrainingCompleteScreen)

    /// "12 positions trained", "French Defense: 5 positions trained", or with
    /// nothing tried the limit that stopped it or "Session done".
    static func headline(opening: String?, attempted: Int, limited: QuotaKind?) -> String {
        if attempted == 0 { return limited.map(limitTitle) ?? "Session done" }
        let trained = attempted == 1 ? "1 position trained" : "\(attempted) positions trained"
        return opening.map { "\($0): \(trained)" } ?? trained
    }

    /// `limit.title.*`.
    static func limitTitle(_ kind: QuotaKind) -> String {
        switch kind {
        case .positions: "Today's blunders: done"
        case .openings: "Today's opening reviews: done"
        case .endgames: "Today's endgames: done"
        }
    }

    /// "8 right on the first try. 5 moved up a box. 2 come back tomorrow."
    static func progress(correct: Int, missed: Int, boxesUp: Int) -> String? {
        let parts = [
            missed > 0 && correct > 0 ? "\(correct) right on the first try." : nil,
            boxesUp > 0 ? "\(boxesUp) moved up a box." : nil,
            missed > 0 ? (missed == 1 ? "1 comes back tomorrow." : "\(missed) come back tomorrow.") : nil,
        ].compactMap { $0 }
        return parts.isEmpty ? nil : parts.joined(separator: " ")
    }

    static func masteredToday(_ n: Int) -> String { "\(n) mastered today" }

    /// `limit.body.*`.
    static func limitBody(_ kind: QuotaKind, count: Int) -> String {
        switch kind {
        case .positions: "You fixed your \(count == 1 ? "1 blunder" : "\(count) blunders") for today."
        case .openings: "You reviewed your \(count == 1 ? "1 opening" : "\(count) openings") for today."
        case .endgames: "You played your \(count == 1 ? "1 endgame" : "\(count) endgames") for today."
        }
    }

    /// The main button of a blunders session: "8 more blunders", or "Keep going" with none due.
    static func moreButton(left: Int) -> String {
        left == 0 ? keepGoing : left == 1 ? "1 more blunder" : "\(left) more blunders"
    }

    static let keepGoing = "Keep going"
    static let chooseOpening = "Choose another opening"
    static let whichOpening = "Which opening?"
    static let justPlayed = "Just played"

    /// "Day 4 in the books."
    static func streakDay(_ days: Int) -> String { "Day \(days) in the books." }

    static let planDone = "Today's workout: done"
    static let backToToday = "Back to Today"
}

/// The first drill after onboarding shows a few tips (DrillWalkthrough.tsx):
/// whose game, what to find, the tries and the mastery boxes. Onboarding marks
/// it pending; the walkthrough clears it once shown, so it appears once per device.
enum DrillWalkthrough {
    static let key = "pc:drill-walkthrough"

    /// `played` only for players who chose to see the game move while solving.
    enum Tip: Equatable { case game, played, find, tries, mastery }

    static func tips(reveal: Bool) -> [Tip] {
        reveal ? [.game, .played, .find, .tries, .mastery] : [.game, .find, .tries, .mastery]
    }

    static func markPending(_ defaults: UserDefaults = .standard) { defaults.set("pending", forKey: key) }
    static func pending(_ defaults: UserDefaults = .standard) -> Bool { defaults.string(forKey: key) == "pending" }
    static func finish(_ defaults: UserDefaults = .standard) { defaults.set("done", forKey: key) }

    static func text(_ tip: Tip, opponent: String?, playedSan: String, side: BoardSide) -> String {
        switch tip {
        case .game:
            if let opponent, !opponent.isEmpty { return "This position is from your game against \(opponent)." }
            return "This position is from one of your games."
        case .played: return "You played \(playedSan) here. It was a blunder."
        case .find: return side == .white ? "Find a better move for White." : "Find a better move for Black."
        case .tries:
            return "You get three tries. After the third miss we show you the answer, and the position comes back before the session ends."
        case .mastery:
            return "These boxes track mastery. Solve a position on the first try and one fills. Miss it and they empty. Four filled boxes and it's mastered."
        }
    }
}

/// "Openings work like blunders, except any good book move counts." Once per
/// device, on the first opening drill (OpeningDrillTip.tsx).
enum OpeningDrillTip {
    static let key = "pc:opening-drill-tip"
    static let text = "Openings work like blunders, except any good book move counts."

    static func pending(_ defaults: UserDefaults = .standard) -> Bool { defaults.string(forKey: key) != "done" }
    static func finish(_ defaults: UserDefaults = .standard) { defaults.set("done", forKey: key) }
}

/// An answered opening drill: what the move is (OpeningVerdictPanel.tsx,
/// `openingVerdictFor` in trainingStore).
struct OpeningVerdict: Equatable {
    enum Kind: Equatable { case book, best, sound }
    var kind: Kind
    var uci: String
    var san: String

    var label: String {
        switch kind {
        case .book: "Book move"
        case .best: "Engine's top move"
        case .sound: "Good move"
        }
    }

    /// "e6 · Book move".
    var headline: String { "\(san) · \(label)" }

    static func make(for item: BlunderRow, uci: String, san: String) -> OpeningVerdict {
        let theory = item.drillData?.theoryMoves ?? []
        let hit = theory.first { DrillLine.sameUci($0.uci, uci) }
        // Engine-sourced drills list engine candidates too; only moves strong
        // players actually chose count as book.
        let isBook = hit != nil && (item.drillData?.source == "book" || (hit?.games ?? 0) > 0)
        let engineTop = theory.first { $0.engineBest == true }?.uci ?? item.correctMoves?.first?.move
        let isBest = hit?.engineBest == true || engineTop.map { DrillLine.sameUci($0, uci) } ?? false
        return OpeningVerdict(kind: isBook ? .book : isBest ? .best : .sound, uci: uci, san: san)
    }
}

/// `bookPlayersLabel` / `playersHeading` (src/chess/bookFormat.ts, TheoryMovesLine.tsx).
enum BookCopy {
    static func playersHeading(tier: String?) -> String {
        switch tier {
        case "otb": "Players rated 2200+ (OTB) play"
        case "elite": "Players rated 2300+ on Lichess play"
        default: "Strong players play"
        }
    }
}

/// A drill position as a public /p?d= link (src/services/puzzleShareService.ts):
/// base64url JSON, no database behind it.
enum PuzzleShare {
    static func url(for item: BlunderRow, players: String? = nil, referralCode: String? = nil) -> URL? {
        var payload: [String: Any] = [
            "v": 1,
            "fen": item.fen,
            "pm": item.playedMove,
            "cm": (item.correctMoves ?? []).prefix(5).map { ["m": $0.move, "e": Int(($0.eval ?? 0).rounded())] as [String: Any] },
            "eb": item.evalBefore ?? 0,
            "ea": item.evalAfter ?? 0,
            "stm": item.sideToMove == "black" ? "black" : "white",
        ]
        if let players, !players.isEmpty { payload["lbl"] = players }
        guard let data = try? JSONSerialization.data(withJSONObject: payload, options: [.sortedKeys]) else { return nil }
        let d = data.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
        var s = APIConfig.siteURL.absoluteString + "/p?d=" + d
        if let referralCode, !referralCode.isEmpty { s += "&ref=" + referralCode }
        return URL(string: s)
    }

    /// `lichessAnalysisUrl`: the position on Lichess's analysis board, from the player's side.
    static func lichessAnalysis(fen: String, side: BoardSide) -> URL? {
        URL(string: "https://lichess.org/analysis/standard/\(fen.replacingOccurrences(of: " ", with: "_"))?color=\(side.rawValue)")
    }
}
