import Foundation

/// The Lord of the Board as a campaign (src/bots/campaign.ts): before each
/// duel, a short tactics stop of the player's own positions. Pure, apart from
/// the done list, which is kept on this device; a duel already played counts
/// as done everywhere.
enum Campaign {
    /// Positions in one stop (STOP_POSITIONS).
    static let stopPositions = 3

    /// `todo`: positions wait, the duel opens once they're trained. `done`:
    /// trained, or the duel was already played. `skip`: nothing to train, the
    /// duel is open straight away.
    enum StopStatus: Equatable { case todo, done, skip }

    static func status(signedIn: Bool, stopDone: Bool, played: Bool, available: Int, limitReached: Bool) -> StopStatus {
        if !signedIn { return .skip }
        if played || stopDone { return .done }
        return available == 0 || limitReached ? .skip : .todo
    }

    /// Due tactic positions first, then the soonest upcoming, each once.
    static func pick(due: [BlunderRow], upcoming: [BlunderRow], n: Int = stopPositions) -> [String] {
        var out: [String] = []
        for b in due + upcoming where out.count < n && b.drillKind == .tactic && !out.contains(b.id) { out.append(b.id) }
        return out
    }

    private static func key(_ uid: String) -> String { "pc:campaign-stops:\(uid)" }
    static func doneStops(_ uid: String?, defaults: UserDefaults = .standard) -> Set<String> {
        Set(uid.flatMap { defaults.stringArray(forKey: key($0)) } ?? [])
    }
    static func markDone(_ uid: String?, bot: String, defaults: UserDefaults = .standard) {
        guard let uid else { return }
        defaults.set(doneStops(uid, defaults: defaults).union([bot]).sorted(), forKey: key(uid))
    }
}

/// What a challenger says in a duel (src/bots/dialogue.ts): each moment's
/// lines are dealt like cards. Within one game a line is never said twice, and
/// a moment whose lines ran out says nothing. The deal carries over to a rematch.
final class LineDeck {
    private let quotes: [String: [String]]
    private var order: [QuoteKind: [String]] = [:]
    private var cursor: [QuoteKind: Int] = [:]
    private var said = Set<String>()

    init(_ quotes: [String: [String]]) { self.quotes = quotes }

    private func lines(_ kind: QuoteKind) -> [String] {
        if let o = order[kind] { return o }
        // Duplicates in the source would read as a repeat: dealt once.
        let o = Set((quotes[kind.rawValue] ?? []).filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty }).shuffled()
        order[kind] = o
        return o
    }

    /// The next unheard line for this moment in this game.
    func next(_ kind: QuoteKind) -> String? {
        let o = lines(kind), start = cursor[kind] ?? 0
        for k in o.indices {
            let i = (start + k) % o.count
            if said.insert(o[i]).inserted {
                cursor[kind] = (i + 1) % o.count
                return o[i]
            }
        }
        return nil
    }

    /// Said already: the intro's greeting, before the game starts.
    func mark(_ kind: QuoteKind, _ line: String) {
        said.insert(line)
        if let i = lines(kind).firstIndex(of: line) { cursor[kind] = (i + 1) % lines(kind).count }
    }

    func newGame() { said = [] }

    /// A free line (a draw offer's answer): false on a repeat in this game.
    func once(_ line: String) -> Bool { said.insert(line).inserted }
}
