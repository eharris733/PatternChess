import SwiftUI

/// Email (the web's EmailRemindersSetting): the one reminders switch, the
/// hour, and the add/confirm-address flow for Lichess sign-ins, which share no
/// email address. Reminders are opt-out; every email has a one-click unsubscribe.
struct EmailSection: View {
    @Environment(AppModel.self) private var app
    @Environment(AuthStore.self) private var auth
    @State private var changingAddress = false
    @State private var error: String?

    var body: some View {
        let profile = app.profile
        let contact = profile?.contactEmail.flatMap { $0.isEmpty ? nil : $0 }
        let verified = profile?.contactEmailVerifiedAt != nil
        let signInEmail = SessionUser.isPlaceholderEmail(auth.user?.email) ? nil : auth.user?.email
        let email = contact != nil ? (verified ? contact : nil) : signInEmail
        let pending = contact != nil && !verified && !changingAddress
        AccountSection(title: "Email") {
            if pending, let contact {
                ContactEmailPending(email: contact) { changingAddress = true }
            } else if let email, !changingAddress {
                PCToggleRow(
                    title: "Training reminders and progress updates",
                    detail: "Sent to \(email): a nudge on days you have training due and a weekly progress report. Every email also has a one-click unsubscribe.",
                    isOn: Binding(get: { app.profile?.emailOptIn ?? false }, set: { toggle($0) })
                )
                .accessibilityIdentifier("email-reminders")
                if app.profile?.emailOptIn == true { hourPicker }
                if contact != nil {
                    Button("Use a different address") { changingAddress = true }
                        .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                }
            } else {
                Text(changingAddress
                     ? "Enter the new address. We'll send a confirmation link to it."
                     : "You signed in with Lichess, which doesn't share an email address. Add one to get a nudge on days you have training due and a weekly progress report.")
                    .font(PCFont.body)
                    .fixedSize(horizontal: false, vertical: true)
                ContactEmailForm { changingAddress = false }
            }
            if let error { Text(error).font(PCFont.small).foregroundStyle(PC.incorrectText) }
        }
        .foregroundStyle(PC.ink)
    }

    private var hourPicker: some View {
        let hour = app.profile?.emailHour ?? 18
        return HStack(spacing: 10) {
            Text("Send reminders at").font(PCFont.body)
            Menu {
                Picker("Send reminders at", selection: Binding(get: { hour }, set: { pickHour($0) })) {
                    ForEach(0..<24, id: \.self) { h in Text(Self.hourLabel(h)).tag(h) }
                }
            } label: {
                HStack(spacing: 6) {
                    Text(Self.hourLabel(hour))
                    Glyph(.down, size: 11)
                }
                .font(PCFont.mono(14, .bold))
                .foregroundStyle(PC.ink)
                .padding(.horizontal, 10)
                .frame(minHeight: 36)
                .background(PC.surface)
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.hairline))
            }
            .accessibilityIdentifier("email-hour")
            Text("your time").font(PCFont.small)
        }
    }

    static func hourLabel(_ h: Int) -> String {
        if h == 0 { return "12 am" }
        if h == 12 { return "12 pm" }
        return h < 12 ? "\(h) am" : "\(h - 12) pm"
    }

    private func toggle(_ on: Bool) {
        error = nil
        Task {
            await app.update([.emailOptIn: .bool(on), .emailPromptedAt: .string(ISODate.now())])
            if app.updateFailed { error = "Could not save this setting. Try again in a moment." }
        }
    }

    private func pickHour(_ h: Int) {
        error = nil
        var patch: [ProfileField: RPCValue?] = [.emailHour: .int(h)]
        if app.profile?.timezone == nil { patch[.timezone] = .string(LocalDate.detectTimezone()) }
        Task {
            await app.update(patch)
            if app.updateFailed { error = "Could not save this setting. Try again in a moment." }
        }
    }
}

/// `ContactEmailForm`: saving turns reminders on and mails the confirmation
/// link at once; an address another account owns is refused (409 email_in_use).
struct ContactEmailForm: View {
    @Environment(AppModel.self) private var app
    @State private var address = ""
    @State private var saving = false
    @State private var error: String?
    @FocusState private var focused: Bool
    var onSaved: () -> Void = {}

    private var trimmed: String { address.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var valid: Bool { trimmed.range(of: #"^[^@\s]+@[^@\s]+\.[^@\s]+$"#, options: .regularExpression) != nil }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Email address").font(PCFont.label)
            TextField("you@example.com", text: $address)
                .textContentType(.emailAddress)
                .keyboardType(.emailAddress)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .focused($focused)
                .submitLabel(.send)
                .onSubmit { Task { await submit() } }
                .font(PCFont.body)
                .padding(.horizontal, 12)
                .frame(minHeight: PC.tap)
                .background(PC.surface)
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                .accessibilityIdentifier("contact-email-field")
            if let error { Text(error).font(PCFont.small).foregroundStyle(PC.incorrectText).fixedSize(horizontal: false, vertical: true) }
            Button(saving ? "Saving…" : "Send confirmation link") { Task { await submit() } }
                .buttonStyle(.pcPrimary)
                .disabled(!valid || saving)
                .accessibilityIdentifier("contact-email-submit")
        }
        .foregroundStyle(PC.ink)
    }

    private func submit() async {
        guard valid, !saving else { return }
        saving = true
        error = nil
        defer { saving = false }
        var patch: [ProfileField: RPCValue?] = [
            .contactEmail: .string(trimmed),
            .emailOptIn: .bool(true),
            .emailPromptedAt: .string(ISODate.now()),
        ]
        if app.profile?.timezone == nil { patch[.timezone] = .string(LocalDate.detectTimezone()) }
        do {
            if let p = try await API.updateProfile(patch) { app.apply(profile: p) } else { await app.reloadProfile() }
            focused = false
            address = ""
            onSaved()
        } catch let e as APIError where e.code == "email_in_use" {
            error = "That email already has a PatternChess account. Sign in with Google, then connect Lichess under Profile → Accounts."
        } catch {
            self.error = "Couldn't save that address. Check it and try again."
        }
    }
}

/// "Check your inbox" for a typed-in address, with "Send it again".
private struct ContactEmailPending: View {
    var email: String
    var onChange: () -> Void
    @State private var state: ResendState = .idle

    enum ResendState { case idle, sending, sent, wait, error }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("We sent a confirmation link to **\(email)**. Reminders start once you click it. Nothing there? Check your spam folder, or use a different address.")
                .font(PCFont.body)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("contact-email-pending")
            HStack(spacing: 10) {
                Button(state == .sending ? "Sending…" : "Send it again") { Task { await resend() } }
                    .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                    .disabled(state == .sending)
                    .accessibilityIdentifier("resend-confirm")
                Button("Use a different address", action: onChange)
                    .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
            }
            switch state {
            case .sent: Text("Sent. Check your inbox.").font(PCFont.small)
            case .wait: Text("Wait a minute, then try again.").font(PCFont.small)
            case .error: Text("Couldn't send it. Try again in a moment.").font(PCFont.small).foregroundStyle(PC.incorrectText)
            default: EmptyView()
            }
        }
        .foregroundStyle(PC.ink)
    }

    private func resend() async {
        state = .sending
        do {
            _ = try await API.resendConfirm()
            state = .sent
        } catch let e as APIError where e.status == 429 {
            state = .wait
        } catch {
            state = .error
        }
    }
}
