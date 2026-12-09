import Foundation
import Observation

/// The Lord of the Board for this player (the web's useStoryState), from
/// `bots.progress`: who's beaten, the deal, and the rating the challengers
/// adapt to (rated games, else the player's own pick). Signed out, nothing is
/// loaded and the pick lives on the phone.
@MainActor
@Observable
final class StoryModel {
    private(set) var progress: BotProgress?
    private(set) var loadError: Error?
    private(set) var guestRating: Int?
    let signedOut: Bool

    init(signedOut: Bool) {
        self.signedOut = signedOut
        guestRating = signedOut ? PlayerStrength.guestRating() : nil
    }

    var story: Story { .shared }
    var ready: Bool { signedOut || progress != nil }
    var beaten: Set<String> { signedOut ? [] : Set(progress?.beaten ?? []) }
    var records: [String: BotRecord] {
        Dictionary((progress?.progress ?? []).map { ($0.botId, $0) }, uniquingKeysWith: { a, _ in a })
    }

    var ratingFromGames: StoryProgress.Rating? { signedOut ? nil : progress?.story?.rating }
    var selfRating: Int? { signedOut ? guestRating : progress?.story?.selfRating }
    /// What the challengers play relative to (nil: ask the player).
    var rating: Int? { PlayerStrength.effectiveRating(fromGames: ratingFromGames?.rating, selfRating: selfRating) }
    var dealAcceptedAt: String? { progress?.story?.dealAcceptedAt }
    var solved: Int { progress?.story?.solved ?? 0 }
    var next: StoryBot? { story.next(beaten: beaten) }

    /// Open for a duel: guests get the first challenger, everyone else the story's own order.
    func lock(_ id: String, supporter: Bool) -> StoryLock? {
        story.lock(id, beaten: beaten, supporter: supporter)
    }

    func guestOpen(_ id: String) -> Bool { (story.index(id) ?? .max) < Story.guestBots }

    func load() async {
        guard !signedOut else { return }
        do {
            progress = try await API.botProgress()
            loadError = nil
        } catch {
            if progress == nil { loadError = error }
        }
    }

    func setSelfRating(_ rating: Int) async throws {
        let r = PlayerStrength.normalize(rating)
        if signedOut {
            PlayerStrength.setGuestRating(r)
            guestRating = r
            return
        }
        try await API.setStorySelfRating(r)
        await load()
    }

    func acceptDeal() async throws {
        try await API.acceptApollyonDeal()
        await load()
    }
}
