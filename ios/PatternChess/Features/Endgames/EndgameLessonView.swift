import SwiftUI

/// The short lesson behind a named ending (src/routes/EndgameLessonRoute.tsx):
/// our own positions from `content/endgames/`, bundled, in the same player as
/// course lessons, with no clip. Finishing goes straight into practicing that
/// position against the bot.
struct EndgameLessonScreen: View {
    let theme: EndgameTheme
    let autoplay: Bool
    let onBack: () -> Void
    /// The last chapter is done.
    let onLearned: () -> Void
    /// "Now practice it".
    let onPractice: () -> Void
    @State private var player: LessonPlayerModel?

    /// `loadEndgameLesson`: the built lesson from the bundle.
    static func study(_ theme: EndgameTheme) -> LearnStudy? {
        guard let slug = theme.lessonSlug, let url = Bundle.main.url(forResource: slug, withExtension: "json"),
              let data = try? Data(contentsOf: url) else { return nil }
        return try? JSONDecoder().decode(LearnStudy.self, from: data)
    }

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: theme.label, icon: .lesson, leading: .back, onLeading: onBack)
            if let player {
                LessonPlayerView(model: player, videoTitle: "")
                    .padding(.horizontal, 12)
                    .padding(.vertical, 10)
                    .frame(maxHeight: .infinity, alignment: .top)
                    .safeAreaInset(edge: .bottom, spacing: 0) { LessonActionBar(model: player) }
            } else {
                PCEmptyState(title: "That lesson isn't available", icon: .lesson)
            }
        }
        .pcScreen()
        .toolbar(.hidden, for: .navigationBar)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("endgame-lesson")
        .onAppear {
            guard player == nil, let study = Self.study(theme) else { return }
            let model = LessonPlayerModel(study: study, video: nil, finishLabel: "Now practice it", autoplay: autoplay, ownNotes: true)
            model.onLastMove = onLearned
            model.onFinish = {
                onLearned()
                onPractice()
            }
            player = model
        }
        .onDisappear { player?.stop() }
    }
}
