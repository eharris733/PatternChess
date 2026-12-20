import SwiftUI

/// Tournaments near the player: where (saved, or a guess that is never written
/// back) and what's listed there.
@MainActor
@Observable
final class EventsModel {
    private var located: EventsLocation?
    private var resolved = false
    private var events: [OtbEvent]?
    private var loadedFor: EventsRegion?
    var saveFailed = false

    func saved(_ app: AppModel) -> EventsRegion? {
        EventRegions.savedRegion(country: app.profile?.eventsCountry, state: app.profile?.eventsState)
    }

    func region(_ app: AppModel) -> EventsRegion? {
        saved(app) ?? EventRegions.guess(locatedCountry: located?.country, locatedRegion: located?.region, timezone: app.tz)
    }

    func load(_ app: AppModel) async {
        guard !app.isSignedOut, app.profile != nil else { return }
        if saved(app) == nil, !resolved { located = try? await API.locateForEvents() }
        resolved = true
        guard let r = region(app), OtbEvents.hasListings(r), r != loadedFor || events == nil else { return }
        loadedFor = r
        events = nil
        let list = try? await OtbEvents.fetch(r)
        if loadedFor == r { events = list }
    }

    /// Quiet until the events service answers, and when it can't be reached.
    func show(_ app: AppModel) -> Bool { resolved && (!OtbEvents.hasListings(region(app)) || events != nil || busy(app)) }

    /// Another place was just picked: keep the row while it loads.
    private func busy(_ app: AppModel) -> Bool { picked && events == nil }
    private var picked = false

    func meetings() -> [OtbEvents.Meeting]? {
        events.map { OtbEvents.nextMeetings($0, today: LocalDate.localDate(tz: LocalDate.detectTimezone())) }
    }

    /// The nearest day's meeting, one with a town if there is one: "Boston, Sep 3".
    func fact(_ app: AppModel) -> String? {
        guard OtbEvents.hasListings(region(app)), let list = meetings(), let first = list.first else { return nil }
        let next = list.first { $0.event.city != nil && $0.next.date == first.next.date } ?? first
        return [next.event.city, OtbEvents.dateRange(next.next.date, next.next.endDate)].compactMap { $0 }.joined(separator: ", ")
    }

    func save(_ r: EventsRegion, app: AppModel) {
        saveFailed = false
        picked = true
        Task {
            await app.update([
                .eventsCountry: .string(r.country),
                .eventsState: r.country == EventRegions.us ? r.state.map { .string($0) } : nil,
            ])
            saveFailed = app.updateFailed
        }
    }
}

/// The opened Tournaments row (UpcomingEventsCard.tsx): the place picker, the
/// next three tournaments and a link to all of them.
struct EventsList: View {
    let model: EventsModel
    let rating: Int?
    @Environment(AppModel.self) private var app
    @Environment(\.openURL) private var openURL

    var body: some View {
        let region = model.region(app)
        let name = region.map(EventRegions.name) ?? ""
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 8) {
                countryMenu(region)
                if region?.country == EventRegions.us { stateMenu(region) }
            }
            if let region, OtbEvents.hasListings(region) {
                if model.saved(app) == nil {
                    VStack(alignment: .leading, spacing: 0) {
                        Text("Showing \(name), from your approximate location.").font(PCFont.small).fixedSize(horizontal: false, vertical: true)
                        RowLink(text: "Save \(name)", id: "events-save") { model.save(region, app: app) }
                    }
                }
                if model.saveFailed { error }
                if let list = model.meetings() {
                    if list.isEmpty {
                        Text("No tournaments listed in \(name) right now.").font(PCFont.body)
                    } else {
                        VStack(spacing: 0) {
                            ForEach(Array(list.prefix(OtbEvents.topN).enumerated()), id: \.element.id) { i, m in
                                if i > 0 { RowDivider() }
                                meeting(m)
                            }
                        }
                    }
                } else {
                    ForEach(0..<3, id: \.self) { _ in Skeleton(height: 40) }
                }
                RowLink(text: "All \(name) tournaments", id: "events-all") { if let u = OtbEvents.pageURL(region) { openURL(u) } }
            } else {
                if model.saveFailed { error }
                Text(region == nil ? "Pick where you play to see tournaments near you."
                    : region?.country == EventRegions.us ? "Pick your state to see tournaments near you."
                    : "No tournaments listed in \(name) yet.")
                    .font(PCFont.body)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private var error: some View {
        Text("Could not save your location. Try again.").font(PCFont.small).foregroundStyle(PC.incorrectText)
    }

    private func meeting(_ m: OtbEvents.Meeting) -> some View {
        let e = m.event
        let round = m.next.round.map { "Rd \($0) of \(m.next.totalRounds ?? $0) · " } ?? ""
        let section = OtbEvents.section(e, rating: rating).map { " · has a \($0) section" } ?? ""
        return Button { if let u = e.url { openURL(u) } } label: {
            HStack(alignment: .center, spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(e.title).font(PCFont.label).lineLimit(2)
                    Text(round + e.clubName + (e.city.map { " · \($0)" } ?? "") + section).font(PCFont.small).lineLimit(2)
                }
                .multilineTextAlignment(.leading)
                Spacer(minLength: 0)
                Text(OtbEvents.dateRange(m.next.date, m.next.endDate)).font(PCFont.mono(13, .semibold)).lineLimit(1).layoutPriority(1)
            }
            .foregroundStyle(PC.ink)
            .padding(.vertical, 8)
            .frame(minHeight: PC.tap)
            .contentShape(Rectangle())
        }
        .buttonStyle(PCRowButtonStyle())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isLink)
        .accessibilityIdentifier("event-row")
    }

    private func countryMenu(_ region: EventsRegion?) -> some View {
        Menu {
            ForEach(EventRegions.countries, id: \.code) { c in
                Button(c.name) {
                    model.save(EventsRegion(country: c.code, state: c.code == EventRegions.us && region?.country == c.code ? region?.state : nil), app: app)
                }
            }
        } label: { menuLabel(region.map { EventRegions.countryName($0.country) } ?? "Pick a country") }
            .accessibilityLabel("Your country")
            .accessibilityIdentifier("events-country")
    }

    private func stateMenu(_ region: EventsRegion?) -> some View {
        Menu {
            ForEach(EventRegions.states, id: \.code) { st in
                Button(st.name) { model.save(EventsRegion(country: EventRegions.us, state: st.code), app: app) }
            }
        } label: { menuLabel(region?.state.map(EventRegions.stateName) ?? "Pick a state") }
            .accessibilityLabel("Your state")
            .accessibilityIdentifier("events-state")
    }

    private func menuLabel(_ text: String) -> some View {
        HStack(spacing: 6) {
            Text(text).lineLimit(1).minimumScaleFactor(0.8)
            Spacer(minLength: 4)
            Glyph(.down, size: 11)
        }
        .font(PCFont.mono(13, .bold))
        .foregroundStyle(PC.ink)
        .padding(.horizontal, 10)
        .frame(maxWidth: .infinity, minHeight: PC.tap)
        .background(PC.surface)
        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.hairline))
    }
}
