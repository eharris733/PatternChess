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

    /// "Blunders · 4 of 10" / "Openings · 2 of 3".
    static func counter(opening: Bool, at: Int, total: Int) -> String {
        "\(opening ? "Openings" : "Blunders") · \(max(1, at)) of \(max(1, total))"
    }

    /// "In your game you played Qe6. Find a better move."
    static func yourGame(san: String) -> String { "In your game you played \(san). Find a better move." }

    /// Opening drills: "In 3 games you played 4…h6 here. Find the move strong players play."
    static func openingYouPlayed(san: String, games: Int) -> String {
        let played = games <= 1 ? "In your game you played \(san) here." : "In \(games) games you played \(san) here."
        return played + " Find the move strong players play."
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

    /// "Your game: Qe6 · Blunder · like losing a rook".
    static func yourGameLine(san: String, classification: MoveClassification, cost: String?) -> String {
        ["Your game: \(san)", classification.label, cost].compactMap { $0 }.joined(separator: " · ")
    }

    /// "Solved before it was due" (`sr.practiced`).
    static func practiced(_ due: Date) -> String {
        "Practice. Mastery moves when it's due on \(due.formatted(.dateTime.month(.abbreviated).day()))."
    }

    // MARK: What a move cost

    /// `mateInPhrase`: "mate in 2" / "a forced mate".
    static func mateIn(_ moves: Int?) -> String { moves.map { "mate in \($0)" } ?? "a forced mate" }

    /// `costPhrase`: "missed mate in 1", "allows mate in 2", "like losing a
    /// rook". Nil when the move cost less than a pawn.
    static func costPhrase(evalBefore: Int, evalAfter: Int) -> String? {
        switch WinningChances.moveCost(evalBefore: evalBefore, evalAfter: evalAfter) {
        case .allowsMate(let n): return "allows \(mateIn(n))"
        case .missedMate(let n): return "missed \(mateIn(n))"
        case .cp(let cp):
            if cp >= 800 { return "like losing a queen" }
            if cp >= 450 { return "like losing a rook" }
            if cp >= 250 { return "like losing a piece" }
            if cp >= 80 { return "like losing a pawn" }
            return nil
        }
    }

    /// The game move's classification and cost, from the row's stored evals.
    static func gameCost(_ item: BlunderRow) -> (classification: MoveClassification, cost: String?)? {
        guard let before = item.evalBefore, let after = item.evalAfter else { return nil }
        let lost = WinningChances.winningChancesLost(evalBefore: Double(before), evalAfter: Double(after))
        return (WinningChances.classify(lost), costPhrase(evalBefore: before, evalAfter: after))
    }

    /// `numberedSan`: "4…h6" / "12.Nf3", a move with its number from the position it was played in.
    static func numberedSan(fen: String, uci: String) -> String? {
        guard let m = UCIMove(uci), let a = ChessLogic.apply(m, to: fen) else { return nil }
        let n = ChessLogic.moveNumber(fen)
        return ChessLogic.sideToMove(fen) == .black ? "\(n)…\(a.san)" : "\(n).\(a.san)"
    }

    // MARK: Session

    /// `drillPosition`: the 1-based number of the position on the board, and
    /// whether its first try is still to come (the gold segment).
    static func position(logCount: Int, currentFresh: Bool) -> (at: Int, fresh: Bool) {
        (logCount + (currentFresh ? 1 : 0), currentFresh)
    }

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

    enum SessionKind: Equatable { case blunders, openings }

    /// The headline: the daily limit when it stopped the session, else
    /// "Blunders: 8 of 10 first try" / "Openings: 2 of 3 first try", or
    /// "Session done" with nothing tried.
    static func headline(kind: SessionKind, correct: Int, attempted: Int, capped: QuotaKind?) -> String {
        if let capped { return limitTitle(capped) }
        if attempted == 0 { return "Session done" }
        switch kind {
        case .blunders: return "Blunders: \(correct) of \(attempted) first try"
        case .openings: return "Openings: \(correct) of \(attempted) first try"
        }
    }

    /// `limit.title.*`.
    static func limitTitle(_ kind: QuotaKind) -> String {
        switch kind {
        case .positions: "Today's blunders: done"
        case .openings: "Today's opening reviews: done"
        case .endgames: "Today's endgames: done"
        }
    }

    /// "The 2 you missed come back tomorrow." (nil when nothing was missed).
    static func missedBack(_ results: [Bool]) -> String? {
        let missed = results.filter { !$0 }.count
        if missed == 0 { return nil }
        return missed == 1 ? "The one you missed comes back tomorrow." : "The \(missed) you missed come back tomorrow."
    }

    /// The main button: "10 more blunders" / "More openings".
    static func moreButton(kind: SessionKind, positionsPerDay: Int) -> String {
        switch kind {
        case .openings: return "More openings"
        case .blunders: return positionsPerDay == 1 ? "1 more blunder" : "\(positionsPerDay) more blunders"
        }
    }

    /// "Day 4 in the books."
    static func streakDay(_ days: Int) -> String { "Day \(days) in the books." }

    static let planDone = "Today's plan: done"
    static let backToToday = "Back to Today"
    static let nextInPlan = "Next in today's plan"
}

/// The first drill after onboarding shows three tips (src/lib/drillWalkthrough.ts).
/// Onboarding marks it pending; the walkthrough clears it once shown, so it
/// appears once per device.
enum DrillWalkthrough {
    static let key = "pc:drill-walkthrough"
    static let steps = 3

    static func markPending(_ defaults: UserDefaults = .standard) { defaults.set("pending", forKey: key) }
    static func pending(_ defaults: UserDefaults = .standard) -> Bool { defaults.string(forKey: key) == "pending" }
    static func finish(_ defaults: UserDefaults = .standard) { defaults.set("done", forKey: key) }

    /// The tip for a 1-based step: whose game, the move played, what to find.
    static func tip(_ step: Int, opponent: String?, playedSan: String, side: BoardSide) -> String {
        switch step {
        case 1:
            if let opponent, !opponent.isEmpty { return "This position is from your game against \(opponent)." }
            return "This position is from one of your games."
        case 2: return "You played \(playedSan) here. It was a blunder."
        default: return side == .white ? "Find a better move for White." : "Find a better move for Black."
        }
    }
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
