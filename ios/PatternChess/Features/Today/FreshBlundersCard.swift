import SwiftUI

/// Positions found in the games this launch's sync brought in (the web's
/// FreshBlundersCard + src/content/freshBlunderLines.ts): a line celebrating
/// them and "Train them now".
struct FreshBlundersCard: View {
    @Environment(SyncCoordinator.self) private var sync
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router

    /// The English lines, same order as freshBlunderLines.ts.
    static let pluralLines = [
        "{n} fresh blunders found. That's {n} steps closer to GM.",
        "You are {n} blunders closer to being a GM.",
        "{games} games, {n} blunders. Fresh fuel just landed in your queue.",
        "Good news: you blundered. {n} new positions to train.",
        "Your games just paid out: {n} new positions to train.",
        "{n} blunders found. Painful in the game, useful in the queue.",
        "{games} games in, {n} lessons out.",
        "{n} new blunders. The woodpecker is hungry.",
        "Blunder count: {n}. Excuses: zero. Let's train.",
        "{n} fresh blunders. Let's make sure each one only happens once.",
        "You played {games} games and left us {n} presents. Unwrap the first one.",
        "{n} new positions with your name on them.",
        "Every grandmaster had a pile like this once. Yours just grew by {n}.",
        "{n} chances you let slip on the board. Time to go collect them.",
        "Freshly harvested from {games} games: {n} blunders, ready to drill.",
    ]
    static let singularLine = "One new blunder. Small, but it counts."

    /// Deterministic per sync; lines naming {games} are skipped for one game.
    static func line(n: Int, games: Int, seed: Int) -> String {
        if n == 1 { return singularLine }
        let pool = games == 1 ? pluralLines.filter { !$0.contains("{games}") } : pluralLines
        let line = pool[abs(seed) % pool.count]
        return line.replacingOccurrences(of: "{n}", with: "\(n)").replacingOccurrences(of: "{games}", with: "\(games)")
    }

    var body: some View {
        let ids = sync.freshBlunderIds
        if !ids.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 10) {
                    Icon(.blunder, size: 34)
                    Text("Fresh from your games").font(PCFont.label)
                    Spacer()
                    Button { sync.dismissFresh() } label: {
                        Glyph(.close, size: 14).frame(width: PC.tap, height: PC.tap)
                    }
                    .buttonStyle(PCRowButtonStyle())
                        .accessibilityLabel("Dismiss")
                }
                Text(Self.line(n: ids.count, games: max(1, sync.newGames), seed: ids.count * 31 + sync.newGames))
                    .font(PCFont.headingMD)
                    .fixedSize(horizontal: false, vertical: true)
                Button("Train them now") {
                    router.startDrill(.positions(Array(ids.prefix(20))), app: app)
                    sync.dismissFresh()
                }
                .buttonStyle(.pcSecondary)
            }
            .foregroundStyle(PC.ink)
            .pcCard()
            .accessibilityIdentifier("fresh-blunders")
        }
    }
}
