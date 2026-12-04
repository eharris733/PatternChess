import SwiftUI

/// The guest's sign-up wall (the web's GuestSignupWall): after the free
/// positions (`final`, no way past it but signing up) or from "Save progress"
/// (closable). Any sign-in here moves the guest's games and positions onto the
/// account (AuthStore sends the guest session along; guestMerge.ts on the server).
struct GuestSignupWall: View {
    var final: Bool
    var attempted: Int
    var solved: Int
    var found: Int
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(spacing: 0) {
            if !final {
                PCTopBar(title: "Save your progress", leading: .close) { dismiss() }
            }
            SignInView(
                showsHero: false,
                headline: attempted > 0 ? "You solved \(solved) of \(attempted)." : "Keep everything you've trained.",
                subline: subline,
                startWithSignUp: true,
                onProviderTap: { provider in
                    Analytics.capture("signup_wall_clicked", [
                        "provider": provider, "attempted": attempted, "solved": solved,
                    ])
                }
            )
        }
        .pcScreen()
        .accessibilityIdentifier(final ? "guest-wall-final" : "guest-wall")
        .onAppear {
            Analytics.capture("signup_wall_shown", [
                "attempted": attempted, "solved": solved, "found": found, "final": final,
            ])
        }
    }

    /// The web wall's lines: what's waiting, then the ask.
    private var subline: String {
        let more = max(0, found - attempted)
        let moreLine = more == 1 ? "1 more blunder is waiting in your games. " : more > 1 ? "\(more) more blunders are waiting in your games. " : ""
        return moreLine + "Create a free account to keep going."
    }
}
