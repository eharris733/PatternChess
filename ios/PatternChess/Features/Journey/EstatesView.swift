import SwiftUI

/// The estates a knight holds and the rent waiting (EstatesPanel.tsx). Rent
/// pays on a day you trained; up to a week is held.
struct EstatesView: View {
    var state: JourneyState
    var today: String
    var trainedToday: Bool
    var onMap: () -> Void
    var onTrain: () -> Void
    /// Returns what was paid (0: nothing trained yet), nil when it failed.
    var onCollect: () async -> Int?

    @State private var busy = false
    @State private var note: String?

    private struct Held: Identifiable { var id: String; var estate: JourneyEngine.Estate; var place: String; var rent: Int }

    private var held: [Held] {
        let bonus = Double(state.perks["rent"] ?? 0) / 100
        return state.maps.flatMap { m -> [Held] in
            guard let def = JourneyEngine.shared.map(m.id) else { return [] }
            return m.claimed.compactMap { sq in
                guard case .estate(let id)? = def.squares[sq]?.prize, let e = JourneyEngine.shared.estate(id) else { return nil }
                return Held(id: "\(m.id):\(sq)", estate: e, place: "\(def.name) · \(sq)", rent: Int((Double(e.rent) * (1 + bonus)).rounded()))
            }
        }
    }

    var body: some View {
        let held = held
        VStack(alignment: .leading, spacing: 16) {
            if held.isEmpty {
                VStack(alignment: .leading, spacing: 12) {
                    Text("Estates").font(PCFont.headingMD)
                    Text("No estates yet. Estate squares on the map pay rent every day you train.").font(PCFont.body)
                    Button("Go to the map", action: onMap).buttonStyle(.pcPrimary)
                }
                .pcCard()
            } else {
                rent
                Text("You hold \(JourneyCopy.plural(held.count, "estate", "estates"))").font(PCFont.headingMD)
                ForEach(held) { h in
                    HStack(spacing: 12) {
                        PrizeIcon(prize: .estate(h.estate.id), size: 38).padding(4).background(.white)
                            .overlay(Rectangle().strokeBorder(JourneyPalette.frame(.estate("")), lineWidth: 3))
                        VStack(alignment: .leading, spacing: 2) {
                            Text(h.estate.name).font(PCFont.bodyStrong)
                            Text(h.place).font(PCFont.mono(13))
                        }
                        Spacer(minLength: 6)
                        CoinIcon(size: 16)
                        Text("\(h.rent) a day").font(PCFont.mono(14, .bold))
                    }
                    .padding(10)
                    .background(PC.surface)
                    .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                    .accessibilityElement(children: .combine)
                }
            }
        }
        .foregroundStyle(PC.ink)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("estates")
    }

    private var rent: some View {
        let days = state.rentPerDay > 0 ? JourneyEngine.shared.rentDays(state.rentThrough, today: today) : 0
        let waiting = days * state.rentPerDay
        return VStack(alignment: .leading, spacing: 10) {
            Text("Rent").font(PCFont.headingMD)
            row("Rent a day you train", "\(state.rentPerDay)", coin: true)
            row("Days held", "\(days) of \(JourneyEngine.shared.rentHoldDays)")
            row("Waiting", waiting.formatted(), coin: true)
            if let cloak = state.perks["rent"], cloak > 0 { row("Cloak bonus", "+\(cloak)%") }
            Rectangle().fill(PC.ink).frame(height: PC.border)
            if waiting == 0 {
                Text("Collected today").font(PCFont.bodyStrong).accessibilityIdentifier("estates-collected")
            } else if trainedToday {
                Button("Collect \(waiting.formatted()) gold") {
                    busy = true
                    note = nil
                    Task {
                        let paid = await onCollect()
                        busy = false
                        if paid == nil { note = "That didn't go through. Try again." }
                        if paid == 0 { note = "Rent pays on a day you train. Finish a session, then collect." }
                    }
                }
                .buttonStyle(.pcPrimary)
                .disabled(busy)
                .accessibilityIdentifier("estates-collect")
            } else {
                Button("Train today to collect", action: onTrain).buttonStyle(.pcPrimary).accessibilityIdentifier("estates-train")
            }
            if let note { Text(note).font(PCFont.body) }
        }
        .pcCard()
    }

    private func row(_ label: String, _ value: String, coin: Bool = false) -> some View {
        HStack(spacing: 5) {
            Text(label).font(PCFont.body)
            Spacer(minLength: 8)
            if coin { CoinIcon(size: 16) }
            Text(value).font(PCFont.mono(15, .bold))
        }
        .accessibilityElement(children: .combine)
    }
}
