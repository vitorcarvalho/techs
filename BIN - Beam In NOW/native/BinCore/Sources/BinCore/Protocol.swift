import Foundation
import Security

public enum BinProtocol {
    public static let version = "1"
    public static let appTag = "beaminnow"
    public static let kindLive = 30311
    public static let kindChat = 1311
    public static let kindSignal = 25050
    public static let kindHearts = 25051
    public static let kindReport = 1984
    public static let announceIntervalMs: Int = 60_000
    public static let announceStaleMs: Int = 3 * announceIntervalMs
}

public struct EventTemplate: Equatable, Sendable {
    public var kind: Int
    public var createdAt: Int
    public var tags: [[String]]
    public var content: String
    public init(kind: Int, createdAt: Int, tags: [[String]], content: String) {
        self.kind = kind
        self.createdAt = createdAt
        self.tags = tags
        self.content = content
    }
}

public struct SignedEvent: Equatable, Sendable {
    public var kind: Int
    public var createdAt: Int
    public var tags: [[String]]
    public var content: String
    public var id: String
    public var pubkey: String
    public var sig: String
    public init(kind: Int, createdAt: Int, tags: [[String]], content: String, id: String, pubkey: String, sig: String) {
        self.kind = kind
        self.createdAt = createdAt
        self.tags = tags
        self.content = content
        self.id = id
        self.pubkey = pubkey
        self.sig = sig
    }

    public var template: EventTemplate {
        EventTemplate(kind: kind, createdAt: createdAt, tags: tags, content: content)
    }
}

public enum StreamStatus: String, Equatable, Sendable {
    case live, ended
}

/// What kind of broadcast it is. It picks the reaction viewers send.
public enum BroadcastType: String, CaseIterable, Equatable, Sendable, Identifiable {
    case general, protest, event, outdoors

    public var id: String { rawValue }

    public var label: String {
        switch self {
        case .general: return "General"
        case .protest: return "Protest"
        case .event: return "Event"
        case .outdoors: return "Outdoors"
        }
    }

    public var hint: String {
        switch self {
        case .general: return "Anything else"
        case .protest: return "Marches, rallies, strikes"
        case .event: return "Concerts, festivals, games"
        case .outdoors: return "Walks, trips, views"
        }
    }

    /// Emoji for the reaction button and the floating reactions.
    public var reaction: String {
        switch self {
        case .general: return "\u{2764}\u{FE0F}"
        case .protest: return "\u{1F4AA}"
        case .event: return "\u{1F3B5}"
        case .outdoors: return "\u{1F3DE}\u{FE0F}"
        }
    }

    public var reactionName: String {
        switch self {
        case .general: return "Heart"
        case .protest: return "Support"
        case .event: return "Cheer"
        case .outdoors: return "Wow"
        }
    }
}

public struct StreamInfo: Equatable, Sendable, Identifiable {
    public var pubkey: String
    public var streamId: String
    public var title: String
    public var summary: String
    public var status: StreamStatus
    public var startedAt: Int
    public var updatedAt: Int
    public var geohash: String?
    public var tags: [String]
    public var viewers: Int
    public var protectedMode: Bool
    public var type: BroadcastType
    /// Reactions received so far, as counted by the broadcaster.
    public var reactions: Int
    public var id: String { "\(pubkey):\(streamId)" }
}

public struct AnnounceInput: Equatable, Sendable {
    public var id: String
    public var title: String
    public var summary: String?
    public var status: StreamStatus
    public var startedAt: Int
    public var geohash: String?
    public var tags: [String]
    public var viewers: Int
    public var protectedMode: Bool
    public var type: BroadcastType
    public var reactions: Int
    public var watchUrl: String
    public var now: Int?
    public init(
        id: String,
        title: String,
        summary: String? = nil,
        status: StreamStatus,
        startedAt: Int,
        geohash: String?,
        tags: [String] = [],
        viewers: Int,
        protectedMode: Bool,
        type: BroadcastType = .general,
        reactions: Int = 0,
        watchUrl: String,
        now: Int? = nil
    ) {
        self.type = type
        self.reactions = reactions
        self.id = id
        self.title = title
        self.summary = summary
        self.status = status
        self.startedAt = startedAt
        self.geohash = geohash
        self.tags = tags
        self.viewers = viewers
        self.protectedMode = protectedMode
        self.watchUrl = watchUrl
        self.now = now
    }
}

