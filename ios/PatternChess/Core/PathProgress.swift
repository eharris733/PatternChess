import Foundation

/// The path: rewards by lifetime positions trained. Ports `pathProgress`
/// (src/lib/progression.ts).
struct PathProgress: Equatable, Sendable {
    var trained: Int

    /// `PATH_RUNGS`.
    static let rungs = NewToday.pathRungs

    /// Rungs reached by positions trained (supporters still see their real progress).
    var reached: Int { Self.rungs.filter { trained >= $0 }.count }
    var next: Int? { reached < Self.rungs.count ? Self.rungs[reached] : nil }
    /// Positions to go until `next`; 0 at the top.
    var remaining: Int { next.map { $0 - trained } ?? 0 }

    static func rewards(at rung: Int) -> [Reward] { Rewards.all.filter { $0.unlock == .rung(rung) } }
}
