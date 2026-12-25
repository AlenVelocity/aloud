// Reads the Music app on a Mac through its own scripting interface, plus the notice it sends when a song changes.
// Speaks the lines described in ../README.md. Only starts Music when told to.
import AppKit
import ScriptingBridge

@objc protocol MusicApp { @objc optional func playpause(); @objc optional func nextTrack(); @objc optional func backTrack() }
extension SBApplication: MusicApp {}
func code(_ s: String) -> UInt32 { s.utf8.reduce(0) { $0 << 8 | UInt32($1) } }

final class Failed: NSObject, SBApplicationDelegate {
    var denied = false
    func eventDidFail(_ event: UnsafePointer<AppleEvent>, withError error: Error) -> Any? { if (error as NSError).code == -1743 { denied = true }; return nil }
}

final class Player: @unchecked Sendable {
    let queue = DispatchQueue(label: "player"), failed = Failed()
    let app = SBApplication(bundleIdentifier: "com.apple.Music")!
    var heard: [String: Any] = [:], lastSong = "", lastLine = "", sentAt = Date.distantPast, artFor = "", artTries = 0, timer: DispatchSourceTimer?

    init() { app.delegate = failed; app.timeout = 60 * 2 }

    func say(_ d: [String: Any]) {
        guard let j = try? JSONSerialization.data(withJSONObject: d, options: [.sortedKeys]) else { return }
        FileHandle.standardOutput.write(j + Data([10]))
    }

    func read() -> [String: Any] {
        guard app.isRunning else { return ["state": "closed"] }
        failed.denied = false
        let s = (app.value(forKey: "playerState") as? NSNumber)?.uint32Value ?? 0
        if failed.denied { return ["state": "denied"] }
        let state = s == code("kPSS") || s == 0 ? "stopped" : s == code("kPSp") ? "paused" : "playing"
        if state == "stopped" { return ["state": state] }
        var o: [String: Any] = ["state": state]
        if let t = app.value(forKey: "currentTrack") as? SBObject, let n = t.value(forKey: "name") as? String, !n.isEmpty {
            o["name"] = n; o["artist"] = t.value(forKey: "artist") as? String ?? ""; o["album"] = t.value(forKey: "album") as? String ?? ""
            o["dur"] = (t.value(forKey: "duration") as? NSNumber)?.doubleValue ?? 0
        } else { o.merge(heard) { a, _ in a } } // a song that isn't in the library can hide its name here, but not from the notice
        let a = Date().timeIntervalSince1970
        o["pos"] = (app.value(forKey: "playerPosition") as? NSNumber)?.doubleValue ?? 0
        o["at"] = (a + Date().timeIntervalSince1970) * 500
        return o
    }

    func look() {
        var o = read(); o["type"] = "state"
        let state = o["state"] as? String ?? "", song = "\(o["name"] ?? "")|\(o["artist"] ?? "")", line = state + song + (state == "playing" ? "" : "\(o["pos"] ?? "")")
        if state == "playing" || line != lastLine || Date().timeIntervalSince(sentAt) > 5 { say(o); lastLine = line; sentAt = Date() }
        if song != lastSong { lastSong = song; artTries = 0 }
        if (state == "playing" || state == "paused"), artFor != song, artTries < 6 { art(o, song) }
        again(state == "playing" ? 0.25 : state == "paused" ? 0.5 : 1.0)
    }
    func art(_ o: [String: Any], _ song: String) {
        artTries += 1
        guard let t = app.value(forKey: "currentTrack") as? SBObject, let a = (t.value(forKey: "artworks") as? SBElementArray)?.firstObject as? SBObject else { return }
        var data = a.value(forKey: "rawData") as? Data
        if data == nil || data!.isEmpty { data = (a.value(forKey: "data") as? NSImage)?.tiffRepresentation }
        guard let raw = data, !raw.isEmpty, let i = NSImage(data: raw) else { return }
        // small is enough: only its colours are used
        guard let r = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 96, pixelsHigh: 96, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0) else { return }
        NSGraphicsContext.saveGraphicsState(); NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: r); i.draw(in: NSRect(x: 0, y: 0, width: 96, height: 96)); NSGraphicsContext.restoreGraphicsState()
        guard let png = r.representation(using: .png, properties: [:]) else { return }
        artFor = song; say(["type": "art", "name": o["name"] ?? "", "artist": o["artist"] ?? "", "data": png.base64EncodedString()])
    }
    func again(_ s: Double) {
        timer?.cancel(); let t = DispatchSource.makeTimerSource(queue: queue); t.schedule(deadline: .now() + s, leeway: .milliseconds(5)); t.setEventHandler { autoreleasepool { self.look() } }; t.resume(); timer = t
    }
    func hear(_ line: String) {
        guard let d = line.data(using: .utf8), let m = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any] else { return }
        if m["cmd"] as? String == "open", let u = NSWorkspace.shared.urlForApplication(withBundleIdentifier: "com.apple.Music") { NSWorkspace.shared.openApplication(at: u, configuration: .init()) { _, _ in }; return }
        guard app.isRunning else { return }
        let c: MusicApp = app
        switch m["cmd"] as? String {
        case "toggle": c.playpause?()
        case "next": c.nextTrack?()
        case "back": c.backTrack?()
        case "seek": if let at = (m["at"] as? NSNumber)?.doubleValue { app.setValue(at, forKey: "playerPosition") }
        default: break
        }
        again(0.03)
    }
}

let player = Player()
DistributedNotificationCenter.default().addObserver(forName: .init("com.apple.Music.playerInfo"), object: nil, queue: nil) { n in
    let i = n.userInfo ?? [:]
    let d: [String: Any] = ["name": i["Name"] as? String ?? "", "artist": i["Artist"] as? String ?? "", "album": i["Album"] as? String ?? "", "dur": ((i["Total Time"] as? NSNumber)?.doubleValue ?? 0) / 1000]
    player.queue.async { player.heard = d; player.again(0.02) }
}
Thread.detachNewThread { while let l = readLine() { player.queue.async { player.hear(l) } }; exit(0) }
player.queue.async { player.look() }
RunLoop.main.run()