public func streamRef(pubkey: String, id: String) -> String {
    "\(BinProtocol.kindLive):\(pubkey):\(id)"
}

public func buildAnnouncement(_ input: AnnounceInput) -> EventTemplate {
    let now = input.now ?? Int(Date().timeIntervalSince1970)
    var tags: [[String]] = [
        ["d", input.id],
        ["title", clip(input.title, 120)],
        ["status", input.status.rawValue],
        ["starts", String(input.startedAt)],
        ["current_participants", String(max(0, input.viewers))],
        ["t", BinProtocol.appTag],
        ["bin", BinProtocol.version, input.protectedMode ? "protected" : "open", input.type.rawValue],
        ["reactions", String(max(0, input.reactions))],
        ["alt", "BIN live broadcast: \(clip(input.title, 80)). Watch at \(input.watchUrl)"],
    ]
    if let summary = input.summary, !summary.isEmpty { tags.append(["summary", clip(summary, 500)]) }
    if input.status == .ended { tags.append(["ends", String(now)]) }
    for t in normaliseTags(input.tags) { tags.append(["t", t]) }
    if let geohash = input.geohash {
        for g in Geo.geohashPrefixes(geohash, min: 2) { tags.append(["g", g]) }
    }
    return EventTemplate(kind: BinProtocol.kindLive, createdAt: now, tags: tags, content: "")
}

public func parseAnnouncement(_ event: SignedEvent) -> StreamInfo? {
    guard event.kind == BinProtocol.kindLive else { return nil }
    func first(_ name: String) -> String? { event.tags.first { $0.first == name }?.dropFirst().first }
    guard let bin = event.tags.first(where: { $0.first == "bin" }), bin.count > 1, bin[1] == BinProtocol.version else { return nil }
    guard let id = first("d"), id.range(of: "^[0-9a-f]{8,64}$", options: .regularExpression) != nil else { return nil }
    guard let statusRaw = first("status"), let status = StreamStatus(rawValue: statusRaw) else { return nil }
    let geos = event.tags.filter { $0.first == "g" && Geo.isGeohash($0.dropFirst().first ?? "") }.compactMap { $0.dropFirst().first }
    let geohash = geos.sorted { $0.count > $1.count }.first
    let tags = event.tags.filter { $0.first == "t" && ($0.dropFirst().first ?? "") != BinProtocol.appTag }.compactMap { $0.dropFirst().first }
    return StreamInfo(
        pubkey: event.pubkey,
        streamId: id,
        title: first("title") ?? "Untitled",
        summary: first("summary") ?? "",
        status: status,
        startedAt: Int(first("starts") ?? "") ?? event.createdAt,
        updatedAt: event.createdAt,
        geohash: geohash,
        tags: tags,
        viewers: Int(first("current_participants") ?? "") ?? 0,
        protectedMode: bin.count > 2 && bin[2] == "protected",
        type: bin.count > 3 ? BroadcastType(rawValue: bin[3]) ?? .general : .general,
        reactions: Int(first("reactions") ?? "") ?? 0
    )
}

public func isLive(_ info: StreamInfo, nowMs: Int64 = Int64(Date().timeIntervalSince1970 * 1000)) -> Bool {
    info.status == .live && nowMs - Int64(info.updatedAt) * 1000 < Int64(BinProtocol.announceStaleMs)
}

@discardableResult
public func mergeAnnouncement(_ map: inout [String: StreamInfo], _ info: StreamInfo) -> Bool {
    let key = "\(info.pubkey):\(info.streamId)"
    if let prev = map[key], prev.updatedAt >= info.updatedAt { return false }
    map[key] = info
    return true
}

