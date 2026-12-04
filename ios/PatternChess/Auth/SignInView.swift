import AuthenticationServices
import SwiftUI

/// The sign-in screen (a sheet from GuestStartView, the walls and the guest
/// sign-up wall): the hero line, then Apple / Google / Lichess and email.
struct SignInView: View {
    /// Why the sheet opened (an account wall's line), shown above the hero.
    var reason: String? = nil
    /// The sheet skips the hero board so the sign-in buttons show at once.
    var showsHero = true
    /// Replaces the hero line and its tagline (the guest wall's "You solved 4 of 5.").
    var headline: String? = nil
    /// The line under `headline` (the guest wall's "3 more… Create a free account…").
    var subline: String? = nil
    /// The email form starts on "Create account" (the guest wall).
    var startWithSignUp = false
    /// A sign-in button was tapped: "apple" | "google" | "lichess" | "email" (analytics).
    var onProviderTap: ((String) -> Void)? = nil
    @Environment(AuthStore.self) private var auth
    @Environment(\.colorScheme) private var scheme
    @Environment(\.openURL) private var openURL

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                BrandLockup(size: 24)
                    .padding(.top, reason == nil ? 24 : 4)

                if let reason {
                    Text(reason)
                        .font(PCFont.label)
                        .foregroundStyle(PC.ink)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 8)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(PC.surface3)
                        .overlay(Rectangle().strokeBorder(PC.accent, lineWidth: PC.border))
                        .accessibilityIdentifier("sign-in-reason")
                }

                VStack(alignment: .leading, spacing: 10) {
                    Text(headline ?? "Stop procrastinating your improvement")
                        .font(PCFont.headingXL)
                        .foregroundStyle(PC.ink)
                        .fixedSize(horizontal: false, vertical: true)
                    Text(headline == nil ? "PatternChess finds the mistakes in your own games and drills them until they stick." : (subline ?? ""))
                        .font(PCFont.body)
                        .foregroundStyle(PC.ink)
                        .fixedSize(horizontal: false, vertical: true)
                }

                if showsHero { HeroBoard() }

                VStack(spacing: 12) {
                    SignInWithAppleButton(.continue) { request in
                        onProviderTap?("apple")
                        auth.prepareAppleRequest(request)
                    } onCompletion: { result in
                        Task { await auth.completeApple(result) }
                    }
                    .signInWithAppleButtonStyle(scheme == .dark ? .white : .black)
                    .frame(height: 50)
                    .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))

                    Button {
                        onProviderTap?("google")
                        Task { await auth.signIn(with: .google) }
                    } label: {
                        Label("Continue with Google", systemImage: "g.circle.fill")
                    }
                    .buttonStyle(.pcPrimary)

                    Button {
                        onProviderTap?("lichess")
                        Task { await auth.signIn(with: .lichess) }
                    } label: {
                        HStack(spacing: 8) {
                            Image("logo-lichess").renderingMode(.template).resizable().frame(width: 18, height: 18)
                            Text("Continue with Lichess")
                        }
                    }
                    .buttonStyle(.pcSecondary)
                }
                .disabled(auth.busy)

                HStack(spacing: 10) {
                    Rectangle().fill(PC.ink.opacity(0.3)).frame(height: 1)
                    Text("or").font(PCFont.small)
                    Rectangle().fill(PC.ink.opacity(0.3)).frame(height: 1)
                }
                .foregroundStyle(PC.ink)
                .accessibilityHidden(true)
                EmailSignInForm(create: startWithSignUp, onSubmit: { onProviderTap?("email") })

                if auth.busy {
                    PCLoader().frame(maxWidth: .infinity)
                }
                if let error = auth.errorMessage {
                    Text(error)
                        .font(PCFont.small)
                        .foregroundStyle(PC.incorrect)
                }

                Text("By continuing, you agree to our terms and privacy policy.")
                    .font(PCFont.small)
                    .foregroundStyle(PC.ink)

                HStack(spacing: 16) {
                    Button("Terms") { openURL(APIConfig.siteURL.appendingPathComponent("terms")) }
                    Button("Privacy Policy") { openURL(APIConfig.siteURL.appendingPathComponent("privacy")) }
                }
                .font(PCFont.mono(12, .medium))
                .foregroundStyle(PC.accent)
            }
            .padding(20)
        }
        .pcScreen()
    }
}

/// A static board for the welcome screen: a classic fork, the kind of moment
/// PatternChess finds in your games.
private struct HeroBoard: View {
    var body: some View {
        ChessBoardView(
            fen: "r1bqk2r/pppp1ppp/2n2n2/2b1p1N1/2B1P3/8/PPPP1PPP/RNBQK2R w KQkq - 6 5",
            lastMove: UCIMove("f8c5"),
            arrows: [BoardArrow(from: "g5", to: "f7", color: PC.accent.opacity(0.85))]
        )
        .frame(maxWidth: 360)
        .frame(maxWidth: .infinity)
        .background(Rectangle().fill(PC.ink).offset(x: PC.shadowOffset, y: PC.shadowOffset))
    }
}

/// Email sign-in (2026-12-03, the web's EmailAuthForm): log in or create an
/// account with email + password. A new address is confirmed from the email
/// (it opens in the browser), then the player logs in here. "Forgot password?"
/// emails a reset link to the web's /reset-password. Accessibility ids keep the
/// old debug form's names (UI tests).
private struct EmailSignInForm: View {
    @State var create = false
    var onSubmit: () -> Void = {}
    @Environment(AuthStore.self) private var auth
    @State private var email = ""
    @State private var password = ""
    @State private var resetSentTo: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if let address = auth.emailAwaitingConfirmation {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Check your inbox").font(PCFont.label)
                    Text("We sent a link to \(address). Open it to confirm your email, then log in here.")
                        .font(PCFont.small)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("email-check-inbox")
            }
            TextField("Email", text: $email)
                .textContentType(.username)
                .keyboardType(.emailAddress)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .padding(10)
                .background(PC.surface)
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: 1))
                .accessibilityIdentifier("dev-email")
            SecureField("Password", text: $password)
                .textContentType(create ? .newPassword : .password)
                .padding(10)
                .background(PC.surface)
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: 1))
                .accessibilityIdentifier("dev-password")
            Toggle("New here? Create an account", isOn: $create)
                .font(PCFont.small)
                .tint(PC.accent)
                .accessibilityIdentifier("dev-create")
            Button(create ? "Create account" : "Log in") {
                onSubmit()
                resetSentTo = nil
                Task { await auth.signInWithEmail(email: email, password: password, createAccount: create) }
            }
            .buttonStyle(.pcSecondary)
            .disabled(!email.contains("@") || password.count < 8 || auth.busy)
            .accessibilityIdentifier("dev-submit")
            if !create {
                Button("Forgot password?") {
                    let address = email
                    Task { if await auth.requestPasswordReset(email: address) { resetSentTo = address } }
                }
                .font(PCFont.mono(12, .medium))
                .foregroundStyle(PC.accent)
                .disabled(!email.contains("@"))
                .accessibilityIdentifier("email-forgot")
                if let resetSentTo {
                    Text("If \(resetSentTo) has an account, a reset link is on its way. It works for an hour.")
                        .font(PCFont.small)
                        .accessibilityIdentifier("email-reset-sent")
                }
            }
            #if DEBUG
            Text(APIConfig.baseURL.absoluteString)
                .font(PCFont.mono(11))
                .foregroundStyle(PC.textSecondary)
            #endif
        }
        .foregroundStyle(PC.ink)
    }
}
