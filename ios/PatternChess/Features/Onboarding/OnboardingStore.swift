import Foundation
import Observation

/// The onboarding answers in progress (the web's guestOnboardingStore): the
/// username, time controls, target rating, minutes a day and focus, plus the
/// step on screen. Kept in UserDefaults so a relaunch stays on the same step,
/// and so the sign-up wall can name the plan ("your plan to 1870 blitz").
@MainActor
@Observable
final class OnboardingStore {
    struct State: Codable, Equatable {
        var platform: String
        var username: String
        var ratings: [TimeControlRating] = []
        var picked: [TimeControlCategory] = []
        var target: Int?
        var level: CommitmentLevel = .regular
        var focus: [FocusArea] = []
        var step: OnboardingStep = .tc
        /// The import has started (the time controls were picked).
        var started = false
        /// "Start with blunders" was pressed: training takes over.
        var finished = false
    }

    static let shared = OnboardingStore()
    private static let key = "pc:onboarding"
    /// The first drill after onboarding shows its walkthrough (the web's
    /// src/lib/drillWalkthrough.ts): "pending" until the drill screen shows it,
    /// then "done".
    static let walkthroughKey = "pc:drill-walkthrough"

    private(set) var state: State?

    private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        if let data = defaults.data(forKey: Self.key) {
            state = try? JSONDecoder().decode(State.self, from: data)
        }
    }

    var platform: ChessPlatform? { state.flatMap { ChessPlatform(rawValue: $0.platform) } }

    /// A new username: the questions start over from the time controls.
    func begin(_ platform: ChessPlatform, _ player: PlayerLookup) {
        var s = State(platform: platform.rawValue, username: player.username)
        s.ratings = player.timeControls.isEmpty
            ? OnboardingPicks.timeControls(for: platform).map { TimeControlRating(tc: $0, rating: nil, games: 0) }
            : player.timeControls
        s.picked = OnboardingPicks.defaultPicks(s.ratings)
        state = s
        save()
    }

    func update(_ change: (inout State) -> Void) {
        guard var s = state else { return }
        change(&s)
        state = s
        save()
    }

    func clear() {
        state = nil
        defaults.removeObject(forKey: Self.key)
    }

    /// The questions for this account's username are still going.
    func inProgress(for username: String?) -> Bool {
        guard let s = state, !s.finished, let username else { return false }
        return s.username.lowercased() == username.lowercased()
    }

    /// The plan the player chose, for the wall's line: "1870 blitz".
    var targetLine: String? {
        guard let s = state, let target = s.target,
              let main = OnboardingPicks.mainTimeControl(s.ratings, s.picked) else { return nil }
        return "\(target) \(main.label.lowercased())"
    }

    /// The answers go to the profile in the background (StartRoute's FocusStep):
    /// the plan never waits on them.
    func saveAnswers(app: AppModel?) {
        guard let s = state else { return }
        let main = OnboardingPicks.mainTimeControl(s.ratings, s.picked)
        let patch = OnboardingAnswers.patch(
            level: s.level, target: s.target, main: main,
            from: OnboardingPicks.currentRating(s.ratings, s.picked), focus: s.focus
        )
        Task { @MainActor in
            do {
                let updated = try await API.updateProfile(patch)
                if let app { if let updated { app.apply(profile: updated) } else { await app.refresh() } }
            } catch {
                // The plan still works on the default numbers.
            }
        }
    }

    /// "Start with blunders": the first drill shows its walkthrough.
    func markWalkthroughPending() {
        defaults.set("pending", forKey: Self.walkthroughKey)
    }

    private func save() {
        guard let state, let data = try? JSONEncoder().encode(state) else { return }
        defaults.set(data, forKey: Self.key)
    }
}