public enum SignalMessage: Equatable, Sendable {
    case join(s: String, cap: Int, mobile: Bool)
    case assign(s: String, parent: String, depth: Int)
    case adopt(s: String, child: String)
    case full(s: String, retryMs: Int)
    case offer(s: String, sdp: String)
    case answer(s: String, sdp: String)
    case reject(s: String, reason: String)
    case report(s: String, parent: String?, children: [String], cap: Int)
    case orphan(s: String, lost: String)
    case leave(s: String)

    public var streamRef: String {
        switch self {
        case .join(let s, _, _), .assign(let s, _, _), .adopt(let s, _), .full(let s, _),
             .offer(let s, _), .answer(let s, _), .reject(let s, _), .report(let s, _, _, _),
             .orphan(let s, _), .leave(let s):
            return s
        }
    }

    public var typeName: String {
        switch self {
        case .join: return "join"
        case .assign: return "assign"
        case .adopt: return "adopt"
        case .full: return "full"
        case .offer: return "offer"
        case .answer: return "answer"
        case .reject: return "reject"
        case .report: return "report"
        case .orphan: return "orphan"
        case .leave: return "leave"
        }
    }

    public func jsonString() throws -> String {
        var obj: [String: Any] = ["t": typeName, "s": streamRef]
        switch self {
        case .join(_, let cap, let mobile):
            obj["cap"] = cap
            obj["mobile"] = mobile
        case .assign(_, let parent, let depth):
            obj["parent"] = parent
            obj["depth"] = depth
        case .adopt(_, let child):
            obj["child"] = child
        case .full(_, let retryMs):
            obj["retryMs"] = retryMs
        case .offer(_, let sdp), .answer(_, let sdp):
            obj["sdp"] = sdp
        case .reject(_, let reason):
            obj["reason"] = reason
        case .report(_, let parent, let children, let cap):
            obj["parent"] = parent as Any
            obj["children"] = children
            obj["cap"] = cap
        case .orphan(_, let lost):
            obj["lost"] = lost
        case .leave:
            break
        }
        let data = try JSONSerialization.data(withJSONObject: obj)
        return String(data: data, encoding: .utf8) ?? "{}"
    }
}

private let hex64 = try! NSRegularExpression(pattern: "^[0-9a-f]{64}$")
private let maxSdp = 20_000

public func parseSignal(_ raw: String) -> SignalMessage? {
    guard let data = raw.data(using: .utf8),
          let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
          let t = obj["t"] as? String,
          let s = obj["s"] as? String, s.count <= 200
    else { return nil }
    func num(_ key: String, max: Double) -> Double? {
        guard let v = obj[key] as? NSNumber else { return nil }
        let d = v.doubleValue
        guard d.isFinite, d >= 0, d <= max else { return nil }
        return d
    }
    func hex(_ key: String) -> String? {
        guard let v = obj[key] as? String, hex64.firstMatch(in: v, range: NSRange(location: 0, length: v.utf16.count)) != nil else { return nil }
        return v
    }
    switch t {
    case "join":
        guard let cap = num("cap", max: 16) else { return nil }
        return .join(s: s, cap: Int(cap.rounded(.down)), mobile: obj["mobile"] as? Bool == true)
    case "assign":
        guard let parent = hex("parent"), let depth = num("depth", max: 64) else { return nil }
        return .assign(s: s, parent: parent, depth: Int(depth))
    case "adopt":
        guard let child = hex("child") else { return nil }
        return .adopt(s: s, child: child)
    case "full":
        guard let retry = num("retryMs", max: 600_000) else { return nil }
        return .full(s: s, retryMs: Int(retry))
    case "offer", "answer":
        guard let sdp = obj["sdp"] as? String, sdp.count < maxSdp else { return nil }
        return t == "offer" ? .offer(s: s, sdp: sdp) : .answer(s: s, sdp: sdp)
    case "reject":
        let reason = (obj["reason"] as? String)?.prefix(100) ?? "rejected"
        return .reject(s: s, reason: String(reason))
    case "report":
        let parent: String??
        if obj["parent"] is NSNull || obj["parent"] == nil { parent = .some(nil) }
        else if let p = hex("parent") { parent = .some(p) }
        else { parent = nil }
        guard let parent, let rawChildren = obj["children"] as? [Any] else { return nil }
        let children = rawChildren.compactMap { $0 as? String }.filter { hex64.firstMatch(in: $0, range: NSRange(location: 0, length: $0.utf16.count)) != nil }
        guard children.count <= 16, let cap = num("cap", max: 16) else { return nil }
        return .report(s: s, parent: parent, children: children, cap: Int(cap.rounded(.down)))
    case "orphan":
        guard let lost = hex("lost") else { return nil }
        return .orphan(s: s, lost: lost)
    case "leave":
        return .leave(s: s)
    default:
        return nil
    }
}

