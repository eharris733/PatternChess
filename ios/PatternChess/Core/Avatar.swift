import Foundation

/// Pixel avatars: a 16×16 blocky portrait built from a handful of parts. A
/// straight port of src/lib/avatar.ts (same part ids, the same FNV-1a seed for
/// the default avatar, the same pixels), so a player's face matches the web's.
/// `profiles.avatar` NULL means "the default one", generated from the user id.
enum AvatarPart: String, CaseIterable, Sendable {
    case background, skin, hair, hairColor, eyes, mouth, outfit, outfitColor, accessory, back
    /// Only the knight draws these; none = absent.
    case facialHair, cheeks

    /// `AVATAR_PART_LABEL`.
    var label: String {
        switch self {
        case .background: "Background"
        case .skin: "Skin"
        case .hair: "Hair"
        case .hairColor: "Hair colour"
        case .eyes: "Eyes"
        case .mouth: "Mouth"
        case .outfit: "Outfit"
        case .outfitColor: "Outfit colour"
        case .accessory: "Extra"
        case .back: "Wings"
        case .facialHair: "Facial hair"
        case .cheeks: "Cheeks"
        }
    }

    /// Parts whose choices are plain colours (shown as swatches).
    var isColor: Bool { [.background, .skin, .hairColor, .outfitColor].contains(self) }
}

struct AvatarOption: Hashable, Sendable, Decodable {
    var id: String
    var label: String
    /// Swatch colour for colour parts ("#E4C36A").
    var color: String?
}

extension AvatarParts {
    subscript(part: AvatarPart) -> String {
        get {
            switch part {
            case .background: background
            case .skin: skin
            case .hair: hair
            case .hairColor: hairColor
            case .eyes: eyes
            case .mouth: mouth
            case .outfit: outfit
            case .outfitColor: outfitColor
            case .accessory: accessory
            case .back: back
            case .facialHair: facialHair ?? "none"
            case .cheeks: cheeks ?? "none"
            }
        }
        set {
            switch part {
            case .background: background = newValue
            case .skin: skin = newValue
            case .hair: hair = newValue
            case .hairColor: hairColor = newValue
            case .eyes: eyes = newValue
            case .mouth: mouth = newValue
            case .outfit: outfit = newValue
            case .outfitColor: outfitColor = newValue
            case .accessory: accessory = newValue
            case .back: back = newValue
            case .facialHair: facialHair = newValue == "none" ? nil : newValue
            case .cheeks: cheeks = newValue == "none" ? nil : newValue
            }
        }
    }
}

enum Avatar {
    private static func opt(_ id: String, _ label: String, _ color: String? = nil) -> AvatarOption {
        AvatarOption(id: id, label: label, color: color)
    }

