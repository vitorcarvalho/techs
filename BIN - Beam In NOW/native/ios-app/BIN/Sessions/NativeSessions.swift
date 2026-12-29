import BinCore
import Foundation
import WebRTC

final class NativeViewer {
    var onState: ((String, String) -> Void)?
    var onVideo: ((RTCVideoTrack) -> Void)?
    var onChildren: ((Int) -> Void)?
    /// Every announcement: live viewer count, reaction total, broadcast type.
    var onInfo: ((StreamInfo) -> Void)?

    private let config: AppConfig
    private let broadcaster: String
    private let streamId: String
    private var client: NostrClient?
    private var treeRef = ""
    private var server: ChildServer?
    private var parent: String?
    private var parentPeer: ManagedPeer?
    private var connected = false
    private var stopped = false
    private var pending: DispatchWorkItem?
    private var reportTimer: Timer?
    private var freezeTimer: Timer?
    private var lastBytes = -1
    private var frozenChecks = 0
    private var earlyOffers: [String: (sdp: String, at: Date)] = [:]
    private var stopParentWatch: (() -> Void)?

    init(config: AppConfig, broadcaster: String, streamId: String) {
        self.config = config
        self.broadcaster = broadcaster
        self.streamId = streamId
    }

    func start() {
        let signer = EventSigner.ephemeral()
        let client = NostrClient(relays: config.relays, signer: signer)
        self.client = client
        treeRef = streamRef(pubkey: broadcaster, id: streamId)
        let ice = PeerRtc.iceServers(config.iceServers)
        let server = ChildServer(
            client: client,
            streamRef: treeRef,
            ice: ice,
            relayOnly: false,
            capacity: config.relayCapacityMobile,
            maxBitrate: config.videoNormal.maxBitrate,
            maxFramerate: config.videoNormal.frameRate
        )
        server.onChange = { [weak self] in
            guard let self else { return }
            self.onChildren?(self.server?.ids.count ?? 0)
            Task { await self.report() }
        }
        self.server = server
        client.onSignal { [weak self] from, message in
            Task { await self?.handle(from: from, message) }
        }
        client.subscribe(filters: [["kinds": [BinProtocol.kindLive], "authors": [broadcaster], "#d": [streamId]]]) { [weak self] event in
            guard let info = parseAnnouncement(event) else { return }
            self?.onInfo?(info)
            guard info.status == .ended else { return }
            self?.onState?("ended", "This broadcast has ended.")
            self?.stop()
        }
        reportTimer = Timer.scheduledTimer(withTimeInterval: 10, repeats: true) { [weak self] _ in
            Task { await self?.report() }
        }
        freezeTimer = Timer.scheduledTimer(withTimeInterval: 3, repeats: true) { [weak self] _ in
            Task { await self?.checkFrozen() }
        }
        Task { await join() }
    }

    func stop() {
        guard !stopped else { return }
        stopped = true
        pending?.cancel()
        reportTimer?.invalidate()
        freezeTimer?.invalidate()
        Task { try? await client?.sendSignal(to: broadcaster, .leave(s: treeRef)) }
        server?.closeAll()
        closeParent()
        client?.close()
        client = nil
    }

    private func join() async {
        guard !stopped, let client else { return }
        onState?("joining", "Asking the broadcaster for a place in the stream…")
        try? await client.sendSignal(to: broadcaster, .join(s: treeRef, cap: config.relayCapacityMobile, mobile: true))
        arm(8000) { Task { await self.join() } }
    }

    private func handle(from: String, _ message: SignalMessage) async {
        guard message.streamRef == treeRef, !stopped else { return }
        let fromBroadcaster = from == broadcaster
        switch message {
        case .assign(_, let assigned, _):
            guard fromBroadcaster else { return }
            if assigned == parent, connected {
                pending?.cancel()
                return
            }
            parent = assigned
            onState?("waiting", "Connecting to a peer…")
            arm(10_000) { Task { await self.lostParent() } }
            if let early = earlyOffers[assigned], Date().timeIntervalSince(early.at) < 10 {
                earlyOffers.removeAll()
                await acceptParentOffer(early.sdp)
            } else {
                earlyOffers.removeAll()
            }
        case .full(_, let retry):
            guard fromBroadcaster else { return }
            onState?("full", "Lots of viewers right now. Waiting for a free slot…")
            arm(retry) { Task { await self.join() } }
        case .adopt(_, let child):
            if fromBroadcaster, connected { await server?.adopt(child) }
        case .offer(_, let sdp):
            if from == parent {
                await acceptParentOffer(sdp)
            } else if earlyOffers.count < 4 {
                earlyOffers[from] = (sdp, Date())
            }
        case .answer(_, let sdp):
            await server?.answer(from, sdp: sdp)
        case .reject:
            if from == parent { await lostParent() }
        default:
            break
        }
    }

