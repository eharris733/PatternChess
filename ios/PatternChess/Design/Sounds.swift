import AVFoundation
import Foundation

/// App sounds, synthesized like the web's src/lib/sounds.ts (no audio files;
/// the Lichess sets are AGPL). Each sound is rendered once into a PCM buffer
/// and played through one AVAudioEngine:
///
///   move        soft wooden tap (filtered noise burst)
///   capture     heavier, lower tap with a second knock
///   check       tap plus a short bright ping
///   correct     rising C5 → E5 → G5
///   incorrect   falling A3 → F#3
///   achievement C5 → E5 → G5 → C6 fanfare
///
/// Best-effort and silent on any failure. Uses the ambient session, so the
/// ring/silent switch mutes it and other audio keeps playing.
@MainActor
enum Sounds {
    enum Kind: CaseIterable { case move, capture, check, correct, incorrect, achievement }

    /// `profiles.sounds_enabled` (set from the profile in SignedInRoot).
    static var enabled = true

    private static let rate: Double = 44_100
    private static var engine: AVAudioEngine?
    private static var player: AVAudioPlayerNode?
    private static var buffers: [Kind: AVAudioPCMBuffer] = [:]
    private static var failed = false

    static func play(_ kind: Kind) {
        guard enabled, !failed else { return }
        guard let player = startIfNeeded(), let buffer = buffers[kind] else { return }
        player.scheduleBuffer(buffer, at: nil, options: [], completionHandler: nil)
        if !player.isPlaying { player.play() }
    }

    /// Move / capture / check for a position change, from the piece count and check flag.
    static func playMove(capture: Bool, check: Bool) {
        play(check ? .check : capture ? .capture : .move)
    }

    private static func startIfNeeded() -> AVAudioPlayerNode? {
        if let player, engine?.isRunning == true { return player }
        do {
            try AVAudioSession.sharedInstance().setCategory(.ambient, options: [.mixWithOthers])
            try AVAudioSession.sharedInstance().setActive(true)
            let engine = AVAudioEngine()
            let player = AVAudioPlayerNode()
            guard let format = AVAudioFormat(standardFormatWithSampleRate: rate, channels: 1) else { failed = true; return nil }
            engine.attach(player)
            engine.connect(player, to: engine.mainMixerNode, format: format)
            try engine.start()
            if buffers.isEmpty {
                for kind in Kind.allCases { buffers[kind] = render(kind, format: format) }
            }
            self.engine = engine
            self.player = player
            return player
        } catch {
            failed = true
            return nil
        }
    }

    // MARK: Synthesis (mirrors tap() / tones() in sounds.ts)

    private static func render(_ kind: Kind, format: AVAudioFormat) -> AVAudioPCMBuffer? {
        var out = [Float](repeating: 0, count: Int(rate * 0.75))
        switch kind {
        case .move:
            tap(&out, at: 0, cutoff: 1400, seconds: 0.07, gain: 0.5)
        case .capture:
            tap(&out, at: 0, cutoff: 700, seconds: 0.11, gain: 0.7, q: 2)
            tap(&out, at: 0.045, cutoff: 1100, seconds: 0.07, gain: 0.35)
        case .check:
            tap(&out, at: 0, cutoff: 1400, seconds: 0.07, gain: 0.45)
            tones(&out, [(1318.5, 0.01)], seconds: 0.16, sine: true, gain: 0.12)
        case .correct:
            tones(&out, [(523.25, 0), (659.25, 0.08), (783.99, 0.16)], seconds: 0.16)
        case .incorrect:
            tones(&out, [(220, 0), (185, 0.13)], seconds: 0.22, sine: true, gain: 0.2)
        case .achievement:
            tones(&out, [(523.25, 0), (659.25, 0.1), (783.99, 0.2), (1046.5, 0.32)], seconds: 0.24)
        }
        // Trim trailing silence.
        var end = out.count
        while end > 1 && abs(out[end - 1]) < 0.0001 { end -= 1 }
        guard let buf = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(end)) else { return nil }
        buf.frameLength = AVAudioFrameCount(end)
        if let ch = buf.floatChannelData?[0] {
            for i in 0..<end { ch[i] = max(-1, min(1, out[i])) }
        }
        return buf
    }

    /// Exponential attack (4 ms / 12 ms) then exponential decay, like the
    /// Web Audio ramps from 0.0001.
    private static func envelope(_ t: Double, attack: Double, length: Double, peak: Double) -> Double {
        let floor = 0.0001
        if t < 0 || t > length { return 0 }
        if t < attack { return floor * pow(peak / floor, t / attack) }
        return peak * pow(floor / peak, (t - attack) / (length - attack))
    }

    /// A filtered noise burst: the "piece on wood" tap (RBJ low-pass biquad).
    private static func tap(_ out: inout [Float], at: Double, cutoff: Double, seconds: Double, gain: Double, q: Double = 1.2) {
        let w0 = 2 * Double.pi * cutoff / rate
        let alpha = sin(w0) / (2 * q)
        let cosw = cos(w0)
        let a0 = 1 + alpha
        let b0 = (1 - cosw) / 2 / a0, b1 = (1 - cosw) / a0, b2 = (1 - cosw) / 2 / a0
        let a1 = -2 * cosw / a0, a2 = (1 - alpha) / a0
        var x1 = 0.0, x2 = 0.0, y1 = 0.0, y2 = 0.0
        let start = Int(at * rate)
        let n = Int(seconds * rate)
        var seed: UInt32 = 0x9E3779B9
        for i in 0..<n where start + i < out.count {
            seed = seed &* 1_664_525 &+ 1_013_904_223
            let x = Double(seed) / Double(UInt32.max) * 2 - 1
            let y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
            x2 = x1; x1 = x; y2 = y1; y1 = y
            let env = envelope(Double(i) / rate, attack: 0.004, length: seconds, peak: gain)
            out[start + i] += Float(y * env)
        }
    }

    /// Short notes: (frequency, offset seconds), each with its own decay.
    private static func tones(_ out: inout [Float], _ notes: [(Double, Double)], seconds: Double, sine: Bool = false, gain: Double = 0.16) {
        for (freq, offset) in notes {
            let start = Int(offset * rate)
            let n = Int(seconds * rate)
            for i in 0..<n where start + i < out.count {
                let t = Double(i) / rate
                let phase = (t * freq).truncatingRemainder(dividingBy: 1)
                let wave = sine ? sin(2 * .pi * phase) : (phase < 0.5 ? 4 * phase - 1 : 3 - 4 * phase)
                out[start + i] += Float(wave * envelope(t, attack: 0.012, length: seconds, peak: gain))
            }
        }
    }
}