    /// `AVATAR_OPTIONS`.
    static let options: [AvatarPart: [AvatarOption]] = [
        .background: [
            opt("gold", "Gold", "#E4C36A"), opt("sky", "Sky", "#9CC9EA"), opt("mint", "Mint", "#A8DDB5"),
            opt("rose", "Rose", "#F0AFC0"), opt("lilac", "Lilac", "#C7B4E8"), opt("sand", "Sand", "#E9D8B4"),
            opt("slate", "Slate", "#8C9AA8"), opt("night", "Night", "#2E3550"),
        ],
        .skin: [
            opt("s1", "Light", "#F8D9C0"), opt("s2", "Fair", "#EEC19E"), opt("s3", "Medium", "#D9A27A"),
            opt("s4", "Tan", "#B97D55"), opt("s5", "Brown", "#8D5A3B"), opt("s6", "Deep", "#5E3B27"),
        ],
        .hair: [
            opt("short", "Short"), opt("spiky", "Spiky"), opt("long", "Long"), opt("bob", "Bob"),
            opt("curly", "Curly"), opt("mohawk", "Mohawk"), opt("bun", "Bun"), opt("none", "None"),
        ],
        .hairColor: [
            opt("black", "Black", "#1F1A17"), opt("brown", "Brown", "#5B3A22"), opt("auburn", "Auburn", "#8E3B1E"),
            opt("blond", "Blond", "#E2B84F"), opt("grey", "Grey", "#A9A9A4"), opt("white", "White", "#F2F0EA"),
            opt("blue", "Blue", "#3A6FD0"), opt("pink", "Pink", "#E070A8"),
        ],
        .eyes: [opt("dots", "Dots"), opt("wide", "Wide"), opt("sleepy", "Sleepy"), opt("wink", "Wink")],
        .mouth: [opt("smile", "Smile"), opt("grin", "Grin"), opt("flat", "Flat"), opt("open", "Surprised")],
        .outfit: [
            opt("tee", "T-shirt"), opt("hoodie", "Hoodie"), opt("collar", "Collar"), opt("suit", "Suit"),
            // Story skins (The Lord of the Board): fixed colours, earned in the story.
            opt("hunter-cloak", "Olweni Hunter Cloak"), opt("angelic-robe", "Angelic"),
            opt("oathkeeper-armor", "Oathkeeper"), opt("fallen-robe", "Fallen Angel"),
        ],
        .outfitColor: [
            opt("gold", "Gold", "#C49B2A"), opt("red", "Red", "#C44536"), opt("blue", "Blue", "#2F5D9E"),
            opt("green", "Green", "#3E8E52"), opt("purple", "Purple", "#7A4FB0"), opt("teal", "Teal", "#2A8C8C"),
            opt("charcoal", "Charcoal", "#3A3A38"), opt("cream", "Cream", "#EFE6CF"),
        ],
        .accessory: [
            opt("none", "None"), opt("glasses", "Glasses"), opt("cap", "Cap"), opt("headband", "Headband"),
            opt("beanie", "Beanie"), opt("shades", "Shades"), opt("eyepatch", "Eyepatch"), opt("crown", "Crown"),
            opt("dispossessed-crown", "Dispossessed Crown"),
        ],
        .back: [opt("none", "None"), opt("angel-wings", "Angel wings"), opt("fallen-wings", "Fallen wings")],
        .facialHair: [opt("none", "None")],
        .cheeks: [opt("none", "None")],
    ]

