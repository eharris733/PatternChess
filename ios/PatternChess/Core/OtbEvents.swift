import Foundation

/// Over-the-board tournaments from events.patternchess.com. Ports
/// src/services/eventsApiService.ts and the list rules in UpcomingEventsCard.tsx.
struct OtbEvent: Identifiable, Equatable, Sendable {
    /// One meeting day; a weekend block stays one occurrence.
    struct Occurrence: Equatable, Sendable {
        var date: String
        var endDate: String
        var round: Int?
        var totalRounds: Int?
    }

    var id: Int
    var title: String
    var clubName: String
    var city: String?
    var occurrences: [Occurrence]
    var sections: [String]

    var url: URL? { URL(string: "\(OtbEvents.site)/events/\(id)") }
}

enum OtbEvents {
    static let site = "https://events.patternchess.com"
    static let topN = 3
    /// A longer "occurrence" is a season-long listing, not a tournament day.
    static let maxBlockDays = 31

    // MARK: Regions (src/lib/eventRegions.ts)

    private static let slugs = [
        "US": "", "CA": "canada", "GB-ENG": "england", "GB-SCT": "scotland", "GB-WLS": "wales", "IE": "ireland",
        "AU": "australia", "NZ": "new-zealand", "IN": "india", "ZA": "south-africa", "DE": "germany",
        "FR": "france", "ES": "spain", "NL": "netherlands",
    ]

    /// `regionHasListings`: a covered country; a state in the US.
    static func hasListings(_ r: EventsRegion?) -> Bool {
        guard let r, EventRegions.isCountryCode(r.country) else { return false }
        return r.country != EventRegions.us || r.state != nil
    }

    static func apiURL(_ r: EventsRegion) -> URL? {
        var c = URLComponents(string: "\(site)/api/events")
        c?.queryItems = [r.country == EventRegions.us && r.state != nil
            ? URLQueryItem(name: "state", value: r.state) : URLQueryItem(name: "country", value: r.country)]
        return c?.url
    }

    /// The region's page (/ma, /canada).
    static func pageURL(_ r: EventsRegion) -> URL? {
        if r.country == EventRegions.us, let st = r.state { return URL(string: "\(site)/\(st.lowercased())") }
        return URL(string: "\(site)/\(slugs[r.country] ?? "")")
    }

    // MARK: Rows

    private struct Row: Decodable {
        struct Occ: Decodable { var date: String; var end_date: String?; var round: Int?; var total_rounds: Int? }
        var id: Int
        var title: String
        var club_name: String?
        var club_city: String?
        var event_city: String?
        var status: String?
        var start_date: String
        var end_date: String?
        var occurrences: [Occ]?
        var sections: String?
    }
    private struct Body: Decodable { var data: [Lossy] }
    /// One odd row never empties the list.
    private struct Lossy: Decodable {
        var row: Row?
        init(from decoder: Decoder) throws { row = try? Row(from: decoder) }
    }

    static func decode(_ data: Data) throws -> [OtbEvent] {
        try JSONDecoder().decode(Body.self, from: data).data.compactMap(\.row).filter { $0.status != "cancelled" }.map { r in
            let end = r.end_date ?? r.start_date
            let occ = (r.occurrences ?? []).map {
                OtbEvent.Occurrence(date: $0.date, endDate: $0.end_date ?? $0.date, round: $0.round, totalRounds: $0.total_rounds)
            }
            let sections = r.sections.flatMap { try? JSONDecoder().decode([JSONValue].self, from: Data($0.utf8)) } ?? []
            let city = [r.event_city, r.club_city].compactMap { $0 }.first { !$0.isEmpty }
            return OtbEvent(id: r.id, title: r.title, clubName: r.club_name ?? "", city: city,
                            occurrences: occ.isEmpty ? expand(start: r.start_date, end: end) : occ, sections: sections.compactMap(\.stringValue))
        }
    }

    private static let iso: DateFormatter = {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone(identifier: "UTC")
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()

    private static func span(_ start: String, _ end: String) -> Int {
        guard let a = iso.date(from: start), let b = iso.date(from: end) else { return 0 }
        return Int((b.timeIntervalSince(a) / 86_400).rounded())
    }

    /// `expandOccurrences`: whole weeks (at most 12 rounds) are a weekly series.
    static func expand(start: String, end: String) -> [OtbEvent.Occurrence] {
        let days = span(start, end)
        if days > 0, days % 7 == 0, days / 7 + 1 <= 12, let first = iso.date(from: start) {
            let total = days / 7 + 1
            return (0..<total).map { i in
                let d = iso.string(from: first.addingTimeInterval(Double(i) * 7 * 86_400))
                return .init(date: d, endDate: d, round: i + 1, totalRounds: total)
            }
        }
        return [.init(date: start, endDate: end, round: nil, totalRounds: nil)]
    }

    struct Meeting: Identifiable, Equatable {
        var event: OtbEvent
        var next: OtbEvent.Occurrence
        var id: Int { event.id }
    }

    /// `nextMeetings`: each event's next day, nearest first; one under way counts as today.
    static func nextMeetings(_ events: [OtbEvent], today: String) -> [Meeting] {
        events.compactMap { e -> Meeting? in
            guard let next = e.occurrences.first(where: { $0.endDate >= today }), span(next.date, next.endDate) <= maxBlockDays else { return nil }
            return Meeting(event: e, next: next)
        }
        .enumerated()
        .sorted { (max($0.element.next.date, today), $0.offset) < (max($1.element.next.date, today), $1.offset) }
        .map(\.element)
    }

    private static let months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

    /// `formatDateRange`: "Sep 3", "Aug 5–26", "Aug 30 – Sep 2".
    static func dateRange(_ start: String, _ end: String) -> String {
        func md(_ s: String) -> (m: Int, d: Int)? {
            let p = s.split(separator: "-").compactMap { Int($0) }
            return p.count == 3 && (1...12).contains(p[1]) ? (p[1], p[2]) : nil
        }
        guard let a = md(start) else { return start }
        let from = "\(months[a.m - 1]) \(a.d)"
        guard start != end, let b = md(end) else { return from }
        return a.m == b.m ? "\(from)–\(b.d)" : "\(from) – \(months[b.m - 1]) \(b.d)"
    }

    /// `matchingSection`: the tightest U-section the rating qualifies for.
    static func section(_ event: OtbEvent, rating: Int?) -> String? {
        guard let rating else { return nil }
        return event.sections.compactMap { s -> (String, Int)? in
            guard s.first?.uppercased() == "U", (4...5).contains(s.count), let limit = Int(s.dropFirst()), rating < limit else { return nil }
            return (s, limit)
        }.min { $0.1 < $1.1 }?.0
    }

    static func fetch(_ r: EventsRegion) async throws -> [OtbEvent] {
        guard let url = apiURL(r) else { return [] }
        let (data, response) = try await URLSession.shared.data(from: url)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
        return try decode(data)
    }
}
