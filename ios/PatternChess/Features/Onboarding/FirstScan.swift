import Foundation
import Observation

/// Where the blunders found so far happened, for the scan and results tiles.
/// Only what the first pass really knows: the phase, and whether a forced mate
/// was on the board.
struct ScanTally: Equatable {
    var opening = 0
    var middlegame = 0
    var endgame = 0
    var missedMates = 0

    mutating func add(phase: String?, evalBefore: Int?) {
        switch phase {
        case "opening": opening += 1
        case "endgame": endgame += 1
        case "middlegame": middlegame += 1
        default: break
        }
        // `evalBefore` is from the player's side: a mate they had and didn't play.
        if (evalBefore ?? 0) >= Showcase.mateEvalAbs { missedMates += 1 }
    }

    init() {}

    init(rows: [BlunderRow]) {
        for r in rows { add(phase: r.phase, evalBefore: r.evalBefore) }
    }

    var total: Int { opening + middlegame + endgame }
}

/// The first import as onboarding sees it, for guests and new accounts: poll
/// the queue while games are analyzed, and say when there's something to show
/// (`FirstPosition`), when there's nothing, and when it broke.
@MainActor
@Observable
final class FirstScan {
    enum State: Equatable {
        case scanning
        /// Enough to start with; more may still arrive.
        case ready
        /// The account has no games we can use.
        case noGames
        /// Games were checked and nothing big enough turned up.
        case clean
        case failed
    }

    private(set) var state: State = .scanning
    private(set) var rows: [BlunderRow] = []
    private var firstSeenAt: Date?
    private var failures = 0

    /// The position training opens on (same ranking as the drill).
    var lead: BlunderRow? { Showcase.order(rows).first }

    /// What the numbers say (pure, for tests). `finished` = the import is over.
    static func state(
        _ input: FirstPosition.Input, importFailed: Bool, gamesFound: Int, queueUnreachable: Bool
    ) -> State {
        if FirstPosition.ready(input) { return .ready }
        guard input.importDone, input.positions == 0 else { return .scanning }
        if queueUnreachable { return .failed }
        if input.gamesAnalyzed > 0 { return .clean }
        return importFailed ? .failed : gamesFound > 0 ? .clean : .noGames
    }

    /// Runs until there's an answer, then keeps the queue fresh until the
    /// import ends or the screen goes away. `onReady` fires once.
    func watch(sync: SyncCoordinator, knownGames: Int, onReady: (FirstPosition.Input) -> Void = { _ in }) async {
        while !Task.isCancelled {
            do {
                rows = try await API.dueBlunders().filter { $0.drillKind == .tactic }
                failures = 0
            } catch {
                failures += 1
            }
            if Task.isCancelled { return }
            if !rows.isEmpty, firstSeenAt == nil { firstSeenAt = Date() }
            let input = FirstPosition.Input(
                positions: rows.count,
                maxSwing: rows.compactMap(\.evalSwing).max() ?? 0,
                gamesAnalyzed: sync.gamesAnalyzed,
                importDone: sync.phase == .done || sync.phase == .failed,
                sinceFirst: firstSeenAt.map { Date().timeIntervalSince($0) }
            )
            if state != .ready {
                // One failed read after the import isn't an answer; three are.
                if failures == 0 || failures >= 3 {
                    state = Self.state(
                        input, importFailed: sync.phase == .failed,
                        gamesFound: max(knownGames, sync.newGames), queueUnreachable: failures > 0
                    )
                }
                if state == .ready { onReady(input) }
                if state != .ready, state != .scanning { return }
            }
            if state == .ready, input.importDone { return }
            try? await Task.sleep(for: .seconds(2))
        }
    }

    func reset() {
        state = .scanning
        rows = []
        firstSeenAt = nil
        failures = 0
    }
}
