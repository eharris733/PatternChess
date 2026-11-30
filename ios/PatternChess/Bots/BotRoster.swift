import Foundation

/// The bot ladder (src/bots/roster.json, bundled as-is; rules from
/// src/bots/roster.ts — change both sides together). You are Bishopman; each
/// villain is a Maia net with a style, quotes and comic panels.
struct BotStyle: Decodable, Equatable {
    var sharpness: Double
    var piece: [String: Double]?
    var capture: Double?
    var check: Double?
    var wildSharpness: Double?
    /// Villains below the 1100 net: the chance per move of a slip (`MaiaPolicy.slip`).
    var blunderRate: Double?
}

enum QuoteKind: String { case greet, check, botCapture, yourCapture, win, loss, draw }

struct Bot: Decodable, Identifiable, Equatable {
    let id: String
    let name: String
    let elo: Int
    let net: Int
    let color: String
    let tagline: String
    let style: BotStyle
    let intro: String
    let defeat: String
    let quotes: [String: [String]]

    func quote(_ kind: QuoteKind) -> String { quotes[kind.rawValue]?.randomElement() ?? "" }
}

struct BotHero: Decodable {
    let id: String
    let name: String
    let tagline: String
    let quotes: [String: [String]]

    func quote(_ kind: String) -> String { quotes[kind]?.randomElement() ?? "" }
}

struct BotRoster: Decodable {
    let hero: BotHero
    let city: String
    let bots: [Bot]

    /// `FREE_BOTS`: the first two villains are open to everyone.
    static let freeBots = 2

    static let shared: BotRoster = {
        guard let url = Bundle.main.url(forResource: "roster", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let roster = try? JSONDecoder().decode(BotRoster.self, from: data)
        else { fatalError("roster.json missing from the bundle") }
        return roster
    }()

    func bot(_ id: String) -> Bot? { bots.first { $0.id == id } }
    func index(_ id: String) -> Int? { bots.firstIndex { $0.id == id } }

    /// `isBotUnlocked`: one of the first two, the one after a beaten villain, or any for a supporter.
    func isUnlocked(_ id: String, beaten: Set<String>, supporter: Bool) -> Bool {
        guard let i = index(id) else { return false }
        if supporter || i < Self.freeBots { return true }
        return beaten.contains(bots[i - 1].id)
    }

    /// `nextBot`: the first villain not yet beaten.
    func next(beaten: Set<String>) -> Bot? { bots.first { !beaten.contains($0.id) } }
}
