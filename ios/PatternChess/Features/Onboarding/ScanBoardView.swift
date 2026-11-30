import SwiftUI

/// The onboarding scan (the web's ScanBoard): while games import and the
/// engine hunts, the board flashes a position from the player's own games
/// every 300 ms (the fetched games first, then whatever the analysis is on).
/// Each blunder found holds the board with the played move in red, then
/// joins the strip below with a haptic tick.
struct ScanBoardView: View {
    @Environment(SyncCoordinator.self) private var sync
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    @State private var fen: String = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
    @State private var lastMove: UCIMove?
    @State private var holding: GameAnalyzer.FoundBlunder?
    @State private var holdUntil = Date.distantPast
    @State private var shake: CGFloat = 0
    /// Parsed fetched games (pgn → fen + move per ply), so a pick costs nothing.
    @State private var parsed: [String: [(fen: String, uci: String?)]] = [:]

    private static let tick: Duration = .milliseconds(300)
    private static let tickReduced: Duration = .milliseconds(1200)
    private static let hold: TimeInterval = 1.4
    private static let minFlashPly = 10

    var body: some View {
        VStack(spacing: 10) {
            ChessBoardView(
                fen: fen,
                orientation: holding?.side ?? .white,
                lastMove: holding == nil ? lastMove : nil,
                arrows: holding.flatMap { b in
                    UCIMove(b.playedMove).map { [BoardArrow(from: $0.from, to: $0.to, color: PC.incorrect.opacity(0.85))] }
                } ?? []
            )
            .aspectRatio(1, contentMode: .fit)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
            .background(Rectangle().fill(PC.ink).offset(x: PC.shadowOffset, y: PC.shadowOffset))
            .offset(x: shake)
            .allowsHitTesting(false)
            .accessibilityIdentifier("scan-board")

            Text(caption)
                .font(PCFont.mono(12, .semibold))
                .textCase(.uppercase)
                .foregroundStyle(holding == nil ? PC.ink : PC.incorrect)
                .accessibilityIdentifier("scan-caption")

            if !sync.recentBlunders.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(sync.recentBlunders) { b in
                            ChessBoardView(fen: b.fen, orientation: b.side, showCoordinates: false)
                                .frame(width: 56, height: 56)
                                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: 1.5))
                                .allowsHitTesting(false)
                                .transition(.move(edge: .top).combined(with: .opacity))
                        }
                    }
                    .animation(reduceMotion ? nil : .spring(duration: 0.3), value: sync.recentBlunders.map(\.id))
                }
                .accessibilityIdentifier("scan-strip")
            }
        }
        .task { await runTicker() }
        .onChange(of: sync.recentBlunders.first?.id) { _, newId in
            guard newId != nil, let b = sync.recentBlunders.first else { return }
            hold(on: b)
        }
    }

    private var caption: String {
        if let b = holding { return "Blunder found · move \(b.moveNumber) · −\(b.swing)%" }
        return "Scanning your games"
    }

    private func hold(on b: GameAnalyzer.FoundBlunder) {
        holding = b
        fen = b.fen
        holdUntil = Date().addingTimeInterval(Self.hold)
        Haptics.select()
        guard !reduceMotion else { return }
        withAnimation(.easeInOut(duration: 0.06).repeatCount(4, autoreverses: true)) { shake = 4 }
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(260))
            shake = 0
        }
    }

    private func runTicker() async {
        while !Task.isCancelled {
            try? await Task.sleep(for: reduceMotion ? Self.tickReduced : Self.tick)
            if Date() < holdUntil { continue }
            holding = nil
            if let f = sync.scanFen {
                if f != fen {
                    fen = f
                    lastMove = sync.scanLastMove.flatMap(UCIMove.init)
                }
            } else if let frame = randomFetchedFrame() {
                fen = frame.fen
                lastMove = frame.uci.flatMap(UCIMove.init)
            }
        }
    }

    /// A position past the opening from a fetched game, before the engine starts.
    private func randomFetchedFrame() -> (fen: String, uci: String?)? {
        guard let pgn = sync.fetchedPgns.randomElement() else { return nil }
        let plies: [(fen: String, uci: String?)]
        if let cached = parsed[pgn] {
            plies = cached
        } else {
            plies = GameAnalyzer.positions(pgn: pgn).map { ($0.fen, $0.uciMove) }
            parsed[pgn] = plies
        }
        guard plies.count > Self.minFlashPly else { return nil }
        let i = Int.random(in: Self.minFlashPly..<plies.count)
        return (plies[i].fen, plies[i - 1].uci)
    }
}
