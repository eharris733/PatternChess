import SwiftUI

/// What isn't in today's plan, offered once it's done (the web's ExploreTiles,
/// 2026-12-16 review items 4 and 10): the next bot on the Play ladder, a game
/// to review, your endgames and your openings. At most four tiles. (No course
/// tile: iOS has no courses yet.)
struct ExploreTiles: View {
    let plan: DailyPlan
    let review: ReviewCandidate?
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @State private var reviewing: String?

    private struct Tile: Identifiable {
        let id: String
        let title: String
        let body: String
        let action: String
        let go: () -> Void
    }

    var body: some View {
        let tiles = Array(makeTiles().prefix(4))
        VStack(alignment: .leading, spacing: 12) {
            SectionLabel(text: ExploreCopy.title)
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
                ForEach(tiles) { tile in
                    VStack(alignment: .leading, spacing: 8) {
                        Text(tile.title).font(PCFont.label)
                        Text(tile.body)
                            .font(PCFont.small)
                            .fixedSize(horizontal: false, vertical: true)
                        Spacer(minLength: 0)
                        Button(tile.action, action: tile.go)
                            .buttonStyle(.pc(.secondary, compact: true))
                            .accessibilityIdentifier("explore-\(tile.id)-go")
                    }
                    .foregroundStyle(PC.ink)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                    .pcCard(padding: 12)
                    .accessibilityElement(children: .contain)
                    .accessibilityIdentifier("explore-\(tile.id)")
                }
            }
        }
        .accessibilityIdentifier("explore")
        .fullScreenCover(item: Binding(get: { reviewing.map(QuizTarget.init) }, set: { reviewing = $0?.id })) { t in
            GameQuizView(gameId: t.id)
                .environment(app)
                .environment(router)
        }
    }

    private func makeTiles() -> [Tile] {
        var tiles: [Tile] = []
        let villain = Pathways.nextOpponent(beaten: app.botsBeaten, pathway: Pathways.last())
        tiles.append(Tile(
            id: "play", title: ExploreCopy.playTitle,
            body: villain.map { ExploreCopy.playNext($0.name) } ?? ExploreCopy.playBody,
            action: ExploreCopy.playAction
        ) { router.tab = .play })
        if let review {
            tiles.append(Tile(
                id: "review", title: ExploreCopy.reviewTitle, body: ExploreCopy.reviewVs(review.opponent),
                action: ExploreCopy.reviewAction
            ) { reviewing = review.gameId })
        }
        let endgames = app.counts?.endgameScenarioCount ?? 0
        if endgames > 0 {
            tiles.append(Tile(
                id: "endgames", title: ExploreCopy.endgamesTitle, body: ExploreCopy.endgamesBody(endgames),
                action: ExploreCopy.endgamesAction
            ) { router.openEndgames() })
        }
        if !plan.openingsIdle {
            tiles.append(Tile(
                id: "openings", title: ExploreCopy.openingsTitle, body: ExploreCopy.openingsBody,
                action: ExploreCopy.openingsAction
            ) {
                InsightsRequest.shared.chapter = .openings
                router.tab = .insights
            })
        }
        return tiles
    }
}

/// `explore.*` (src/i18n/en.json).
enum ExploreCopy {
    static let title = "Explore"
    static let playTitle = "Play"
    static func playNext(_ name: String) -> String { "Next on the ladder: \(name)" }
    static let playBody = "Play a bot at your level"
    static let playAction = "Play the bot"
    static let reviewTitle = "Review a game"
    static func reviewVs(_ name: String) -> String { "Your game vs \(name)" }
    static let reviewAction = "Review"
    static let endgamesTitle = "Endgames"
    static func endgamesBody(_ count: Int) -> String {
        count == 1 ? "Play your endgame again" : "Play any of your \(count) endgames again"
    }
    static let endgamesAction = "Pick one"
    static let openingsTitle = "Openings"
    static let openingsBody = "Practice the openings from your games"
    static let openingsAction = "See openings"
}
