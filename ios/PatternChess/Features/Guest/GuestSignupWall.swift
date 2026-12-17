import SwiftUI

/// The guest's sign-up wall (the web's GuestSignupWall, 2026-12-16): "Save
/// your plan" after the free positions (`final`, no way past it but signing
/// up) or from "Save" (closable). Apple, Google, Lichess, or "Use email";
/// once the email link is sent the wall shows only "Check your inbox". Any
/// sign-in here moves the guest's games and positions onto the account
/// (AuthStore sends the guest session along; guestMerge.ts on the server),
/// and training carries on ("Saved. 5 of 10 blunders done today.").
struct GuestSignupWall: View {
    var final: Bool
    var results: [Bool]
    var attempted: Int
    /// Blunders still waiting in their games (live while the import runs).
    var waiting: Int
    /// Games are still being checked: "so far".
    var analyzing: Bool
    /// "1870 blitz" when they set a target in onboarding.
    var planTarget: String?
    var onStartOver: () -> Void
    @Environment(AuthStore.self) private var auth
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @State private var confirmStartOver = false
    @State private var emailOpen = false
    @State private var email = ""
    @State private var password = ""

    private var solved: Int { results.filter { $0 }.count }
    /// The link went out: nothing else on the wall.
    private var inboxAddress: String? { emailOpen ? auth.emailAwaitingConfirmation : nil }

    var body: some View {
        VStack(spacing: 0) {
            if !final {
                PCTopBar(title: "Save your plan", leading: .close) { dismiss() }
            }
            if let address = inboxAddress {
                inbox(address)
            } else {
                // Scoped to the wall: on the inbox screen it would override the buttons' own ids.
                wall.accessibilityIdentifier(final ? "guest-wall-final" : "guest-wall")
            }
        }
        .foregroundStyle(PC.ink)
        .pcScreen()
        .pcConfirm(
            isPresented: $confirmStartOver, title: "Use another username?",
            message: "The games and positions found so far are deleted.",
            confirm: "Start over", cancel: "Keep this one", action: onStartOver
        )
        .onAppear {
            auth.errorMessage = nil
            Analytics.capture("signup_wall_shown", [
                "attempted": attempted, "solved": solved, "found": waiting, "final": final,
            ])
        }
    }

    // MARK: The wall

    private var wall: some View {
        ScrollView {
            VStack(spacing: 22) {
                VStack(spacing: 12) {
                    if final, results.count >= attempted, !results.isEmpty {
                        StepProgress(done: results.count, total: max(results.count, DailyLimit.guestFreePositions), results: results)
                            .frame(maxWidth: 260)
                            .padding(.bottom, 4)
                    } else {
                        BrandMark(size: 56)
                    }
                    Text("Save your plan")
                        .font(PCFont.display)
                        .accessibilityIdentifier("sign-in-headline")
                    Text(Self.line(attempted: attempted, target: planTarget, waiting: waiting, analyzing: analyzing))
                        .font(PCFont.body)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("guest-wall-found")
                }
                .multilineTextAlignment(.center)
                .padding(.top, 24)

                if let error = auth.errorMessage {
                    CoachCard(tone: .wrong) { Text(error).font(PCFont.bodyStrong) }
                        .accessibilityIdentifier("sign-in-error")
                }

                VStack(spacing: 12) {
                    WallProviderButton(title: "Continue with Apple", kind: .ink) {
                        Image(systemName: "apple.logo").font(.system(size: 20))
                    } action: {
                        clicked("apple")
                        Task { await auth.signInWithApple() }
                    }
                    WallProviderButton(title: "Continue with Google") {
                        Image("logo-google").resizable().scaledToFit().frame(width: 20, height: 20)
                    } action: {
                        clicked("google")
                        Task { await auth.signIn(with: .google) }
                    }
                    WallProviderButton(title: "Continue with Lichess") {
                        Image("logo-lichess").renderingMode(.template).resizable().scaledToFit().frame(width: 22, height: 22)
                    } action: {
                        clicked("lichess")
                        Task { await auth.signIn(with: .lichess) }
                    }
                    if emailOpen {
                        emailForm.padding(.top, 8)
                    } else {
                        WallProviderButton(title: "Use email") {
                            Glyph(.mail, size: 20)
                        } action: {
                            withAnimation(.easeOut(duration: 0.2)) { emailOpen = true }
                        }
                        .accessibilityIdentifier("guest-wall-email")
                    }
                }
                .disabled(auth.busy)
                .overlay {
                    if auth.busy {
                        PCLoader()
                            .padding(22)
                            .background(PC.bg)
                            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                    }
                }

                VStack(spacing: 4) {
                    Text("By continuing, you agree to our terms and privacy policy.")
                        .font(PCFont.small)
                        .multilineTextAlignment(.center)
                    HStack(spacing: 20) {
                        link("Terms") { openURL(APIConfig.siteURL.appendingPathComponent("terms")) }
                        link("Privacy policy") { openURL(APIConfig.siteURL.appendingPathComponent("privacy")) }
                    }
                    link("Not you? Start over") { confirmStartOver = true }.accessibilityIdentifier("sign-in-footer")
                }
            }
            .padding(.horizontal, 20)
            .padding(.bottom, 24)
        }
        .scrollDismissesKeyboard(.interactively)
    }

