import SwiftUI

// Controls and cards shared by every screen. No stock pickers, switches or
// dialogs: they are rounded and grey next to a square, inked app.

// MARK: - Segmented control

struct PCSegmented<T: Hashable>: View {
    let options: [T]
    @Binding var selection: T
    let label: (T) -> String
    /// The option with something new behind it.
    var dot: T? = nil

    init(options: [T], selection: Binding<T>, dot: T? = nil, label: @escaping (T) -> String) {
        self.options = options
        _selection = selection
        self.dot = dot
        self.label = label
    }

    var body: some View {
        HStack(spacing: 0) {
            ForEach(Array(options.enumerated()), id: \.element) { i, o in
                let on = selection == o
                Button {
                    selection = o
                } label: {
                    Text(label(o))
                        .font(PCFont.mono(14, .semibold, relativeTo: .callout))
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                        .foregroundStyle(on ? PC.paper : PC.ink)
                        .padding(.horizontal, 6)
                        .frame(maxWidth: .infinity, minHeight: PC.tap)
                        .background(on ? PC.ink : PC.surface)
                        .overlay(alignment: .leading) {
                            if i > 0 { Rectangle().fill(PC.ink).frame(width: PC.border) }
                        }
                        .overlay(alignment: .topTrailing) { if dot == o, !on { NewDot().padding(7) } }
                }
                .buttonStyle(PCRowButtonStyle())
                .accessibilityAddTraits(on ? .isSelected : [])
                .accessibilityIdentifier("segment-\(label(o))")
            }
        }
        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
    }
}

/// Something new and not looked at yet.
struct NewDot: View {
    var body: some View {
        Rectangle().fill(PC.action).frame(width: 10, height: 10)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
            .accessibilityHidden(true)
    }
}

// MARK: - Switch

/// A square switch; still a real switch to VoiceOver and UI tests.
struct PCSwitchStyle: ToggleStyle {
    func makeBody(configuration: Configuration) -> some View {
        let on = configuration.isOn
        return Button {
            configuration.isOn.toggle()
        } label: {
            HStack(spacing: 12) {
                configuration.label
                    .font(PCFont.body)
                    .foregroundStyle(PC.ink)
                    .multilineTextAlignment(.leading)
                Spacer(minLength: 8)
                ZStack(alignment: on ? .trailing : .leading) {
                    Rectangle().fill(on ? PC.action : PC.surface3)
                    Rectangle()
                        .fill(PC.surface)
                        .frame(width: 24, height: 28)
                        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                }
                .frame(width: 50, height: 28)
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                .animation(.spring(duration: 0.2), value: on)
            }
            .frame(minHeight: PC.tap)
        }
        .buttonStyle(PCRowButtonStyle())
        .accessibilityRepresentation {
            Toggle(isOn: configuration.$isOn) { configuration.label }
        }
    }
}

extension ToggleStyle where Self == PCSwitchStyle {
    static var pc: PCSwitchStyle { PCSwitchStyle() }
}

// MARK: - Confirmation sheet

/// "Leave this game?" as a bottom sheet in the app's look. The safe choice is
/// the big button; `action` runs after the sheet has gone, so it may present
/// or dismiss other screens.
private struct PCConfirmModifier: ViewModifier {
    @Binding var isPresented: Bool
    var title: String
    var message: String?
    var icon: PCIcon?
    var confirm: String
    var cancel: String
    var destructive: Bool
    var action: () -> Void
    @State private var confirmed = false
    @State private var height: CGFloat = 280

    func body(content: Content) -> some View {
        content
            // Measured before it's shown: a sheet whose height changes while it
            // slides in can close itself.
            .background {
                card.hidden().background(GeometryReader { geo in
                    Color.clear
                        .onAppear { height = geo.size.height }
                        .onChange(of: geo.size.height) { _, h in if !isPresented { height = h } }
                })
            }
            .sheet(isPresented: $isPresented, onDismiss: {
                guard confirmed else { return }
                confirmed = false
                action()
            }) {
                card
                    .overlay(alignment: .top) { Rectangle().fill(PC.ink).frame(height: PC.border) }
                    .frame(maxHeight: .infinity, alignment: .top)
                    .presentationDetents([.height(height)])
                    .presentationCornerRadius(0)
                    .presentationBackground(PC.bg)
            }
    }

