import SwiftUI

/// The armory (ArmoryPanel.tsx): the knight with its eight slots, what the
/// gear adds, everything owned, and a card for the picked item.
struct ArmoryView: View {
    var state: JourneyState
    var parts: AvatarParts
    var busy: Bool
    /// The tour is on the gear step.
    var spotlight = false
    var onEquip: (String) -> Void
    var onUnequip: (String) -> Void
    var onUpgrade: (String, Bool) -> Void
    var onHide: (String, Bool) -> Void
    var onFace: () -> Void

    @State private var slot: String?
    @State private var picked: String?

    static let slots = ["helm", "armour", "weapon", "shield", "cloak", "boots", "aura", "banner"]
    private static let left = ["helm", "armour", "cloak", "boots"]
    private static let right = ["weapon", "shield", "aura", "banner"]
    private static let slotIcon = ["helm": "kettle-hat", "armour": "hauberk", "weapon": "arming-sword", "shield": "rook-iron-shield",
                                   "cloak": "royal-cloak", "boots": "riding-boots", "aura": "embers", "banner": "board-banner"]
    private static let perkOrder = ["positions", "openings", "endgames", "mastery", "all", "rent", "jumps"]
    private static let rarities = ["common", "uncommon", "rare", "epic", "legendary"]
    private static let numerals = ["", "I", "II", "III", "IV", "V"]

    private struct Entry: Identifiable { var owned: OwnedGear; var item: GearItem; var id: String { item.id } }

    private var all: [Entry] {
        state.items.compactMap { o in JourneyEngine.shared.item(o.id).map { Entry(owned: o, item: $0) } }
            .sorted { a, b in
                let ka = (Self.slots.firstIndex(of: a.item.slot) ?? 9, Self.rarities.firstIndex(of: a.item.rarity) ?? 9, a.id)
                let kb = (Self.slots.firstIndex(of: b.item.slot) ?? 9, Self.rarities.firstIndex(of: b.item.rarity) ?? 9, b.id)
                return ka < kb
            }
    }