    private var emailForm: some View {
        VStack(alignment: .leading, spacing: 12) {
            TextField("Email", text: $email)
                .textContentType(.username)
                .keyboardType(.emailAddress)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .modifier(WallField())
                .accessibilityIdentifier("dev-email")
            SecureField("Password (8 characters or more)", text: $password)
                .textContentType(.newPassword)
                .modifier(WallField())
                .accessibilityIdentifier("dev-password")
            Button("Create account") {
                clicked("email")
                Task { await auth.signInWithEmail(email: email, password: password, createAccount: true) }
            }
            .buttonStyle(.pcPrimary)
            .disabled(!email.contains("@") || password.count < 8 || auth.busy)
            .accessibilityIdentifier("dev-submit")
        }
    }

    // MARK: Check your inbox

    /// The only thing on the wall once the link is out (the web's `sentAsScreen`).
    private func inbox(_ address: String) -> some View {
        VStack(spacing: 16) {
            Spacer()
            Icon(.mail, size: 72)
            Text("Check your inbox")
                .font(PCFont.headingXL)
                .accessibilityAddTraits(.isHeader)
            Text("We sent a link to \(address). Open it to confirm your email, then come back here.")
                .font(PCFont.body)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
            if let error = auth.errorMessage {
                Text(error).font(PCFont.label).foregroundStyle(PC.incorrectText).multilineTextAlignment(.center)
            }
            Spacer()
        }
        .padding(.horizontal, 24)
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("email-check-inbox")
        .safeAreaInset(edge: .bottom, spacing: 0) {
            PCBottomBar(rule: false) {
                Button {
                    // A log-in carries the guest session too: the account takes the guest over.
                    Task { await auth.signInWithEmail(email: address, password: password, createAccount: false) }
                } label: {
                    if auth.busy { PCLoader(size: 22) } else { Text("I've confirmed it") }
                }
                .buttonStyle(.pcPrimary)
                .disabled(auth.busy || password.isEmpty)
                .accessibilityIdentifier("email-confirmed")
                link("Use a different email") {
                    auth.emailAwaitingConfirmation = nil
                    auth.errorMessage = nil
                }
                .accessibilityIdentifier("email-use-another")
            }
        }
    }

    // MARK: Copy

    /// "You're 5 blunders into your plan to 1870 blitz. 12 more blunders are waiting in your games."
    static func line(attempted: Int, target: String?, waiting: Int, analyzing: Bool) -> String {
        let blunders = "\(attempted) blunder\(attempted == 1 ? "" : "s")"
        let progress: String
        if attempted == 0 { progress = "Keep everything you've trained." }
        else if let target { progress = "You're \(blunders) into your plan to \(target)." }
        else { progress = "You're \(blunders) into your plan." }
        let more: String
        if waiting > 0 {
            let n = "\(waiting) more blunder\(waiting == 1 ? "" : "s")"
            more = analyzing
                ? "\(n) found in your games so far."
                : "\(n) \(waiting == 1 ? "is" : "are") waiting in your games."
        } else {
            more = "Your games have plenty more."
        }
        return "\(progress) \(more)"
    }

    private func clicked(_ provider: String) {
        Analytics.capture("signup_wall_clicked", ["provider": provider, "attempted": attempted, "solved": solved])
    }

    private func link(_ title: String, _ action: @escaping () -> Void) -> some View {
        Button(title, action: action)
            .buttonStyle(PCRowButtonStyle())
            .font(PCFont.label)
            .underline()
            .frame(minHeight: PC.tap)
    }
}

/// Same size, same type, logo first (SignInView's provider buttons).
private struct WallProviderButton<Logo: View>: View {
    var title: String
    var kind: PCButtonStyle.Kind = .secondary
    @ViewBuilder var logo: () -> Logo
    var action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 10) {
                logo().frame(width: 24)
                Text(title).font(PCFont.bodyStrong).textCase(nil)
            }
        }
        .buttonStyle(.pc(kind))
        .accessibilityLabel(title)
    }
}

private struct WallField: ViewModifier {
    func body(content: Content) -> some View {
        content
            .font(PCFont.body)
            .padding(.horizontal, 14)
            .frame(minHeight: 52)
            .background(PC.surface)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
    }
}