    private var card: some View {
        VStack(spacing: 14) {
            if let icon { Icon(icon, size: 64) }
            Text(title).font(PCFont.headingLG).multilineTextAlignment(.center)
            if let message { Text(message).font(PCFont.body).multilineTextAlignment(.center) }
            VStack(spacing: 10) {
                if destructive {
                    Button(cancel) { isPresented = false }
                        .buttonStyle(.pcPrimary)
                        .accessibilityIdentifier("confirm-cancel")
                    Button(confirm) { confirmed = true; isPresented = false }
                        .buttonStyle(.pc(.danger))
                        .accessibilityIdentifier("confirm-action")
                } else {
                    Button(confirm) { confirmed = true; isPresented = false }
                        .buttonStyle(.pcPrimary)
                        .accessibilityIdentifier("confirm-action")
                    Button(cancel) { isPresented = false }
                        .buttonStyle(.pcSecondary)
                        .accessibilityIdentifier("confirm-cancel")
                }
            }
            .padding(.top, 6)
        }
        .foregroundStyle(PC.ink)
        .fixedSize(horizontal: false, vertical: true)
        .padding(.horizontal, 20)
        .padding(.top, 26)
        .padding(.bottom, 12)
        .frame(maxWidth: .infinity)
    }
}

extension View {
    func pcConfirm(
        isPresented: Binding<Bool>,
        title: String,
        message: String? = nil,
        icon: PCIcon? = nil,
        confirm: String,
        cancel: String = "Cancel",
        destructive: Bool = true,
        action: @escaping () -> Void
    ) -> some View {
        modifier(PCConfirmModifier(
            isPresented: isPresented, title: title, message: message, icon: icon,
            confirm: confirm, cancel: cancel, destructive: destructive, action: action
        ))
    }
}

// MARK: - Coach card

/// What the app has to say right now: the PatternChess mark speaking. Prompts,
/// instructions and verdicts under a board all use it.
struct CoachCard<Content: View>: View {
    enum Tone { case neutral, correct, wrong, good }
    var tone: Tone = .neutral
    /// Room above and below the text (the drill tightens it on small phones).
    var inset: CGFloat = 12
    @ViewBuilder var content: () -> Content

    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            Group {
                switch tone {
                case .neutral, .good: BrandMark(size: 40)
                case .correct: Icon(.correct, size: 40)
                case .wrong: Icon(.wrong, size: 40)
                }
            }
            .frame(width: 40, height: 44)
            VStack(alignment: .leading, spacing: 6) { content() }
                .foregroundStyle(PC.ink)
                .padding(.horizontal, 14)
                .padding(.vertical, inset)
                .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
                .background(BubbleShape(tailAtTop: true, tailOffset: 22).fill(PC.surface))
                .overlay(alignment: .top) {
                    if let rule { Rectangle().fill(rule).frame(height: 6) }
                }
                .overlay(BubbleShape(tailAtTop: true, tailOffset: 22).stroke(PC.ink, lineWidth: PC.border))
                .padding(.leading, 10)
                .padding(1)
        }
    }

    private var rule: Color? {
        switch tone {
        case .neutral: nil
        case .correct: PC.correct
        case .wrong: PC.incorrect
        case .good: PC.action
        }
    }
}

// MARK: - Step progress

/// Boxes that fill one by one (onboarding steps, a guest's five positions).
struct StepProgress: View {
    var done: Int
    var total: Int
    /// Per finished step, whether it went well (nil = all gold).
    var results: [Bool]? = nil

