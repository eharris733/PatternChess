import SwiftUI

/// Sign in or up: a headline, then Apple / Google / Lichess as three matching
/// buttons, and email behind one more.
struct SignInView: View {
    /// Why the sheet opened (an account wall's line).
    var reason: String? = nil
    var headline = "Welcome back"
    var subline: String? = nil
    /// The guest's five answers, drawn as boxes over the headline.
    var score: [Bool]? = nil
    /// The email form starts on "Create account".
    var startWithSignUp = false
    /// A sign-in button was tapped: "apple" | "google" | "lichess" | "email" (analytics).
    var onProviderTap: ((String) -> Void)? = nil
    /// A text button under everything.
    var footer: (title: String, action: () -> Void)? = nil
    @Environment(AuthStore.self) private var auth
    @Environment(\.openURL) private var openURL
    @State private var showEmail = false

    var body: some View {
        ScrollView {
            VStack(spacing: 22) {
                VStack(spacing: 12) {
                    if let score {
                        StepProgress(done: score.count, total: max(score.count, DailyLimit.guestFreePositions), results: score)
                            .frame(maxWidth: 260)
                            .padding(.bottom, 4)
                    } else {
                        BrandMark(size: 64)
                    }
                    Text(headline)
                        .font(PCFont.display)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("sign-in-headline")
                    if let line = subline ?? reason {
                        Text(line)
                            .font(PCFont.body)
                            .fixedSize(horizontal: false, vertical: true)
                            .accessibilityIdentifier("sign-in-reason")
                    }
                }
                .multilineTextAlignment(.center)
                .padding(.top, 28)

                if let error = auth.errorMessage {
                    CoachCard(tone: .wrong) { Text(error).font(PCFont.bodyStrong) }
                        .accessibilityIdentifier("sign-in-error")
                }

                VStack(spacing: 12) {
                    ProviderButton(title: "Continue with Apple", kind: .ink) {
                        Image(systemName: "apple.logo").font(.system(size: 20))
                    } action: {
                        onProviderTap?("apple")
                        Task { await auth.signInWithApple() }
                    }
                    ProviderButton(title: "Continue with Google") {
                        Image("logo-google").resizable().scaledToFit().frame(width: 20, height: 20)
                    } action: {
                        onProviderTap?("google")
                        Task { await auth.signIn(with: .google) }
                    }
                    ProviderButton(title: "Continue with Lichess") {
                        Image("logo-lichess").renderingMode(.template).resizable().scaledToFit().frame(width: 22, height: 22)
                    } action: {
                        onProviderTap?("lichess")
                        Task { await auth.signIn(with: .lichess) }
                    }
                    if showEmail {
                        EmailSignInForm(create: startWithSignUp, onSubmit: { onProviderTap?("email") })
                            .padding(.top, 8)
                    } else {
                        ProviderButton(title: "Continue with email") {
                            Glyph(.mail, size: 20)
                        } action: { withAnimation(.easeOut(duration: 0.2)) { showEmail = true } }
                        .accessibilityIdentifier("email-continue")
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
                    if let footer { link(footer.title, footer.action).accessibilityIdentifier("sign-in-footer") }
                }
            }
            .foregroundStyle(PC.ink)
            .padding(.horizontal, 20)
            .padding(.bottom, 24)
        }
        .scrollDismissesKeyboard(.interactively)
        .pcScreen()
        .onAppear { auth.errorMessage = nil }
    }

    private func link(_ title: String, _ action: @escaping () -> Void) -> some View {
        Button(title, action: action)
            .buttonStyle(PCRowButtonStyle())
            .font(PCFont.label)
            .underline()
            .frame(minHeight: PC.tap)
    }
}

/// Same size, same type, logo first. Titles stay in sentence case: Apple and
/// Google both ask for that.
private struct ProviderButton<Logo: View>: View {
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

/// Email sign-in (the web's EmailAuthForm): log in or create an account with
/// email + password. A new address is confirmed from the email (it opens in
/// the browser), then the player logs in here. "Forgot password?" emails a
/// reset link to the web's /reset-password. Accessibility ids keep the old
/// debug form's names (UI tests).
private struct EmailSignInForm: View {
    @State var create = false
    var onSubmit: () -> Void = {}
    @Environment(AuthStore.self) private var auth
    @State private var email = ""
    @State private var password = ""
    @State private var resetSentTo: String?
    @State private var resetFailed = false

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if let address = auth.emailAwaitingConfirmation {
                CoachCard {
                    Text("Check your inbox").font(PCFont.headingMD)
                    Text("We sent a link to \(address). Open it to confirm your email, then log in here.").font(PCFont.body)
                }
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("email-check-inbox")
            }
            TextField("Email", text: $email)
                .textContentType(.username)
                .keyboardType(.emailAddress)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .modifier(FormField())
                .accessibilityIdentifier("dev-email")
            SecureField("Password (8 characters or more)", text: $password)
                .textContentType(create ? .newPassword : .password)
                .modifier(FormField())
                .accessibilityIdentifier("dev-password")
            Toggle("New here? Create an account", isOn: $create)
                .toggleStyle(.pc)
                .accessibilityIdentifier("dev-create")
            Button(create ? "Create account" : "Log in") {
                onSubmit()
                resetSentTo = nil
                Task { await auth.signInWithEmail(email: email, password: password, createAccount: create) }
            }
            .buttonStyle(.pcPrimary)
            .disabled(!email.contains("@") || password.count < 8 || auth.busy)
            .accessibilityIdentifier("dev-submit")
            if !create {
                Button("Forgot password?") {
                    let address = email
                    Task {
                        let sent = await auth.requestPasswordReset(email: address)
                        resetSentTo = sent ? address : nil
                        resetFailed = !sent
                    }
                }
                .buttonStyle(PCRowButtonStyle())
                .font(PCFont.label)
                .underline()
                .frame(maxWidth: .infinity, minHeight: PC.tap)
                .opacity(email.contains("@") ? 1 : 0.5)
                .disabled(!email.contains("@"))
                .accessibilityIdentifier("email-forgot")
                if let resetSentTo {
                    Text("If \(resetSentTo) has an account, a reset link is on its way. It works for an hour.")
                        .font(PCFont.small)
                        .accessibilityIdentifier("email-reset-sent")
                } else if resetFailed {
                    Text("We couldn't send the link. Check your connection and try again.")
                        .font(PCFont.small)
                        .foregroundStyle(PC.incorrectText)
                }
            }
            #if DEBUG
            Text(APIConfig.baseURL.absoluteString).font(PCFont.mono(12)).foregroundStyle(PC.textSecondary)
            #endif
        }
        .foregroundStyle(PC.ink)
        // The account exists now: the next step here is logging in.
        .onChange(of: auth.emailAwaitingConfirmation) { _, address in if address != nil { create = false } }
    }
}

private struct FormField: ViewModifier {
    func body(content: Content) -> some View {
        content
            .font(PCFont.body)
            .padding(.horizontal, 14)
            .frame(minHeight: 52)
            .background(PC.surface)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
    }
}
