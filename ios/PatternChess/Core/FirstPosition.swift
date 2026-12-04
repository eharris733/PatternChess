import Foundation

/// Port of src/lib/firstPosition.ts: when a new player's first position
/// starts. Their games are still being analyzed, lost games first, so the
/// first position found is often not the biggest: wait a moment for a better
/// one, but never long. Change both sides together.
enum FirstPosition {
    /// Start once this many games are analyzed…
    static let minGamesAnalyzed = 3
    /// …or a position this big (winning chances lost, %) is in…
    static let bigSwing = 30
    /// …or this long after the first position appeared.
    static let maxWait: TimeInterval = 20

    struct Input: Equatable {
        /// Positions ready to drill.
        var positions: Int
        /// The biggest of them (eval swing, %), 0 when none.
        var maxSwing: Int
        var gamesAnalyzed: Int
        /// The import is over (finished or failed): start with whatever there is.
        var importDone: Bool
        /// Seconds since the first position appeared (nil before that).
        var sinceFirst: TimeInterval?
    }

    static func ready(_ i: Input) -> Bool {
        if i.positions == 0 { return false }
        if i.importDone { return true }
        return i.gamesAnalyzed >= minGamesAnalyzed
            || i.maxSwing >= bigSwing
            || (i.sinceFirst ?? 0) >= maxWait
    }
}