    private func acceptParentOffer(_ sdp: String) async {
        pending?.cancel()
        closeParent()
        onState?("connecting", "Connecting to a peer…")
        let peer = ManagedPeer(ice: PeerRtc.iceServers(config.iceServers), relayOnly: false)
        parentPeer = peer
        var remoteVideo: RTCVideoTrack?
        var remoteAudio: RTCAudioTrack?
        let pushSource = { [weak self] in
            self?.server?.setSource(video: remoteVideo, audio: remoteAudio)
        }
        peer.onVideo = { [weak self] track in
            remoteVideo = track
            self?.onVideo?(track)
            pushSource()
        }
        peer.onAudio = { track in
            remoteAudio = track
            pushSource()
        }
        stopParentWatch = watchFailure(peer) { [weak self] in
            Task { await self?.lostParent() }
        }
        let failHandler = peer.onState
        peer.onState = { [weak self] state in
            failHandler?(state)
            guard let self, state == .connected else { return }
            self.connected = true
            self.lastBytes = -1
            self.frozenChecks = 0
            self.onState?("playing", "")
            Task { await self.report() }
        }
        guard let answer = await peer.acceptOffer(sdp), let parent else { return }
        try? await client?.sendSignal(to: parent, .answer(s: treeRef, sdp: answer))
        arm(15_000) {
            if !self.connected { Task { await self.lostParent() } }
        }
    }

    private func lostParent() async {
        guard !stopped else { return }
        let lost = parent
        closeParent()
        onState?("reconnecting", "Finding another peer…")
        guard let lost else {
            await join()
            return
        }
        try? await client?.sendSignal(to: broadcaster, .orphan(s: treeRef, lost: lost))
        arm(8000) { Task { await self.join() } }
    }

    private func report() async {
        guard !stopped, let parent else { return }
        try? await client?.sendSignal(to: broadcaster, .report(
            s: treeRef,
            parent: connected ? parent : nil,
            children: server?.ids ?? [],
            cap: server?.capacity ?? 0
        ))
    }

    private func checkFrozen() async {
        guard connected, let parentPeer else { return }
        let bytes = await parentPeer.inboundVideoBytes()
        if bytes == lastBytes {
            frozenChecks += 1
            if frozenChecks >= 2 { await lostParent() }
        } else {
            frozenChecks = 0
            lastBytes = bytes
        }
    }

    private func closeParent() {
        connected = false
        stopParentWatch?()
        stopParentWatch = nil
        parentPeer?.close()
        parentPeer = nil
    }

    private func arm(_ ms: Int, _ fn: @escaping () -> Void) {
        pending?.cancel()
        let work = DispatchWorkItem(block: fn)
        pending = work
        DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(ms), execute: work)
    }
}

final class NativeBroadcaster {
    var onViewers: ((Int) -> Void)?
    var onReactions: ((Int) -> Void)?
    var onError: ((String) -> Void)?
    let camera: CameraEngine

    private let config: AppConfig
    private let title: String
    private let tags: [String]
    private let type: BroadcastType
    private var reactions = 0
    private var lastAnnouncedReactions = 0
    private var lastAnnouncedGeohash: String?
    private var geohash: String?
    private var client: NostrClient?
    private var tree: TreeCoordinator?
    private var server: ChildServer?
    private var streamId = randomStreamId()
    private var announceTimer: Timer?
    private var maintainTimer: Timer?
    private var lastAnnounced = -1
    private var lastAnnounceAt = Date.distantPast
    private var ended = false
    private var startedAt = 0

    init(config: AppConfig, title: String, tags: [String], type: BroadcastType, geohash: String?, camera: CameraEngine) {
        self.config = config
        self.title = title
        self.tags = tags
        self.type = type
        self.geohash = geohash
        self.camera = camera
    }

    var pubkey: String? { client?.pubkey }
    var id: String { streamId }

