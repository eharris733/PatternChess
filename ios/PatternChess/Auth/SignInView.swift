import AuthenticationServices
import SwiftUI

/// First screen for signed-out players: the hero line, then Apple / Google /
/// Lichess (Chessigma's "How do you want to sign in?" sheet, in our look).
struct SignInView: View {
    /// Why the sheet opened (an account wall's line), shown above the hero.
    var reason: String? = nil
    /// The sheet skips the hero board so the sign-in buttons show at once.
    var showsHero = true
    /// Replaces the hero line (the guest wall's "Save your progress").
    var headline: String? = nil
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
                    Text("PatternChess finds the mistakes in your own games and drills them until they stick.")
                        .font(PCFont.body)
                        .foregroundStyle(PC.ink)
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

                    Text("Signing in with Google turns on training reminders by email. You can switch them off any time in your profile or from any email.")
                        .font(PCFont.small)
                        .foregroundStyle(PC.ink)
                        .frame(maxWidth: .infinity, alignment: .leading)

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

                if auth.busy {
                    PCLoader().frame(maxWidth: .infinity)
                }
                if let error = auth.errorMessage {
                    Text(error)
                        .font(PCFont.small)
                        .foregroundStyle(PC.incorrect)
                }

                Text("We store your chess usernames and games. Your email is used only for reminders and motivation, which you can turn off any time, and we never share it.")
                    .font(PCFont.small)
                    .foregroundStyle(PC.ink)

                HStack(spacing: 16) {
                    Button("Terms") { openURL(APIConfig.siteURL.appendingPathComponent("terms")) }
                    Button("Privacy Policy") { openURL(APIConfig.siteURL.appendingPathComponent("privacy")) }
                }
                .font(PCFont.mono(12, .medium))
                .foregroundStyle(PC.accent)

                #if DEBUG
                DevSignInForm(onSubmit: { onProviderTap?("email") })
                #endif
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

#if DEBUG
/// Debug builds only, like the web's DevSignInForm: email/password against a
/// local or preview backend with AUTH_TEST_MODE=1.
private struct DevSignInForm: View {
    var onSubmit: () -> Void = {}
    @Environment(AuthStore.self) private var auth
    @State private var email = ""
    @State private var password = ""
    @State private var create = false

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Local test sign-in")
                .font(PCFont.label)
            Text(APIConfig.baseURL.absoluteString)
                .font(PCFont.mono(11))
                .foregroundStyle(PC.textSecondary)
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
                .textContentType(.password)
                .padding(10)
                .background(PC.surface)
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: 1))
                .accessibilityIdentifier("dev-password")
            Toggle("Create account", isOn: $create)
                .font(PCFont.small)
                .tint(PC.accent)
                .accessibilityIdentifier("dev-create")
            Button(create ? "Create account" : "Sign in") {
                onSubmit()
                Task { await auth.signInWithEmail(email: email, password: password, createAccount: create) }
            }
            .buttonStyle(.pcInk)
            .disabled(email.isEmpty || password.count < 8 || auth.busy)
            .accessibilityIdentifier("dev-submit")
        }
        .pcCard(fill: PC.surface3, shadow: false)
    }
}
#endif
