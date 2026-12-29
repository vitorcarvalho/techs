import Foundation

public struct VideoProfile: Equatable, Sendable {
    public var width: Int
    public var height: Int
    public var frameRate: Int
    public var maxBitrate: Int
    public static let normal = VideoProfile(width: 960, height: 540, frameRate: 24, maxBitrate: 900_000)
    public static let low = VideoProfile(width: 480, height: 270, frameRate: 15, maxBitrate: 300_000)
}

public struct IceServer: Equatable, Sendable {
    public var urls: [String]
    public var username: String?
    public var credential: String?
    public init(urls: [String], username: String? = nil, credential: String? = nil) {
        self.urls = urls
        self.username = username
        self.credential = credential
    }
}

public struct AppConfig: Equatable, Sendable {
    public var relays: [String]
    public var iceServers: [IceServer]
    public var turnCredentialsUrl: String?
    public var locationPrecision: Int
    public var maxLocationErrorM: Int
    public var maxTreeDepth: Int
    public var broadcasterCapacityMobile: Int
    public var relayCapacityMobile: Int
    public var videoNormal: VideoProfile
    public var videoLow: VideoProfile
    public var tilesUrl: String
    public var tilesAttribution: String
    public var blocklistUrl: String?
    public var publicUrl: String

    public static let `default` = AppConfig(
        relays: ["wss://relay.damus.io", "wss://nos.lol", "wss://relay.primal.net", "wss://offchain.pub"],
        iceServers: [IceServer(urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"])],
        turnCredentialsUrl: nil,
        locationPrecision: 7,
        maxLocationErrorM: 500,
        maxTreeDepth: 6,
        broadcasterCapacityMobile: 2,
        relayCapacityMobile: 1,
        videoNormal: .normal,
        videoLow: .low,
        tilesUrl: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
        tilesAttribution: "© OpenStreetMap contributors",
        blocklistUrl: nil,
        publicUrl: "https://bin.pt"
    )
}