    func start() {
        camera.start()
        let signer = EventSigner.ephemeral()
        let client = NostrClient(relays: config.relays, signer: signer)
        self.client = client
        streamId = randomStreamId()
        startedAt = Int(Date().timeIntervalSince1970)
        let tree = TreeCoordinator(rootId: signer.pubkey, rootCapacity: config.broadcasterCapacityMobile, opts: TreeOptions(maxDepth: config.maxTreeDepth))
        self.tree = tree
        let ref = streamRef(pubkey: signer.pubkey, id: streamId)
        let server = ChildServer(
            client: client,
            streamRef: ref,
            ice: PeerRtc.iceServers(config.iceServers),
            relayOnly: false,
            capacity: config.broadcasterCapacityMobile,
            maxBitrate: config.videoNormal.maxBitrate,
            maxFramerate: config.videoNormal.frameRate
        )
        server.setSource(video: camera.videoTrack, audio: camera.audioTrack)
        server.onChange = { [weak self] in self?.syncRoot() }
        self.server = server
        client.onSignal { [weak self] from, message in
            Task { await self?.handle(from: from, message, ref: ref) }
        }
        client.subscribe(filters: [["kinds": [BinProtocol.kindHearts], "#a": [ref], "since": startedAt - 30]]) { [weak self] event in
            let n = min(max(Int(event.content) ?? 1, 1), 50)
            DispatchQueue.main.async {
                guard let self, !self.ended else { return }
                self.reactions += n
                self.onReactions?(self.reactions)
            }
        }
        announce(.live)
        announceTimer = Timer.scheduledTimer(withTimeInterval: 60, repeats: true) { [weak self] _ in
            self?.announce(.live)
        }
        maintainTimer = Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { [weak self] _ in
            self?.maintain()
        }
    }

    var reactionTotal: Int { reactions }

    func updateLocation(_ geohash: String?) {
        self.geohash = geohash
    }

    func stop() {
        guard !ended else { return }
        ended = true
        announceTimer?.invalidate()
        maintainTimer?.invalidate()
        announce(.ended)
        server?.closeAll()
        camera.stop()
        client?.close()
        client = nil
    }

    private func announce(_ status: StreamStatus) {
        guard let client else { return }
        let watch = "\(config.publicUrl)/watch.html#\(client.pubkey):\(streamId)"
        let template = buildAnnouncement(AnnounceInput(
            id: streamId,
            title: title,
            status: status,
            startedAt: startedAt,
            geohash: geohash,
            tags: tags,
            viewers: tree?.viewerCount ?? 0,
            protectedMode: false,
            type: type,
            reactions: reactions,
            watchUrl: watch
        ))
        lastAnnounced = tree?.viewerCount ?? 0
        lastAnnouncedReactions = reactions
        lastAnnouncedGeohash = geohash
        lastAnnounceAt = Date()
        Task {
            do { _ = try await client.publish(template) }
            catch { onError?(error.localizedDescription) }
        }
    }

    private func handle(from: String, _ message: SignalMessage, ref: String) async {
        guard message.streamRef == ref, !ended, let tree, let client, let server else { return }
        switch message {
        case .join(_, let cap, _):
            await place(from, tree.join(from, capacity: cap), ref: ref)
        case .orphan(_, let lost):
            if lost == client.pubkey { server.remove(from) }
            await place(from, tree.has(from) ? tree.orphan(from, lostParent: lost) : tree.join(from, capacity: 0), ref: ref)
        case .report(_, let parent, let children, let cap):
            tree.report(from, NodeReport(parent: parent, children: children, capacity: cap))
        case .leave:
            tree.leave(from)
            server.remove(from)
        case .answer(_, let sdp):
            await server.answer(from, sdp: sdp)
        default:
            break
        }
        onViewers?(tree.viewerCount)
    }

    private func place(_ child: String, _ assignment: Assignment?, ref: String) async {
        guard let client else { return }
        guard let assignment else {
            try? await client.sendSignal(to: child, .full(s: ref, retryMs: 15_000))
            return
        }
        try? await client.sendSignal(to: child, .assign(s: ref, parent: assignment.parent, depth: assignment.depth))
        if assignment.parent == client.pubkey {
            await server?.adopt(child)
        } else {
            try? await client.sendSignal(to: assignment.parent, .adopt(s: ref, child: child))
        }
    }

    private func syncRoot() {
        guard let client, let tree, let server else { return }
        tree.report(client.pubkey, NodeReport(parent: nil, children: server.ids, capacity: server.capacity))
    }

    private func maintain() {
        guard let tree, let server else { return }
        for id in tree.prune() { server.remove(id) }
        onViewers?(tree.viewerCount)
        let changed = tree.viewerCount != lastAnnounced || reactions != lastAnnouncedReactions || geohash != lastAnnouncedGeohash
        if changed, Date().timeIntervalSince(lastAnnounceAt) > 15 {
            announce(.live)
        }
    }
}
