import SwiftUI

/// Over the first drill after a guest signs up from the wall (the web's
/// ResumedToast): "Saved. 5 of 10 blunders done today. Here's the next one."
/// Shown once (`AppRouter.resumedNote`), gone after a few seconds or a tap.
struct ResumedToast: View {
    @Environment(AppRouter.self) private var router
    @Environment(AppModel.self) private var app

    var body: some View {
        Group {
            if router.resumedNote {
                Button { withAnimation { router.resumedNote = false } } label: {
                    HStack(spacing: 10) {
                        Icon(.correct, size: 28)
                        Text(Self.line(done: app.counts?.positionsToday ?? 0, goal: app.storedGoals.positionsPerDay))
                            .font(PCFont.bodyStrong)
                            .multilineTextAlignment(.leading)
                            .fixedSize(horizontal: false, vertical: true)
                        Spacer(minLength: 0)
                    }
                    .foregroundStyle(PC.ink)
                    .padding(12)
                    .background(PC.surface)
                    .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                    .background(PC.ink.offset(x: 4, y: 4))
                }
                .buttonStyle(PCRowButtonStyle())
                .padding(.horizontal, 16)
                .padding(.top, 60)
                .transition(.move(edge: .top).combined(with: .opacity))
                .accessibilityIdentifier("resumed-toast")
                .task {
                    try? await Task.sleep(for: .seconds(5))
                    withAnimation { router.resumedNote = false }
                }
            }
        }
        .animation(.easeOut(duration: 0.25), value: router.resumedNote)
    }

    /// `guestWall.resumed` / `guestWall.resumedSaved`.
    static func line(done: Int, goal: Int) -> String {
        goal > 0 && done < goal
            ? "Saved. \(done) of \(goal) blunders done today. Here's the next one."
            : "Saved. Today's blunders are done."
    }
}
