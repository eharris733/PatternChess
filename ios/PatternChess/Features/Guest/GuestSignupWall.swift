import SwiftUI

/// The guest's sign-up wall (the web's GuestSignupWall): after the free
/// positions (`final`, no way past it but signing up) or from "Save"
/// (closable). Any sign-in here moves the guest's games and positions onto the
/// account (AuthStore sends the guest session along; guestMerge.ts on the server).
struct GuestSignupWall: View {
    var final: Bool
    var results: [Bool]
    var attempted: Int
    var found: Int
    var onStartOver: () -> Void
    @State private var confirmStartOver = false
    @Environment(\.dismiss) private var dismiss

    private var solved: Int { results.filter { $0 }.count }

    var body: some View {
        VStack(spacing: 0) {
            if !final {
                PCTopBar(title: "Save your progress", leading: .close) { dismiss() }
            }
            SignInView(
                headline: Self.headline(attempted: attempted, results: results),
                subline: subline,
                score: final && results.count >= attempted ? results : nil,
                startWithSignUp: true,
                onProviderTap: { provider in
                    Analytics.capture("signup_wall_clicked", [
                        "provider": provider, "attempted": attempted, "solved": solved,
                    ])
                },
                footer: ("Not you? Start over", { confirmStartOver = true })
            )
        }
        .pcScreen()
        .accessibilityIdentifier(final ? "guest-wall-final" : "guest-wall")
        .pcConfirm(
            isPresented: $confirmStartOver, title: "Use another username?",
            message: "The games and positions found so far are deleted.",
            confirm: "Start over", cancel: "Keep this one", action: onStartOver
        )
        .onAppear {
            Analytics.capture("signup_wall_shown", [
                "attempted": attempted, "solved": solved, "found": found, "final": final,
            ])
        }
    }

    /// A score only when we have one for every position.
    static func headline(attempted: Int, results: [Bool]) -> String {
        guard attempted > 0 else { return "Keep everything you've trained" }
        guard results.count >= attempted else { return "You trained \(attempted) position\(attempted == 1 ? "" : "s")" }
        return "You solved \(results.filter { $0 }.count) of \(results.count)"
    }

    /// What's waiting, then the ask.
    private var subline: String {
        let more = max(0, found - attempted)
        let moreLine = more == 1 ? "1 more blunder is waiting in your games. " : more > 1 ? "\(more) more blunders are waiting in your games. " : ""
        return moreLine + "Create a free account to keep going."
    }
}
