import SwiftUI

/// The Vault's pixel art (src/components/vault/vaultPixels.tsx): the castle's
/// records, one letter a pixel. Original art.
enum VaultArt {
    /// The records' wooden frame and their parchment.
    static let frame = Color(hex: "#7A5A2E")
    static let parchment = Color(hex: "#EFE4C8")

    private static let base: [Character: Color] = ["O": PC.inkFixed, "w": .white, "g": Color(hex: "#E4B842"), "h": Color(hex: "#A87F1E"), "G": Color(hex: "#FFE48A")]

    private static func palette(_ own: [Character: String]) -> [Character: Color] {
        base.merging(own.mapValues { Color(hex: $0) }) { $1 }
    }

    static func chest(_ width: CGFloat) -> some View {
        LetterPixels(rows: chestRows, colors: palette(["a": "#9A6A3C", "b": "#6E4826", "c": "#C08A55"]), width: width)
    }
    static func brokenSword(_ width: CGFloat) -> some View {
        LetterPixels(rows: swordRows, colors: palette(["a": "#8C939B", "c": "#E4E9EE", "n": "#6E4826"]), width: width)
    }
    static func gem(_ width: CGFloat) -> some View {
        LetterPixels(rows: gemRows, colors: palette(["c": "#0E7490", "a": "#0A5466"]), width: width)
    }

    /// The result as a shield: W green, L red, D steel.
    static func shield(_ outcome: String?, _ width: CGFloat) -> some View {
        let mark: [String], metal: [Character: String]
        switch outcome {
        case "win": (mark, metal) = (["w...w", "w...w", "w.w.w", "w.w.w", ".w.w."], ["a": "#3F9A4D", "b": "#2C6E37", "c": "#6CC07A"])
        case "loss": (mark, metal) = (["w....", "w....", "w....", "w....", "wwwww"], ["a": "#C8341C", "b": "#8E2413", "c": "#E8664F"])
        case "draw": (mark, metal) = (["wwww.", "w...w", "w...w", "w...w", "wwww."], ["a": "#8C939B", "b": "#5E656D", "c": "#B8BEC4"])
        default: (mark, metal) = ([".....", ".....", "wwwww", ".....", "....."], ["a": "#8C939B", "b": "#5E656D", "c": "#B8BEC4"])
        }
        return LetterPixels(rows: stamp(mark), colors: palette(metal), width: width)
    }

    /// The 5×5 letter set into the shield at (3, 3).
    static func stamp(_ mark: [String]) -> [String] {
        shieldRows.enumerated().map { y, row in
            guard mark.indices.contains(y - 3) else { return row }
            var cells = Array(row)
            for (x, ch) in mark[y - 3].enumerated() where ch != "." { cells[3 + x] = ch }
            return String(cells)
        }
    }

    private static let chestRows = [
        "................",
        "..OOOOOOOOOOOO..",
        ".OccccccccccccO.",
        ".OaaaaaaaaaaaaO.",
        ".ObaaaaaaaaaabO.",
        "OOOOOOOOOOOOOOOO",
        "OgggggOGGOgggggO",
        "OOOOOOOggOOOOOOO",
        "OaaaaaOhhOaaaaaO",
        "ObaaaaaOOaaaaabO",
        "OaaaaaaaaaaaaaaO",
        "ObaaaaaaaaaaaabO",
        "OaaaaaaaaaaaaaaO",
        "OggggggggggggggO",
        "OOOOOOOOOOOOOOOO",
        "................",
    ]
    private static let swordRows = [
        ".........Oca",
        "........OcaO",
        "........OaO.",
        "......O..O..",
        ".O...OcO....",
        "OgO.OcaO....",
        ".OgOcaO.....",
        "..OgaO......",
        ".OnOhO......",
        "OnO.OhO.....",
        "gO...O......",
        "O...........",
    ]
    private static let gemRows = [
        "...OOOOOO...",
        "..OwcccccO..",
        ".OwcccccccO.",
        "OOOOOOOOOOOO",
        ".OacccccaaO.",
        "..OacccaaO..",
        "...OaccaO...",
        "....OcaO....",
        ".....OO.....",
    ]
    private static let shieldRows = [
        "OOOOOOOOOOOO",
        "OccccccccccO",
        "OcaaaaaaaabO",
        "OcaaaaaaaabO",
        "OcaaaaaaaabO",
        "OcaaaaaaaabO",
        "OcaaaaaaaabO",
        "OcaaaaaaaabO",
        "OcaaaaaaaabO",
        ".OcaaaaaabO.",
        "..OcaaaabO..",
        "...OcaabO...",
        "....OOOO....",
    ]
}

/// Red, blue and gold pennants along the top of the Vault's header.
struct Bunting: View {
    private static let rows = ["OOOOOO", "OaaaaO", ".OaaO.", "..OO.."]
    private static let colors = ["#B0302A", "#2F4FA0", "#E4B842"].map { Color(hex: $0) }

    var body: some View {
        Canvas { context, size in
            let px: CGFloat = 3, step = px * 7
            context.fill(Path(CGRect(x: 0, y: 0, width: size.width, height: px)), with: .color(PC.inkFixed))
            for i in 0...Int(size.width / step) {
                for (y, row) in Self.rows.enumerated() {
                    for (x, ch) in row.enumerated() where ch != "." {
                        context.fill(Path(CGRect(x: CGFloat(i) * step + CGFloat(x) * px, y: CGFloat(y) * px, width: px, height: px)),
                                     with: .color(ch == "O" ? PC.inkFixed : Self.colors[i % 3]))
                    }
                }
            }
        }
        .frame(height: 12)
        .accessibilityHidden(true)
    }
}
