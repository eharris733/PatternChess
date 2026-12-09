import SwiftUI

/// Account → Flair (the web's FlairPickerModal): cosmetic titles shown next to
/// your name on leaderboards, each unlocked by an achievement, support or the
/// story. Active supporters may wear any but the story titles.
struct FlairPickerView: View {
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @State private var model = AchievementsModel.shared
    @State private var saving: String?
    @State private var failed = false
    var onBack: () -> Void

    var body: some View {
        let flairs = model.flairs(app)
        let unlocked = flairs.filter(\.unlocked).count
        VStack(spacing: 0) {
            PCTopBar(title: "Flair", leading: .back, onLeading: onBack)
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("\(unlocked)/\(flairs.count) unlocked").font(PCFont.mono(14, .bold))
                        Text("Earned by training regularly and putting in the hours. Your pick shows next to your name on leaderboards.")
                            .font(PCFont.body)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .foregroundStyle(PC.ink)
                    if failed {
                        Text("Couldn't save your flair. Try again.")
                            .font(PCFont.bodyStrong)
                            .foregroundStyle(PC.incorrectText)
                    }
                    if !model.ready && model.loading {
                        SkeletonCards(count: 5, height: 56)
                    } else {
                        ForEach(Flair.trackOrder, id: \.self) { track in
                            let items = flairs.filter { $0.def.track == track }
                            if !items.isEmpty {
                                VStack(alignment: .leading, spacing: 8) {
                                    SectionLabel(text: track.label)
                                    ForEach(items) { f in tile(f) }
                                }
                            }
                        }
                    }
                    if Flair.byId(app.profile?.flair) != nil {
                        Button("Show no flair") { Task { await pick(nil) } }
                            .buttonStyle(.pcSecondary)
                            .accessibilityIdentifier("flair-none")
                    }
                }
                .padding(16)
            }
        }
        .task { await model.load(app) }
    }

    private func tile(_ f: EvaluatedFlair) -> some View {
        let selected = app.profile?.flair == f.def.id
        return Button {
            if f.unlocked {
                Task { await pick(f.def.id) }
            } else if f.def.track != .story {
                router.paywall = .item("\(f.def.title) flair")
            }
        } label: {
            HStack(spacing: 12) {
                Icon(f.def.icon.pcIcon, size: 30)
                    .saturation(f.unlocked ? 1 : 0)
                    .opacity(f.unlocked ? 1 : 0.5)
                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 6) {
                        if !f.unlocked { Glyph(.lock, size: 12) }
                        Text(f.def.title).font(PCFont.bodyStrong).foregroundStyle(f.unlocked ? f.def.tone.color : PC.ink)
                    }
                    Text(status(f, selected: selected)).font(PCFont.small).fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 0)
                if saving == f.def.id { PCLoader(size: 18) } else if selected { Glyph(.check, size: 16) }
            }
            .foregroundStyle(PC.ink)
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(selected ? PC.surface3 : PC.surface)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: selected ? 3 : PC.hairline))
        }
        .buttonStyle(PCRowButtonStyle())
        .disabled(saving != nil)
        .accessibilityAddTraits(selected ? .isSelected : [])
        .accessibilityIdentifier("flair-\(f.def.id)")
    }

    private func status(_ f: EvaluatedFlair, selected: Bool) -> String {
        if selected { return "Showing" }
        if f.unlocked { return "Unlocked" }
        if f.def.track == .story { return Rewards.unlockHint(.flair(f.def.id)) ?? "Locked" }
        if let req = f.requirement { return "\(req.def.description) (\(Achievements.progressLabel(req)))" }
        if f.def.track == .supporter { return "For supporters: tap to unlock" }
        return "Locked"
    }

    private func pick(_ id: String?) async {
        failed = false
        saving = id ?? "none"
        defer { saving = nil }
        await app.update([.flair: id.map { .string($0) }])
        if app.updateFailed { failed = true } else { Haptics.select() }
    }
}
