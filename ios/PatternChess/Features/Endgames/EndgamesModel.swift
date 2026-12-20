import Foundation
import Observation

/// What the Endgames list offers next, from the rows alone (EndgamesRoute's
/// derived lists). Pure, so the rules are tested without a screen.
enum EndgameQueue {
    /// `byReviewPriority`: the ones you just failed first, then the most overdue.
    static func reviewPriority(_ a: EndgameScenarioRow, _ z: EndgameScenarioRow) -> Bool {
        let af = a.lastDrillFailed ?? false, zf = z.lastDrillFailed ?? false
        if af != zf { return af }
        return (a.nextDrillDate ?? .distantPast) < (z.nextDrillDate ?? .distantPast)
    }

    /// Only endings already played come back for review; new ones wait in the list.
    static func due(_ all: [EndgameScenarioRow], now: Date = Date()) -> [EndgameScenarioRow] {
        all.filter { ($0.timesAttempted ?? 0) > 0 && $0.isDue(now: now) }.sorted(by: reviewPriority)
    }

    /// The one that comes back soonest, offered as practice when nothing is due.
    static func soonest(_ all: [EndgameScenarioRow], now: Date = Date()) -> EndgameScenarioRow? {
        guard due(all, now: now).isEmpty else { return nil }
        return all.filter { ($0.timesAttempted ?? 0) > 0 && $0.nextDrillDate != nil }
            .min { ($0.nextDrillDate ?? .distantPast) < ($1.nextDrillDate ?? .distantPast) }
    }

    static func playedToday(_ s: EndgameScenarioRow, tz: String, now: Date = Date()) -> Bool {
        s.lastPlayedDate.map { LocalDate.localDate(tz: tz, date: $0) == LocalDate.localDate(tz: tz, date: now) } ?? false
    }

    static func playable(_ s: EndgameScenarioRow) -> Bool {
        Adjudication.playoutStartProblem(fen: s.startFen, userColor: s.side) == nil
    }

    /// `playFrom`: the picked ending, then the rest of its kind: the player's
    /// own, then practice. One already played today wouldn't move today's count.
    static func run(from first: EndgameScenarioRow, in entry: EndgameThemeEntry?, tz: String, now: Date = Date()) -> [EndgameScenarioRow] {
        let rest = (entry?.own ?? []) + PracticeEndgames.order(entry?.practice ?? [], now: now)
        return [first] + rest.filter { $0.id != first.id && !playedToday($0, tz: tz, now: now) && playable($0) }
    }
}

/// The Endgames screens' data: the player's own endgames, the practice set,
/// the finished lessons, their record and who sits across the board.
@MainActor
@Observable
final class EndgamesModel {
    private(set) var own: [EndgameScenarioRow]?
    private(set) var practice: [EndgameScenarioRow] = []
    private(set) var entries: [EndgameThemeEntry] = []
    private(set) var learned: Set<String> = []
    private(set) var facts: [EndgameType: EndgameFact] = [:]
    private(set) var opponents: [String: String] = [:]
    private(set) var rating: Int?
    private(set) var pick: String?
    private(set) var loadError: Error?
    let visit = EndgameVisit()
    private var userId: String?

    /// The player's own first, then practice.
    var all: [EndgameScenarioRow] { (own ?? []) + practice }
    func entry(_ theme: EndgameTheme) -> EndgameThemeEntry? { entries.first { $0.theme == theme } }

    // MARK: Opponent

    var playerRating: Int { rating ?? EndgameOpponent.fallbackRating }
    var defaultOpponent: EndgameOpponent? { EndgameOpponent.defaultFor(rating: playerRating) }
    var opponent: EndgameOpponent? { EndgameOpponent.resolve(rating: playerRating, pick: pick) }

    func setUser(_ id: String?) {
        guard userId != id else { return }
        userId = id
        pick = EndgameOpponent.savedPick(userId: id)
    }

    func choose(_ id: String) {
        let next = id == defaultOpponent?.bot.id ? nil : id
        EndgameOpponent.savePick(next, userId: userId)
        pick = next
    }

    // MARK: Names

    /// `endgameName`: a practice ending's own name ("Lucena position"), else its type ("Rook endgame").
    static func name(_ s: EndgameScenarioRow) -> String {
        if let theme = s.practice?.name.flatMap(EndgameTheme.init), theme.isNamed { return theme.label }
        return EGCopy.typeOne(EndgameType.classify(fen: s.startFen))
    }

    /// "Rook endgame vs temp17".
    func describe(_ s: EndgameScenarioRow) -> String {
        opponents[s.gameId].map { "\(Self.name(s)) vs \($0)" } ?? Self.name(s)
    }

    // MARK: Loading

    func load() async {
        #if DEBUG
        if EndgamesFixture.active {
            if own == nil {
                own = EndgamesFixture.rows
                practice = PracticeEndgames.scenarios()
                facts = EndgamesFixture.facts
                learned = EndgamesFixture.learned
            }
            opponents = EndgamesFixture.opponents
            rating = EndgamesFixture.rating
            regroup()
            return
        }
        #endif
        async let practiceRows = try? API.practiceEndgames()
        async let lessons = try? API.endgameLessonsDone()
        async let games = try? API.allGameStatRows()
        async let strength = rating == nil ? EndgameOpponentRating.load() : nil
        do {
            let store = EndgameScenarioStore.shared
            let loaded = store.trainable(try await store.scanAndList())
            // An older server has no practice progress to give: the set still plays.
            practice = await practiceRows ?? (practice.isEmpty ? PracticeEndgames.scenarios() : practice)
            own = loaded
            loadError = nil
            regroup()
        } catch {
            if own == nil { loadError = error }
        }
        if let done = await lessons { learned.formUnion(done) }
        if let rows = await games { facts = EndgameFact.facts(games: rows) }
        if let strength = await strength { rating = strength }
        let missing = Array(Set((own ?? []).map(\.gameId)).subtracting(opponents.keys))
        if !missing.isEmpty, let names = try? await API.gameOpponents(ids: missing) {
            opponents.merge(names) { _, new in new }
        }
    }

    /// Stamp games the app or the web never looked at, then refresh the record.
    func backfillRecord() async {
        #if DEBUG
        if EndgamesFixture.active { return }
        #endif
        guard await EndgameRecordBackfill.start(), let rows = try? await API.allGameStatRows() else { return }
        facts = EndgameFact.facts(games: rows)
    }

    func reloadOwn() async {
        guard let rows = try? await API.endgameScenarios() else { return }
        own = EndgameScenarioStore.shared.trainable(rows)
        regroup()
    }

    func merge(_ updated: [EndgameScenarioRow]) {
        for u in updated {
            if let i = own?.firstIndex(where: { $0.id == u.id }) { own?[i] = u }
            if let i = practice.firstIndex(where: { $0.id == u.id }) { practice[i] = u }
        }
        regroup()
    }

    func markLearned(_ theme: EndgameTheme) {
        guard learned.insert(theme.rawValue).inserted else { return }
        #if DEBUG
        if EndgamesFixture.active { return }
        #endif
        Task {
            do { try await API.markEndgameLessonDone(theme) } catch {
                #if DEBUG
                print("[endgames] couldn't save the lesson", error)
                #endif
            }
        }
    }

    private func regroup() { entries = EndgameThemeEntry.group(own: own ?? [], practice: practice) }
}