public func normaliseTags(_ tags: [String]) -> [String] {
    var out: [String] = []
    var seen = Set<String>()
    for raw in tags {
        var t = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if t.hasPrefix("#") { t.removeFirst() }
        let allowed = CharacterSet.letters.union(.decimalDigits).union(CharacterSet(charactersIn: "_-"))
        t = String(t.unicodeScalars.filter { allowed.contains($0) }.map(Character.init).prefix(32))
        if !t.isEmpty, t != BinProtocol.appTag, seen.insert(t).inserted {
            out.append(t)
            if out.count >= 5 { break }
        }
    }
    return out
}

public func splitTitle(_ raw: String) -> (title: String, tags: [String]) {
    let regex = try! NSRegularExpression(pattern: "#([\\p{L}\\p{N}_-]{2,32})")
    let ns = raw as NSString
    let matches = regex.matches(in: raw, range: NSRange(location: 0, length: ns.length))
    let tags = matches.map { ns.substring(with: $0.range(at: 1)) }
    let collapsed = raw.replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression).trimmingCharacters(in: .whitespacesAndNewlines)
    let title = collapsed.isEmpty ? "Live now" : String(collapsed.prefix(120))
    return (title, normaliseTags(tags))
}

public func randomStreamId() -> String {
    var bytes = [UInt8](repeating: 0, count: 8)
    _ = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
    return bytes.map { String(format: "%02x", $0) }.joined()
}

public func shortName(_ pubkey: String) -> String {
    let adjectives = ["amber", "brave", "calm", "deep", "eager", "fair", "gold", "happy", "iron", "jade", "keen", "lucid", "mild", "noble", "open", "proud"]
    let nouns = ["owl", "fox", "lynx", "wren", "hare", "kite", "seal", "crow", "deer", "moth", "newt", "orca", "puma", "rook", "swan", "toad"]
    let hex = pubkey.prefix(4)
    let a = Int(hex.prefix(2), radix: 16) ?? 0
    let n = Int(hex.suffix(2), radix: 16) ?? 0
    let rest = pubkey.dropFirst(4).prefix(4)
    return "\(adjectives[a % adjectives.count])-\(nouns[n % nouns.count])-\(rest)"
}

public func timeAgo(_ unixSeconds: Int, now: Int = Int(Date().timeIntervalSince1970)) -> String {
    let s = max(0, now - unixSeconds)
    if s < 60 { return "\(s)s" }
    if s < 3600 { return "\(s / 60) min" }
    return "\(s / 3600) h \((s % 3600) / 60) min"
}

public func formatDuration(_ seconds: Double) -> String {
    let s = max(0, Int(seconds.rounded(.down)))
    let hh = s / 3600
    let mm = String(format: "%02d", (s % 3600) / 60)
    let ss = String(format: "%02d", s % 60)
    return hh > 0 ? "\(hh):\(mm):\(ss)" : "\(mm):\(ss)"
}

private func clip(_ value: String, _ max: Int) -> String {
    let v = value.trimmingCharacters(in: .whitespacesAndNewlines)
    if v.count <= max { return v }
    return String(v.prefix(max - 1)) + "…"
}