    /// The face parts with the newer choices (2027-01-01), in the web's order. Offered only
    /// once the server keeps them (`GoldStore.shopOn`); JourneyTests checks them against the web's list.
    private static let faces: [AvatarPart: [AvatarOption]] = [
        .skin: [
            opt("s7", "Porcelain", "#FCE4D8"), opt("s1", "Light", "#F8D9C0"), opt("s2", "Fair", "#EEC19E"),
            opt("s3", "Medium", "#D9A27A"), opt("s8", "Olive", "#C9A26E"), opt("s9", "Golden", "#D08E52"),
            opt("s4", "Tan", "#B97D55"), opt("s5", "Brown", "#8D5A3B"), opt("s10", "Umber", "#6E4126"),
            opt("s6", "Deep", "#5E3B27"), opt("s11", "Very deep", "#4A2C1B"), opt("orc", "Orc green", "#7FAF5A"),
            opt("frost", "Frost blue", "#86AEDC"), opt("lilac", "Lilac", "#B89CDA"), opt("stone", "Stone", "#9C9C95"),
            opt("ghost", "Ghost", "#DCE8E4"),
        ],
        .hair: [
            opt("short", "Short"), opt("spiky", "Spiky"), opt("long", "Long"),
            opt("bob", "Bob"), opt("curly", "Curly"), opt("mohawk", "Mohawk"),
            opt("bun", "Bun"), opt("none", "None"), opt("flowing", "Flowing"),
            opt("ringlets", "Ringlets"), opt("ponytail", "Ponytail"), opt("braid", "Braid"),
            opt("pigtails", "Pigtails"), opt("updo", "Updo"), opt("buzz", "Buzz"),
            opt("afro", "Afro"), opt("sidepart", "Side part"),
        ],
        .hairColor: [
            opt("black", "Black", "#1F1A17"), opt("brown", "Brown", "#5B3A22"), opt("auburn", "Auburn", "#8E3B1E"),
            opt("ginger", "Ginger", "#C5602A"), opt("strawberry", "Strawberry blond", "#E59A6A"), opt("blond", "Blond", "#E2B84F"),
            opt("platinum", "Platinum", "#EDE3C0"), opt("grey", "Grey", "#A9A9A4"), opt("white", "White", "#F2F0EA"),
            opt("red", "Red", "#C8242E"), opt("pink", "Pink", "#E070A8"), opt("purple", "Purple", "#8A4FC8"),
            opt("blue", "Blue", "#3A6FD0"), opt("teal", "Teal", "#2AA39A"), opt("green", "Green", "#4FAE4A"),
        ],
        .eyes: [
            opt("dots", "Dots"), opt("wide", "Wide"), opt("sleepy", "Sleepy"),
            opt("wink", "Wink"), opt("lashes", "Lashes"),
        ],
        .mouth: [
            opt("smile", "Smile"), opt("grin", "Grin"), opt("flat", "Flat"),
            opt("open", "Surprised"), opt("lips", "Lips"), opt("pout", "Pout"),
        ],
        .facialHair: [
            opt("none", "None"), opt("stubble", "Stubble"), opt("moustache", "Moustache"),
            opt("beard", "Beard"), opt("goatee", "Goatee"),
        ],
        .cheeks: [
            opt("none", "None"), opt("blush", "Blush"), opt("freckles", "Freckles"),
            opt("mark", "Beauty mark"),
        ],
    ]
    static func allOptions(_ part: AvatarPart) -> [AvatarOption] { faces[part] ?? options(part) }

    /// The 16×16 portrait has no art for the newer hair; these stand in (`PORTRAIT_HAIR`).
    private static let portraitHair = [
        "flowing": "long", "ringlets": "long", "braid": "long", "ponytail": "short", "pigtails": "bob",
        "updo": "bun", "buzz": "short", "afro": "curly", "sidepart": "short",
    ]

    static func options(_ part: AvatarPart) -> [AvatarOption] { options[part] ?? [] }

    /// `AVATAR_PARTS`: the builder's tab order.
    static let builderParts: [AvatarPart] = [.skin, .hair, .hairColor, .eyes, .mouth, .accessory, .outfit, .outfitColor, .back, .background]

    /// `AVATAR_SKINS`: whole looks with their own colours; the outfit colour doesn't apply.
    static let skins: Set<String> = ["hunter-cloak", "angelic-robe", "oathkeeper-armor", "fallen-robe"]

    static func label(_ part: AvatarPart, _ id: String) -> String {
        options(part).first { $0.id == id }?.label ?? id
    }

    /// FNV-1a 32-bit over UTF-16 code units (JS `charCodeAt`), salted.
    static func hash(_ seed: String, salt: UInt32) -> UInt32 {
        var h: UInt32 = 0x811c_9dc5 ^ salt
        for unit in seed.utf16 {
            h ^= UInt32(unit)
            h = h &* 0x0100_0193
        }
        return h
    }

    /// `defaultAvatar(seed)`: the generated avatar for a player who hasn't built one.
    static func defaultAvatar(_ seed: String) -> AvatarParts {
        let s = seed.isEmpty ? "player" : seed
        func pick(_ part: AvatarPart, _ i: UInt32, _ pool: [String]? = nil) -> String {
            let ids = pool ?? options(part).map(\.id)
            return ids[Int(hash(s, salt: i) % UInt32(ids.count))]
        }
        return AvatarParts(
            background: pick(.background, 1),
            skin: pick(.skin, 2),
            hair: pick(.hair, 3, ["short", "spiky", "long", "bob", "curly", "bun"]),
            hairColor: pick(.hairColor, 4, ["black", "brown", "auburn", "blond", "grey"]),
            eyes: pick(.eyes, 5, ["dots", "wide", "sleepy"]),
            mouth: pick(.mouth, 6, ["smile", "grin", "flat"]),
            outfit: pick(.outfit, 7, ["tee", "hoodie", "collar", "suit"]),
            outfitColor: pick(.outfitColor, 8),
            accessory: pick(.accessory, 9, ["none", "none", "none", "glasses", "cap", "headband"]),
            back: "none"
        )
    }