    var body: some View {
        let all = all
        let owned = all.filter { slot == nil || $0.item.slot == slot }
        let worn = Dictionary(all.filter(\.owned.equipped).map { ($0.item.slot, $0) }, uniquingKeysWith: { a, _ in a })
        let current = owned.first { $0.id == picked } ?? owned.first
        VStack(alignment: .leading, spacing: 18) {
            knight(worn).tutorialTarget(when: spotlight && unworn(all, worn) == nil)
            adds(unworn(all, worn)).tutorialTarget(when: spotlight && unworn(all, worn) != nil)
            filters
            if owned.isEmpty {
                Text("Nothing here yet. Jump to a square that holds an item.").font(PCFont.body).pcCard()
            } else {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 58, maximum: 72), spacing: 10)], alignment: .leading, spacing: 10) {
                    ForEach(owned) { e in tile(e, selected: e.id == current?.id) }
                }
                if let current { detail(current, worn: worn[current.item.slot]) }
            }
            HStack(spacing: 10) {
                Text("Collection").font(PCFont.label)
                PCProgressBar(value: Double(all.count) / Double(max(1, JourneyEngine.shared.items.count)), height: 12)
                Text("\(all.count) of \(JourneyEngine.shared.items.count)").font(PCFont.mono(14, .bold))
            }
            .accessibilityElement(children: .combine)
        }
        .foregroundStyle(PC.ink)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("armory")
    }

    private func knight(_ worn: [String: Entry]) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("Your knight").font(PCFont.headingMD)
                Spacer(minLength: 8)
                Button("Customize look", action: onFace)
                    .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                    .accessibilityIdentifier("armory-customize-look")
            }
            HStack(alignment: .center, spacing: 8) {
                VStack(spacing: 8) { ForEach(Self.left, id: \.self) { slotBox($0, worn[$0]) } }
                GeometryReader { geo in
                    let side = min(geo.size.width, geo.size.height)
                    PixelPictureView(picture: JourneyEngine.shared.knight(JourneyEngine.shared.shownItems(state), parts, banner: true, levels: Dictionary(state.items.map { ($0.id, $0.level) }) { a, _ in a }), size: side)
                        .background(Color(hex: "#EEF2DA"))
                        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
                VStack(spacing: 8) { ForEach(Self.right, id: \.self) { slotBox($0, worn[$0]) } }
            }
        }
        .pcCard(padding: 12)
    }

    private func slotBox(_ s: String, _ e: Entry?) -> some View {
        let hidden = state.hiddenSlots.contains(s)
        return Button {
            slot = s
            picked = e?.id
            Haptics.select()
        } label: {
            VStack(spacing: 2) {
                ZStack(alignment: .bottomTrailing) {
                    Rectangle().fill(.white)
                    if let e {
                        GearIcon(id: e.id, size: 40, level: e.owned.level).opacity(hidden ? 0.3 : 1).frame(maxWidth: .infinity, maxHeight: .infinity)
                        Text(Self.numerals[min(5, max(0, e.owned.level))]).font(PCFont.mono(12, .bold)).foregroundStyle(PC.inkFixed).padding(2)
                    }
                }
                .frame(width: 56, height: 56)
                .overlay(Rectangle().strokeBorder(e.map { Color(hex: $0.item.color) } ?? PC.ink.opacity(0.4),
                                                  style: StrokeStyle(lineWidth: 3, dash: e == nil ? [5, 4] : [])))
                Text(s.capitalized).font(PCFont.pill).lineLimit(1).minimumScaleFactor(0.9)
            }
            .frame(width: 62)
        }
        .buttonStyle(PCRowButtonStyle())
        .accessibilityLabel("\(s.capitalized): \(e?.item.name ?? "empty")\(hidden ? ", hidden" : "")")
        .accessibilityIdentifier("armory-slot-\(s)")
    }

    /// The best owned item whose slot is empty.
    private func unworn(_ all: [Entry], _ worn: [String: Entry]) -> Entry? {
        guard worn.isEmpty else { return nil }
        return all.max { (Self.rarities.firstIndex(of: $0.item.rarity) ?? 0) < (Self.rarities.firstIndex(of: $1.item.rarity) ?? 0) }
    }

    private func adds(_ unworn: Entry?) -> some View {
        let chips = Self.perkOrder.filter { (state.perks[$0] ?? 0) > 0 }
        return VStack(alignment: .leading, spacing: 8) {
            Text("What your gear adds").font(PCFont.label)
            if let unworn {
                // Gear owned but not worn: say so, and equip it in one press.
                VStack(alignment: .leading, spacing: 10) {
                    Text("You own the \(unworn.item.name) (\(JourneyCopy.perk(unworn.item, level: unworn.owned.level))) but aren't wearing it.")
                        .font(PCFont.body).fixedSize(horizontal: false, vertical: true)
                    Button("Equip your \(unworn.item.name)") { onEquip(unworn.id) }
                        .buttonStyle(.pc(.primary, compact: true)).disabled(busy)
                        .accessibilityIdentifier("armory-equip-nudge")
                }
            } else if chips.isEmpty {
                Text(state.items.isEmpty ? "No gear yet. Your first jump gives you some." : "Nothing worn yet.").font(PCFont.body)
            } else {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 132), spacing: 8)], alignment: .leading, spacing: 8) {
                    ForEach(chips, id: \.self) { k in
                        Text(JourneyCopy.perkChip(k, state.perks[k] ?? 0))
                            .font(PCFont.mono(13, .bold)).lineLimit(1).minimumScaleFactor(0.85)
                            .frame(maxWidth: .infinity, minHeight: 32)
                            .background(PC.surface)
                            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                    }
                }
            }
        }
    }

    private var filters: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 6) {
                filter(nil)
                ForEach(Self.slots, id: \.self) { filter($0) }
            }
        }
    }

    private func filter(_ s: String?) -> some View {
        Button {
            slot = s
            picked = nil
            Haptics.select()
        } label: {
            Group {
                if let s { GearIcon(id: Self.slotIcon[s] ?? "", size: 30) } else { Text("All").font(PCFont.pill).foregroundStyle(slot == nil ? .white : PC.inkFixed) }
            }
            .frame(width: PC.tap, height: PC.tap)
            .background(slot == s ? (s == nil ? PC.inkFixed : Color(hex: "#FFE27A")) : .white)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
        }
        .buttonStyle(PCRowButtonStyle())
        .accessibilityLabel(s?.capitalized ?? "All gear")
        .accessibilityAddTraits(slot == s ? .isSelected : [])
        .accessibilityIdentifier("armory-filter-\(s ?? "all")")
    }

    private func tile(_ e: Entry, selected: Bool) -> some View {
        Button {
            picked = e.id
            Haptics.select()
        } label: {
            GearIcon(id: e.id, size: 48, level: e.owned.level)
                .frame(maxWidth: .infinity).aspectRatio(1, contentMode: .fit)
                .background(selected ? Color(hex: "#FFF0B8") : .white)
                .overlay(Rectangle().strokeBorder(Color(hex: e.item.color), lineWidth: 3))
                .overlay(alignment: .bottomTrailing) {
                    if e.owned.equipped { Text("On").font(PCFont.pill).foregroundStyle(.white).padding(.horizontal, 4).background(PC.inkFixed) }
                }
                .padding(3)
                .overlay { if selected { Rectangle().strokeBorder(PC.ink, lineWidth: PC.border) } }
        }
        .buttonStyle(PCRowButtonStyle())
        .accessibilityLabel("\(e.item.name)\(e.owned.equipped ? ", worn" : "")")
        .accessibilityIdentifier("armory-item-\(e.id)")
    }

    private func detail(_ e: Entry, worn: Entry?) -> some View {
        let level = e.owned.level
        let cost = e.item.upgradeCost(level)
        let hidden = state.hiddenSlots.contains(e.item.slot)
        return VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top, spacing: 12) {
                GearIcon(id: e.id, size: 56, level: level).padding(6).background(.white)
                    .overlay(Rectangle().strokeBorder(Color(hex: e.item.color), lineWidth: 3))
                VStack(alignment: .leading, spacing: 4) {
                    Text("\(e.item.name) \(Self.numerals[min(5, max(0, level))])").font(PCFont.headingMD)
                    Text("\(e.item.rarity.capitalized) \(e.item.slot)").font(PCFont.label)
                    Text(JourneyCopy.perk(e.item, level: level)).font(PCFont.body)
                    if let worn, worn.id != e.id {
                        Text("Replaces \(worn.item.name): \(JourneyCopy.perkChip(worn.item.perk, worn.item.perkValue(worn.owned.level)))").font(PCFont.small)
                            .accessibilityIdentifier("armory-replaces")
                    } else if cost != nil {
                        Text("Next level: \(JourneyCopy.perk(e.item, level: level + 1))").font(PCFont.small)
                    }
                    if let look = e.item.nextLook(level) {
                        Text("New look at level \(Self.numerals[min(5, look)])").font(PCFont.small).accessibilityIdentifier("armory-next-look")
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
            }
            HStack(spacing: 10) {
                if e.owned.equipped {
                    Button("Take off") { onUnequip(e.item.slot) }.buttonStyle(.pcSecondary).accessibilityIdentifier("armory-take-off")
                    Button(hidden ? "Show" : "Hide") { onHide(e.item.slot, !hidden) }
                        .buttonStyle(.pcSecondary)
                        .accessibilityLabel(hidden ? "Show \(e.item.slot)" : "Hide \(e.item.slot). It keeps its perk")
                        .accessibilityIdentifier("armory-hide")
                } else {
                    Button("Equip") { onEquip(e.id) }.buttonStyle(.pcPrimary).accessibilityIdentifier("armory-equip")
                }
            }
            if let cost {
                HStack(spacing: 10) {
                    Button { onUpgrade(e.id, false) } label: {
                        HStack(spacing: 6) { Text("Upgrade"); CoinIcon(size: 16); Text("\(cost)") }
                    }
                    .buttonStyle(.pcSecondary)
                    .disabled(state.gold < cost)
                    .accessibilityLabel("Upgrade for \(cost) gold")
                    .accessibilityIdentifier("armory-upgrade")
                    if state.hammers > 0 {
                        Button { onUpgrade(e.id, true) } label: {
                            HStack(spacing: 6) { PrizeIcon(prize: .hammer, size: 18); Text("Hammer") }
                        }
                        .buttonStyle(.pcSecondary)
                        .accessibilityLabel("Use a hammer")
                        .accessibilityIdentifier("armory-hammer")
                    }
                }
            } else {
                Text("Top level").font(PCFont.label)
            }
        }
        .disabled(busy)
        .pcCard()
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("armory-detail")
    }
}
