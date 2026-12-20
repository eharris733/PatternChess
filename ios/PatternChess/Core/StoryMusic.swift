import AVFoundation
import Observation
import SwiftUI
import UIKit

/// The track list (src/bots/storyMusic.json): scene id → file and volume.
struct StoryMusicManifest: Decodable {
    struct Track: Decodable, Equatable {
        var src: String
        var volume: Float

        /// The bundled file: the web path's name ("/audio/story/village-v1.mp3").
        var url: URL? {
            let file = (src as NSString).lastPathComponent as NSString
            return Bundle.main.url(forResource: file.deletingPathExtension, withExtension: file.pathExtension)
        }
    }

    var tracks: [String: Track]

    static let shared: StoryMusicManifest = {
        guard let url = Bundle.main.url(forResource: "storyMusic", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let m = try? JSONDecoder().decode(StoryMusicManifest.self, from: data) else { return StoryMusicManifest(tracks: [:]) }
        return m
    }()
}

/// Scene music for The Lord of the Board (src/lib/sceneMusic.ts): one looping
/// track per scene, crossfaded when the scene changes; a scene without a track
/// is silent. It needs "Play sounds" and the story's own music button
/// (`MusicToggle`, default on). The ambient session lets the silent switch
/// mute it; it gives way to other audio (a podcast, the player's own music)
/// and pauses in the background.
@MainActor
@Observable
final class StoryMusic {
    static let shared = StoryMusic()
    static let key = "pc:story-music"
    static let fade: TimeInterval = 1.2

    private(set) var on: Bool
    /// The scene on screen, playing or not.
    private(set) var wanted: String?
    /// The scene whose track is playing now.
    private(set) var playing: String?

    @ObservationIgnored private var player: AVAudioPlayer?
    @ObservationIgnored private var inBackground = false
    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private let manifest: StoryMusicManifest

    init(defaults: UserDefaults = .standard, manifest: StoryMusicManifest = .shared) {
        self.defaults = defaults
        self.manifest = manifest
        on = defaults.string(forKey: Self.key) != "0"
        let center = NotificationCenter.default
        func watch(_ name: Notification.Name, _ body: @escaping @MainActor (Notification) -> Void) {
            center.addObserver(forName: name, object: nil, queue: .main) { [weak self] note in
                guard self != nil else { return }
                MainActor.assumeIsolated { body(note) }
            }
        }
        watch(UIApplication.didEnterBackgroundNotification) { [weak self] _ in
            self?.inBackground = true
            self?.player?.pause()
        }
        watch(UIApplication.willEnterForegroundNotification) { [weak self] _ in
            self?.inBackground = false
            self?.resume()
        }
        // Another app started or stopped its own audio.
        watch(AVAudioSession.silenceSecondaryAudioHintNotification) { [weak self] _ in self?.resume() }
        // A call or an alarm ended.
        watch(AVAudioSession.interruptionNotification) { [weak self] note in
            let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
            if raw == AVAudioSession.InterruptionType.ended.rawValue { self?.resume() }
        }
    }

    func has(_ scene: String) -> Bool { manifest.tracks[scene] != nil }

    /// The track a scene should play, if any: the whole rule, apart from the player.
    nonisolated static func track(for scene: String?, in manifest: StoryMusicManifest, on: Bool, sounds: Bool, otherAudio: Bool) -> StoryMusicManifest.Track? {
        guard let scene, on, sounds, !otherAudio else { return nil }
        return manifest.tracks[scene]
    }

    func setOn(_ value: Bool) {
        on = value
        defaults.set(value ? "1" : "0", forKey: Self.key)
        if value { start() } else { fadeOut() }
    }

    /// Crossfade to `scene`'s track (or to silence when it has none).
    func play(_ scene: String) {
        wanted = scene
        guard playing != scene else { return }
        fadeOut()
        start()
    }

    func stop() {
        wanted = nil
        fadeOut()
    }

    private var otherAudio: Bool { AVAudioSession.sharedInstance().secondaryAudioShouldBeSilencedHint }

    private func start() {
        guard playing == nil, !inBackground, let scene = wanted,
              let track = Self.track(for: scene, in: manifest, on: on, sounds: Sounds.enabled, otherAudio: otherAudio),
              let url = track.url else { return }
        try? AVAudioSession.sharedInstance().setCategory(.ambient, options: [.mixWithOthers])
        try? AVAudioSession.sharedInstance().setActive(true)
        guard let p = try? AVAudioPlayer(contentsOf: url) else { return }
        p.numberOfLoops = -1
        p.volume = 0
        guard p.play() else { return }
        p.setVolume(track.volume, fadeDuration: Self.fade)
        player = p
        playing = scene
    }

    /// After a pause: carry on, start late, or give way to another app's audio.
    private func resume() {
        guard !inBackground else { return }
        guard let player, let playing else { start(); return }
        if otherAudio {
            player.pause()
        } else if !player.isPlaying, let track = manifest.tracks[playing] {
            player.volume = 0
            player.play()
            player.setVolume(track.volume, fadeDuration: Self.fade)
        }
    }

    private func fadeOut() {
        guard let old = player else { return }
        player = nil
        playing = nil
        old.setVolume(0, fadeDuration: Self.fade)
        Task {
            try? await Task.sleep(for: .seconds(Self.fade + 0.05))
            old.stop()
        }
    }
}

/// The scene music on or off (src/components/story/MusicToggle.tsx). Hidden
/// when the scene has no track or sounds are off in the settings.
struct MusicToggle: View {
    let scene: String
    @State private var music = StoryMusic.shared

    var body: some View {
        if music.has(scene), Sounds.enabled {
            Button { music.setOn(!music.on) } label: {
                Image(music.on ? "music-on" : "music-off")
                    .resizable()
                    .frame(width: 20, height: 20)
                    .foregroundStyle(PC.ink)
                    .frame(width: 38, height: 38)
                    .background(PC.surface)
                    .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                    .frame(width: PC.tap, height: PC.tap)
                    .contentShape(Rectangle())
            }
            .buttonStyle(PCRowButtonStyle())
            .accessibilityLabel("Music")
            .accessibilityValue(music.on ? "on" : "off")
            .accessibilityAddTraits(.isToggle)
            .accessibilityIdentifier("story-music-toggle")
        }
    }
}