    /// `sanitizeAvatar`: the avatar when every part is a known id, else nil.
    static func sanitize(_ parts: AvatarParts?) -> AvatarParts? {
        guard let parts else { return nil }
        for part in AvatarPart.allCases where !allOptions(part).contains(where: { $0.id == parts[part] }) {
            return nil
        }
        return parts
    }

    /// `resolveAvatar`: the stored one, or the generated default for `seed` (the player's id).
    static func resolve(_ stored: AvatarParts?, seed: String) -> AvatarParts {
        sanitize(stored) ?? defaultAvatar(seed)
    }

    // MARK: Pixels

    static let grid = 16

    private static func color(_ part: AvatarPart, _ id: String) -> String {
        (options(part).first { $0.id == id } ?? allOptions(part).first { $0.id == id })?.color ?? "#888888"
    }

    /// `shade(hex, amount)`: each channel × (1 + amount), rounded and clamped.
    static func shade(_ hex: String, _ amount: Double) -> String {
        let n = Int(hex.dropFirst(), radix: 16) ?? 0
        func ch(_ shift: Int) -> Int {
            let v = (Double((n >> shift) & 255) * (1 + amount)).rounded(.toNearestOrAwayFromZero)
            return max(0, min(255, Int(v)))
        }
        return "#" + [16, 8, 0].map { String(format: "%02x", ch($0)) }.joined()
    }

    private static let ink = "#1A1A1A"
    private static let white = "#FFFFFF"

