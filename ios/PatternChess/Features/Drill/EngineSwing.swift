import SwiftUI

/// The numbers behind the swing bar (src/components/WinningChancesDisplay.tsx).
/// Evals are raw engine output, each from its position's side to move.
struct SwingModel: Equatable {
    var mover: BoardSide
    var evalBefore: Double
    var evalAfter: Double
    /// The mover's winning chances, in percent.
    var before: Double
    var after: Double

    init(_ swing: DrillSession.Swing, mover: BoardSide) {
        self.mover = mover
        evalBefore = swing.before
        // A move never gains on the best one: that's search depth, not chess.
        evalAfter = max(swing.after, -swing.before)
        before = WinningChances.winPercent(evalBefore)
        after = 100 - WinningChances.winPercent(evalAfter)
    }

    var lost: Double { before - after }

    /// "White 62% → 55%", or one number when nothing moved.
    var chances: String {
        let b = WinningChances.jsRound(before), a = WinningChances.jsRound(after)
        return "\(mover.label) \(b)%" + (a == b ? "" : " → \(a)%")
    }

    /// "−120cp", "allows M2", "missed M3"; nil when it cost nothing.
    var cost: String? {
        switch WinningChances.moveCost(evalBefore: Int(evalBefore.rounded()), evalAfter: Int(evalAfter.rounded())) {
        case .cp(let cp): cp == 0 ? nil : "\(cp > 0 ? "−" : "+")\(abs(cp))cp"
        case .allowsMate(let n): "allows " + (n.map { "M\($0)" } ?? "mate")
        case .missedMate(let n): "missed " + (n.map { "M\($0)" } ?? "mate")
        }
    }

    /// "+1.2 → +0.8", White's side of it.
    var evals: String {
        let b = ReviewLogic.formatEval(Int(evalBefore.rounded()), sideToMove: mover)
        let a = ReviewLogic.formatEval(Int(evalAfter.rounded()), sideToMove: mover.opposite)
        return "\(b) → \(a)"
    }
}

/// The engine swing as a flat evaluation bar: the player's side fills from the
/// left, the coloured stretch is what the move changed, the tick is where the
/// bar stood before it.
struct EngineSwing: View {
    let model: SwingModel
    /// `profiles.show_engine_evals`.
    var showEvals = false

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 8) {
                Text("Engine swing").font(PCFont.label).lineLimit(1).layoutPriority(1)
                Spacer(minLength: 0)
                Text(model.chances).font(PCFont.mono(12)).monospacedDigit()
                if let cost = model.cost {
                    Text(cost).font(PCFont.mono(12, .semibold)).monospacedDigit().foregroundStyle(text)
                }
            }
            .lineLimit(1)
            .minimumScaleFactor(0.8)
            GeometryReader { geo in
                let w = geo.size.width
                let lo = min(model.before, model.after), hi = max(model.before, model.after)
                ZStack(alignment: .leading) {
                    fill(model.mover.opposite)
                    fill(model.mover).frame(width: w * model.after / 100)
                    tone.frame(width: w * max(hi - lo, 0.75) / 100).offset(x: w * lo / 100)
                    PC.ink.frame(width: 2).offset(x: w * model.before / 100 - 1)
                }
                .clipped()
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
            }
            .frame(height: 13)
            if showEvals {
                Text(model.evals).font(PCFont.mono(12)).monospacedDigit().lineLimit(1)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Engine swing. \(model.chances)")
        .accessibilityIdentifier("engine-swing")
    }

    private func fill(_ side: BoardSide) -> Color {
        side == .white ? .white : Color(white: 58 / 255)
    }

    private var tone: Color {
        model.lost >= 25 ? PC.incorrect : model.lost >= 15 ? PC.mistake : model.lost >= 10 ? PC.inaccuracy : PC.correct
    }

    private var text: Color {
        model.lost >= 25 ? PC.incorrectText : model.lost >= 15 ? PC.mistakeText
            : model.lost >= 10 ? PC.inaccuracyText : PC.correctText
    }
}
