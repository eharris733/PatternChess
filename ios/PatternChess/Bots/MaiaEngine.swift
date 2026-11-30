import ChessKit
import CoreML
import Foundation

/// Maia on the phone: Core ML builds of the web's ONNX nets
/// (Bots/Weights/maia-<net>.mlpackage from scripts/maia/to_coreml.py, which
/// checks them against ONNX Runtime). Input: lc0's 112 planes (`MaiaEncoder`);
/// output: 1858 policy logits. Not chesskit's lc0: chesskit can host only one
/// engine per process (it redirects stdin/stdout and keeps its engine in
/// globals), so a second engine breaks Stockfish.
actor MaiaEngine {
    static let shared = MaiaEngine()

    enum MaiaError: Error { case missingNet(Int), noOutput }

    private var models: [Int: MLModel] = [:]

    /// Xcode compiles each .mlpackage into a .mlmodelc in the bundle.
    static func weightsURL(_ net: Int) -> URL? {
        Bundle.main.url(forResource: "maia-\(net)", withExtension: "mlmodelc")
    }

    private func model(_ net: Int) throws -> MLModel {
        if let m = models[net] { return m }
        guard let url = Self.weightsURL(net) else { throw MaiaError.missingNet(net) }
        let config = MLModelConfiguration()
        config.computeUnits = .cpuAndNeuralEngine
        let m = try MLModel(contentsOf: url, configuration: config)
        models[net] = m
        return m
    }

    /// Maia's odds for every legal move at the end of `history` (FENs from the game's start).
    func policy(net: Int, history: [String]) throws -> [String: Double] {
        guard let fen = history.last else { return [:] }
        let m = try model(net)
        let planes = MaiaEncoder.encode(history: history)
        let input = try MLMultiArray(shape: [1, NSNumber(value: MaiaEncoder.inputPlanes), 8, 8], dataType: .float32)
        planes.withUnsafeBufferPointer { src in
            input.withUnsafeMutableBytes { dst, _ in
                dst.copyMemory(from: UnsafeRawBufferPointer(src))
            }
        }
        let out = try m.prediction(from: MLDictionaryFeatureProvider(dictionary: ["planes": input]))
        guard let policy = out.featureValue(for: "policy")?.multiArrayValue else { throw MaiaError.noOutput }
        var logits = [Float](repeating: 0, count: policy.count)
        for i in 0..<policy.count { logits[i] = policy[i].floatValue }
        let black = ChessLogic.sideToMove(fen) == .black
        return MaiaEncoder.legalPolicy(logits: logits, moves: Self.legalMoves(fen), blackToMove: black)
    }

    /// Every legal move (UCI, promotions spelled out) and whether it castles.
    static func legalMoves(_ fen: String) -> [(uci: String, castle: Bool)] {
        guard let pos = Position(fen: fen) else { return [] }
        let board = Board(position: pos)
        var out: [(String, Bool)] = []
        for piece in pos.pieces where piece.color == pos.sideToMove {
            let from = piece.square.notation
            for to in board.legalMoves(forPieceAt: piece.square) {
                let dest = to.notation
                if piece.kind == .pawn, dest.hasSuffix("8") || dest.hasSuffix("1") {
                    for p in ["q", "r", "b", "n"] { out.append((from + dest + p, false)) }
                } else {
                    let castle = piece.kind == .king && abs(Int(from.first!.asciiValue!) - Int(dest.first!.asciiValue!)) == 2
                    out.append((from + dest, castle))
                }
            }
        }
        return out
    }
}
