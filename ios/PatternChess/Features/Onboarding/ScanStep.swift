import SwiftUI

/// The header of every onboarding step: back, the segmented progress bar, and
/// an optional text button.
struct OnboardingHeader: View {
    /// Steps: username, time controls, target, minutes, focus, plan.
    static let steps = 6
    var step: Int
    var total = OnboardingHeader.steps
    var onBack: (() -> Void)? = nil
    var trailing: (title: String, id: String, action: () -> Void)? = nil

    var body: some View {
        HStack(spacing: 8) {
            if let onBack {
                Button(action: onBack) {
                    Glyph(.back, size: 18).frame(width: PC.tap, height: PC.tap).contentShape(Rectangle())
                }
                .buttonStyle(PCRowButtonStyle())
                .accessibilityLabel("Back")
                .accessibilityIdentifier("onboarding-back")
            } else {
                BrandMark(size: 28).frame(width: PC.tap, height: PC.tap)
            }
            StepProgress(done: step, total: total)
            if let trailing {
                Button(trailing.title, action: trailing.action)
                    .buttonStyle(PCRowButtonStyle())
                    .font(PCFont.label)
                    .underline()
                    .frame(minHeight: PC.tap)
                    .accessibilityIdentifier(trailing.id)
            }
        }
        .foregroundStyle(PC.ink)
        .padding(.leading, 6)
        .padding(.trailing, 16)
        .padding(.vertical, 4)
        .background(PC.bg)
    }
}

/// Their games flashing past while the engine hunts: a live count, tiles that
/// tick up, and a button that wakes up as soon as there's something to show.
/// Every number is real (SyncCoordinator); nothing is staged.
struct ScanStep: View {
    var ready: Bool
    /// After the questions: training opens by itself, so there is no button.
    var autoStart = false
    var onContinue: () -> Void
    @Environment(SyncCoordinator.self) private var sync

    var body: some View {
        GeometryReader { geo in
            ScrollView {
                VStack(spacing: 14) {
                    Text(headline)
                        .font(PCFont.headingLG)
                        .contentTransition(.numericText())
                        .multilineTextAlignment(.center)
                        .accessibilityIdentifier("scan-headline")
                    ScanBoardView()
                        // Board, tiles and bar on one screen, the smallest iPhone included.
                        .frame(maxWidth: min(geo.size.width - 40, max(200, geo.size.height - 272)))
                    ScanTiles(tally: sync.tally)
                    VStack(alignment: .leading, spacing: 6) {
                        PCProgressBar(value: sync.scanFraction)
                        Text(progressLine)
                            .font(PCFont.label)
                            .monospacedDigit()
                            .accessibilityIdentifier("import-progress")
                    }
                }
                .foregroundStyle(PC.ink)
                .animation(.easeOut(duration: 0.25), value: sync.blundersFound)
                .padding(.horizontal, 20)
                .padding(.vertical, 12)
                .frame(minHeight: geo.size.height)
            }
            .scrollBounceBehavior(.basedOnSize)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if !autoStart { PCBottomBar(rule: false) {
                Button(ready ? "See my blunders" : "Scanning your games…", action: onContinue)
                    .buttonStyle(.pcPrimary)
                    .disabled(!ready)
                    .accessibilityIdentifier("scan-continue")
            } }
        }
        .onChange(of: ready) { _, now in if now { Haptics.success() } }
    }

    private var headline: String {
        let n = sync.blundersFound
        return n == 0 ? "Finding your biggest blunders" : "\(n) blunder\(n == 1 ? "" : "s") found"
    }

    private var progressLine: String {
        switch sync.phase {
        case .idle: return "Starting…"
        case .importing: return sync.importProgress.line
        case .analyzing:
            let done = sync.gamesAnalyzed
            if let total = sync.expectedGames { return "\(done) of \(total) games checked" }
            return "\(done) game\(done == 1 ? "" : "s") checked"
        case .done, .failed: return sync.statusLine
        }
    }
}

/// Opening / middlegame / endgame / missed mates.
struct ScanTiles: View {
    var tally: ScanTally

    var body: some View {
        HStack(spacing: 8) {
            StatTile(icon: .openings, value: "\(tally.opening)", label: "Opening", active: tally.opening > 0)
            StatTile(icon: .middlegame, value: "\(tally.middlegame)", label: "Middle", active: tally.middlegame > 0)
            StatTile(icon: .endgames, value: "\(tally.endgame)", label: "Endgame", active: tally.endgame > 0)
            StatTile(icon: .mate, value: "\(tally.missedMates)", label: "Mates", active: tally.missedMates > 0)
        }
        .fixedSize(horizontal: false, vertical: true)
    }
}