    /// `avatarPixels` as a grid: `cells[y][x]` is a "#RRGGBB" colour (never
    /// empty, the background covers everything). Layer order: background,
    /// wings, body, neck, head, face, hair, accessory.
    static func pixels(_ parts: AvatarParts) -> [[String]] {
        var g = Array(repeating: Array(repeating: "", count: grid), count: grid)
        func px(_ x: Int, _ y: Int, _ c: String) {
            if x >= 0, x < grid, y >= 0, y < grid { g[y][x] = c }
        }
        func rect(_ x0: Int, _ y0: Int, _ x1: Int, _ y1: Int, _ c: String) {
            guard y0 <= y1, x0 <= x1 else { return }
            for y in y0...y1 { for x in x0...x1 { px(x, y, c) } }
        }

        let bg = color(.background, parts.background)
        let skin = color(.skin, parts.skin)
        let skinShade = shade(skin, -0.18)
        let hair = color(.hairColor, parts.hairColor)
        let cloth = color(.outfitColor, parts.outfitColor)
        let clothShade = shade(cloth, -0.25)

        rect(0, 0, 15, 15, bg)

        // Wings behind everything else.
        if parts.back == "angel-wings" || parts.back == "fallen-wings" {
            let (wing, line) = parts.back == "angel-wings" ? ("#FFFFFF", "#C9D2E3") : ("#231C26", "#6E1E2A")
            for (y, w) in [(6, 2), (7, 3), (8, 3), (9, 3), (10, 2), (11, 2), (12, 1), (13, 1), (14, 0)] {
                rect(0, y, w, y, wing)
                rect(15 - w, y, 15, y, wing)
            }
            for (y, x) in [(8, 1), (10, 0), (12, 1)] {
                px(x, y, line)
                px(15 - x, y, line)
            }
        }

        // Body + outfit (rows 12–15).
        switch parts.outfit {
        case "hunter-cloak":
            let cloak = "#2F5A3A", dark = "#1E3D27"
            rect(3, 1, 12, 11, dark) // hood behind the head
            rect(4, 1, 11, 1, cloak)
            rect(1, 12, 14, 15, cloak)
            rect(3, 11, 12, 11, cloak)
            for x in [3, 6, 9, 12] { rect(x, 13, x, 15, dark) }
            px(7, 12, "#C49B2A")
            px(8, 12, "#C49B2A")
        case "angelic-robe":
            rect(2, 12, 13, 15, "#F4F1E6")
            rect(5, 12, 10, 12, "#E4B842")
            rect(7, 13, 8, 15, "#E4B842")
            px(3, 15, "#D8D2BF")
            px(12, 15, "#D8D2BF")
        case "oathkeeper-armor":
            rect(2, 12, 13, 15, "#8E98A3")
            rect(1, 12, 3, 13, "#B9C1CA")
            rect(12, 12, 14, 13, "#B9C1CA")
            rect(6, 13, 9, 15, "#5B2A86")
            rect(7, 14, 8, 14, "#E4B842")
            rect(6, 12, 9, 12, "#5E6670")
        case "fallen-robe":
            rect(2, 12, 13, 15, "#6E1414")
            rect(7, 12, 8, 15, "#240808")
            px(5, 12, "#C49B2A")
            px(10, 12, "#C49B2A")
            px(3, 15, "#4A0D0D")
            px(12, 15, "#4A0D0D")
        case "hoodie":
            rect(2, 12, 13, 15, cloth)
            rect(4, 11, 5, 11, clothShade)
            rect(10, 11, 11, 11, clothShade)
            px(6, 13, white); px(9, 13, white)
            px(6, 14, white); px(9, 14, white)
        case "collar":
            rect(3, 12, 12, 15, cloth)
            rect(6, 12, 9, 12, skin)
            px(5, 12, white); px(6, 13, white)
            px(10, 12, white); px(9, 13, white)
        case "suit":
            rect(3, 12, 12, 15, "#2B2B33")
            rect(7, 12, 8, 15, white)
            rect(7, 13, 8, 14, cloth)
            px(6, 12, "#3C3C46")
            px(9, 12, "#3C3C46")
        default: // tee
            rect(3, 12, 12, 15, cloth)
            rect(6, 12, 9, 12, skin)
            px(3, 15, clothShade)
            px(12, 15, clothShade)
        }

        // Neck + head (face 4..11 × 3..10) + ears.
        rect(6, 11, 9, 11, skinShade)
        rect(4, 3, 11, 10, skin)
        px(3, 6, skin); px(3, 7, skinShade)
        px(12, 6, skin); px(12, 7, skinShade)

        // Eyes (row 6) and mouth (rows 8–9).
        switch parts.eyes {
        case "wide":
            rect(5, 4, 6, 4, ink); rect(9, 4, 10, 4, ink)
            rect(5, 5, 5, 6, white); rect(10, 5, 10, 6, white)
            rect(6, 5, 6, 6, ink); rect(9, 5, 9, 6, ink)
        case "sleepy":
            rect(5, 6, 6, 6, ink); rect(9, 6, 10, 6, ink)
        case "wink":
            rect(6, 5, 6, 6, ink); rect(9, 6, 10, 6, ink)
        default: // dots
            rect(6, 5, 6, 6, ink); rect(9, 5, 9, 6, ink)
        }
        switch parts.mouth {
        case "grin":
            rect(6, 8, 9, 8, ink)
            rect(7, 9, 8, 9, white)
            px(6, 9, ink); px(9, 9, ink)
        case "flat":
            rect(7, 9, 8, 9, ink)
        case "open":
            rect(7, 8, 8, 9, ink)
        default: // smile
            px(6, 8, ink); px(9, 8, ink)
            rect(7, 9, 8, 9, ink)
        }

        // Hair.
        switch parts.hair {
        case "short":
            rect(4, 2, 11, 3, hair); px(4, 4, hair); px(11, 4, hair)
        case "spiky":
            for x in [4, 6, 8, 10] { px(x, 1, hair) }
            rect(4, 2, 11, 3, hair); px(4, 4, hair); px(11, 4, hair)
        case "long":
            rect(4, 2, 11, 3, hair)
            rect(3, 3, 3, 11, hair)
            rect(12, 3, 12, 11, hair)
            px(4, 4, hair); px(11, 4, hair)
        case "bob":
            rect(4, 2, 11, 3, hair)
            rect(3, 3, 4, 8, hair)
            rect(11, 3, 12, 8, hair)
        case "curly":
            rect(4, 1, 11, 3, hair)
            for x in [3, 5, 7, 9, 11] { px(x + 1, 0, hair) }
            rect(3, 2, 3, 6, hair)
            rect(12, 2, 12, 6, hair)
            px(5, 3, shade(hair, 0.25))
            px(9, 2, shade(hair, 0.25))
        case "mohawk":
            rect(7, 0, 8, 3, hair)
        case "bun":
            rect(7, 0, 8, 1, hair)
            rect(4, 2, 11, 3, hair); px(4, 4, hair); px(11, 4, hair)
        default: // none
            break
        }

        // Accessory on top.
        switch parts.accessory {
        case "glasses":
            rect(5, 5, 7, 5, ink); rect(8, 5, 10, 5, ink)
            px(5, 6, ink); px(7, 6, ink); px(8, 6, ink); px(10, 6, ink)
        case "shades":
            rect(4, 5, 11, 6, ink)
            px(5, 5, "#4A4A55"); px(9, 5, "#4A4A55")
        case "cap":
            rect(4, 1, 11, 3, cloth)
            rect(1, 3, 6, 3, clothShade)
            px(8, 1, white)
        case "headband":
            rect(4, 3, 11, 3, "#C44536")
            px(12, 4, "#C44536"); px(13, 5, "#C44536")
        case "beanie":
            rect(7, 0, 8, 0, white)
            rect(4, 1, 11, 2, "#2F5D9E")
            rect(4, 3, 11, 3, "#5B83C2")
        case "eyepatch":
            rect(4, 4, 11, 4, ink)
            rect(8, 5, 10, 6, ink)
        case "dispossessed-crown":
            // Tarnished, one point bent: a king's crown with no kingdom.
            px(4, 0, "#B08A2E"); px(7, 0, "#B08A2E"); px(10, 1, "#B08A2E"); px(12, 0, "#B08A2E")
            rect(4, 1, 9, 2, "#B08A2E")
            rect(10, 2, 11, 2, "#B08A2E")
            px(11, 1, "#B08A2E")
            px(5, 2, "#8E1B1B"); px(8, 1, "#8E1B1B"); px(10, 2, "#5A1010")
        case "crown":
            px(4, 0, "#E4B842")
            rect(7, 0, 8, 0, "#E4B842")
            px(11, 0, "#E4B842")
            rect(4, 1, 11, 2, "#E4B842")
            px(6, 2, "#C44536"); px(9, 2, "#2F5D9E")
        default:
            break
        }
        return g
    }

    /// One horizontal run of same-coloured pixels (`PixelRun`).
    struct Run: Hashable, Sendable {
        var x: Int, y: Int, w: Int
        var color: String
    }

    /// `avatarPixels`: the grid as horizontal runs.
    static func runs(_ parts: AvatarParts) -> [Run] {
        let g = pixels(parts)
        var out: [Run] = []
        for y in 0..<grid {
            var x = 0
            while x < grid {
                let c = g[y][x]
                var w = 1
                while x + w < grid, g[y][x + w] == c { w += 1 }
                if !c.isEmpty { out.append(Run(x: x, y: y, w: w, color: c)) }
                x += w
            }
        }
        return out
    }
}
