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
                reason: reason,
                showsHero: false,
                headline: final ? "Save your progress" : nil,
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

    private var reason: String {
        let more = max(0, found - attempted)
        let solvedLine = attempted > 0 ? "You solved \(solved) of \(attempted). " : ""
        let moreLine = more == 1 ? "1 more of your positions is waiting. " : more > 1 ? "\(more) more of your positions are waiting. " : ""
        return solvedLine + moreLine + "Sign up free to keep them and get a plan every day."
    }
}
