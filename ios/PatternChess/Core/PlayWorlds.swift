import Foundation

/// The places on Play's two maps (src/bots/worlds.ts): each villain's corner
/// of Checkham City with the clue they leave behind, and where every story
/// challenger waits. Captions and clue lines come from the bots' own text.
enum PlayWorlds {
    struct CityPlace: Equatable {
        let place: String
        /// What the evidence row shows once the villain is beaten.
        let clue: String
    }

    static let cityPlaces: [String: CityPlace] = [
        "pawnguin": .init(place: "The docks", clue: "Seed packet"),
        "poisoned-pawn": .init(place: "The greenhouse", clue: "Stolen diamond"),
        "en-purrsant": .init(place: "The museum", clue: "Riddle on the glass"),
        "rookler": .init(place: "The clock tower", clue: "Two-faced coin"),
        "two-knights": .init(place: "The alley", clue: "Split coin"),
        "queen-octopus": .init(place: "The harbour", clue: "Business card"),
        "smothered-mate": .init(place: "The penthouse", clue: "Jester’s bell"),
        "clown-with-the-crown": .init(place: "The throne", clue: "The crown"),
    ]

    static let storyPlaces: [String: String] = [
        "radomir": "The village",
        "loche": "The forest",
        "ida-valaris": "The classroom",
        "graegan": "The night woods",
        "aeryn": "The keep",
        "lord-brun": "Dallenhorn",
        "malluk": "The sky opens",
        "imogen": "The messenger",
        "lady-imatra": "The planes of chaos",
        "apollyon": "The Ninth Gate",
    ]

    /// Splits after `.`, `!` or `?` (and a closing quote) followed by a space.
    static func sentences(_ text: String) -> [String] {
        var out: [String] = []
        var current = ""
        var previous: [Character] = []
        for ch in text {
            let ends = previous.last.map { ".!?".contains($0) } == true
                || (previous.count == 2 && "\"”".contains(previous[1]) && ".!?".contains(previous[0]))
            if ch.isWhitespace, ends || current.isEmpty {
                if !current.isEmpty { out.append(current); current = "" }
            } else {
                current.append(ch)
            }
            previous = Array((previous + [ch]).suffix(2))
        }
        if !current.isEmpty { out.append(current) }
        return out
    }

    /// A panel's caption: the first sentence of the villain's intro.
    static func caption(_ intro: String) -> String { sentences(intro).first ?? intro }
    /// How the clue turned up: the last sentence of the villain's defeat.
    static func clueLine(_ defeat: String) -> String { sentences(defeat).last ?? defeat }
}

/// Opening a pathway takes you to where you are (`useArrival` in
/// src/components/play/Pathway.tsx): the first visit since launch shows the
/// top, then glides down; later visits open there. Back from a first win it
/// starts at the opponent you just beat, then glides to the next one.
enum PathwayArrival {
    struct Plan: Equatable {
        /// Stand here at once (nil: stay at the top).
        var start: String?
        /// Then glide here after `delay`.
        var glide: String?
        var delay: Double = 0
    }

    static func plan(firstVisit: Bool, won: String?, here: String?, reduceMotion: Bool) -> Plan {
        if let won { return reduceMotion ? Plan(start: here ?? won) : Plan(start: won, glide: here, delay: 1.2) }
        if !firstVisit || reduceMotion { return Plan(start: here) }
        return Plan(glide: here, delay: 0.7)
    }

    /// Pathways already visited since the app launched.
    @MainActor static var visited: Set<PathwayId> = []
}
