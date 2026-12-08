import SwiftUI

/// What the scan found: the count, the blunder training opens on, where they
/// happen, and today's plan. The count keeps climbing while the scan runs.
struct ResultsStep: View {
    var lead: BlunderRow
    /// Positions in the queue (a relaunched guest's scan restarts at zero).
    var rows: [BlunderRow]
    var onStart: () -> Void
    @Environment(SyncCoordinator.self) private var sync
    @Environment(AppModel.self) private var app

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                VStack(alignment: .leading, spacing: 6) {
                    Text(Self.headline(found: sync.blundersFound, queued: rows.count, games: sync.gamesAnalyzed))
                        .font(PCFont.display)
                        .contentTransition(.numericText())
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("results-headline")
                    if sync.running {
                        HStack(spacing: 8) {
                            PCLoader(size: 18)
                            Text("Still checking your games").font(PCFont.label)
                        }
                    }
                }

                VStack(alignment: .leading, spacing: 10) {
                    ChessBoardView(
                        fen: lead.fen,
                        orientation: side,
                        arrows: played.map { [BoardArrow(from: $0.from, to: $0.to, color: PC.incorrect.opacity(0.85))] } ?? [],
                        sounds: false,
                        badge: played.map { BoardBadge(square: $0.to, icon: .blunder) }
                    )
                    .allowsHitTesting(false)
                    .accessibilityIdentifier("results-board")
                    Text("Move \(lead.moveNumber): you played \(ChessLogic.san(lead.playedMove, in: lead.fen))")
                        .font(PCFont.headingMD)
                    if let swing = lead.evalSwing, swing > 0 {
                        Text("It cost you \(swing)% of your winning chances. There was something better.").font(PCFont.body)
                    }
                }
                .pcCard(padding: 14, shadow: true)

                VStack(alignment: .leading, spacing: 10) {
                    SectionLabel(text: "Where they happen")
                    ScanTiles(tally: sync.tally.total >= rows.count ? sync.tally : ScanTally(rows: rows))
                }

                VStack(alignment: .leading, spacing: 10) {
                    SectionLabel(text: "Today's plan")
                    VStack(spacing: 0) {
                        ForEach(Array(steps.enumerated()), id: \.element.id) { i, row in
                            HStack(spacing: 12) {
                                Icon(row.id.icon, size: 36)
                                Text(row.title).font(PCFont.bodyStrong)
                                Spacer(minLength: 0)
                            }
                            .padding(.vertical, 10)
                            .overlay(alignment: .top) {
                                if i > 0 { Rectangle().fill(PC.ink.opacity(0.2)).frame(height: PC.hairline) }
                            }
                        }
                    }
                    .padding(.vertical, 4)
                    .pcCard(padding: 12)
                }
            }
            .foregroundStyle(PC.ink)
            .animation(.easeOut(duration: 0.25), value: sync.blundersFound)
            .padding(.horizontal, 20)
            .padding(.vertical, 16)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            PCBottomBar {
                Button("Fix my first blunder", action: onStart)
                    .buttonStyle(.pcPrimary)
                    .accessibilityIdentifier("results-start")
            }
        }
    }

    /// "23 blunders in 40 games" when this run counted them all; just the queue
    /// when the app was reopened mid-way.
    static func headline(found: Int, queued: Int, games: Int) -> String {
        let n = max(found, queued)
        let blunders = "\(n) blunder\(n == 1 ? "" : "s")"
        guard games > 0, found >= queued else { return "\(blunders) to fix" }
        return "\(blunders) in \(games) game\(games == 1 ? "" : "s")"
    }

    private var side: BoardSide { BoardSide(rawValue: lead.sideToMove) ?? .white }
    private var played: UCIMove? { UCIMove(lead.playedMove) }

    /// The steps that have something in them today. Train always does here.
    private var steps: [PlanStepRow] {
        app.plan.rows.filter { $0.id == .train || ($0.state != .idle && $0.state != .loading) }
    }
}

extension PlanStepId {
    var icon: PCIcon {
        switch self {
        case .lesson: .lesson
        case .train: .train
        case .openings: .openings
        case .endgames: .endgames
        case .play: .play
        }
    }
}