    var body: some View {
        HStack(spacing: 5) {
            ForEach(0..<total, id: \.self) { i in
                Rectangle()
                    .fill(fill(i))
                    .frame(height: 12)
                    .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
            }
        }
        .animation(.easeOut(duration: 0.25), value: done)
        .accessibilityElement()
        .accessibilityLabel("Step \(min(done, total)) of \(total)")
    }

    private func fill(_ i: Int) -> Color {
        guard i < done else { return PC.surface }
        if let results, i < results.count { return results[i] ? PC.correct : PC.incorrect }
        return PC.action
    }
}

// MARK: - Tiles

/// An icon, a number and what it counts.
struct StatTile: View {
    var icon: PCIcon
    var value: String
    var label: String
    /// Dim the icon while there's nothing to count.
    var active = true

    var body: some View {
        VStack(spacing: 4) {
            Icon(icon, size: 34)
                .saturation(active ? 1 : 0)
                .opacity(active ? 1 : 0.55)
            Text(value)
                .font(PCFont.mono(22, .semibold, relativeTo: .title3))
                .contentTransition(.numericText())
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            Text(label)
                .font(PCFont.inter(12, .semibold, relativeTo: .caption))
                .multilineTextAlignment(.center)
                .lineLimit(2)
                .minimumScaleFactor(0.8)
        }
        .foregroundStyle(PC.ink)
        .padding(.vertical, 10)
        .padding(.horizontal, 6)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(PC.surface)
        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
        .accessibilityElement(children: .combine)
    }
}

/// A row that leads somewhere, with a glyph in front.
struct PCLinkRow: View {
    var title: String
    var glyph: PCGlyph
    var busy = false
    var action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 12) {
                Glyph(glyph, size: 20).frame(width: 24)
                Text(title).font(PCFont.body).multilineTextAlignment(.leading)
                Spacer()
                if busy { PCLoader(size: 20) } else { Glyph(.forward, size: 14) }
            }
            .foregroundStyle(PC.ink)
            .frame(minHeight: PC.tap)
        }
        .buttonStyle(PCRowButtonStyle())
        .disabled(busy)
    }
}

// MARK: - Skeleton

/// The outline of something on its way: a block that breathes between two
/// surface tones.
struct Skeleton: View {
    var width: CGFloat? = nil
    var height: CGFloat = 16
    @State private var on = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        Rectangle()
            .fill(PC.ink.opacity(on ? 0.16 : 0.07))
            .frame(width: width, height: height)
            .frame(maxWidth: width == nil ? .infinity : nil, alignment: .leading)
            .onAppear {
                guard !reduceMotion else { return }
                withAnimation(.easeInOut(duration: 0.8).repeatForever(autoreverses: true)) { on = true }
            }
            .accessibilityHidden(true)
    }
}

/// A list still loading: card outlines of about the right size.
struct SkeletonCards: View {
    var count = 4
    var height: CGFloat = 40

    var body: some View {
        VStack(spacing: 12) {
            ForEach(0..<count, id: \.self) { _ in
                HStack(spacing: 12) {
                    Skeleton(width: height, height: height)
                    VStack(alignment: .leading, spacing: 8) {
                        Skeleton(width: 160, height: 14)
                        Skeleton(height: 12)
                    }
                }
                .pcCard(padding: 14)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Loading")
    }
}

// MARK: - Bottom bar

/// The action bar pinned to the bottom of a screen (above the keyboard too).
struct PCBottomBar<Content: View>: View {
    var rule = true
    @ViewBuilder var content: () -> Content

    var body: some View {
        VStack(spacing: 10) { content() }
            .padding(.horizontal, PC.gutter)
            .padding(.top, 12)
            .padding(.bottom, 8)
            .frame(maxWidth: .infinity)
            .background(PC.bg.ignoresSafeArea(edges: .bottom))
            .overlay(alignment: .top) {
                if rule { Rectangle().fill(PC.ink).frame(height: PC.border) }
            }
    }
}
