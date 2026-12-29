import BinCore
import Foundation
import WebRTC

final class ChildServer {
    private struct Child {
        let peer: ManagedPeer
        var stopWatch: () -> Void
    }

    private var children: [String: Child] = [:]
    private let client: NostrClient
    private let streamRef: String
    private let ice: [RTCIceServer]
    private let relayOnly: Bool
    private let maxBitrate: Int
    private let maxFramerate: Int
    var capacity: Int
    var video: RTCVideoTrack?
    var audio: RTCAudioTrack?
    var onChange: (() -> Void)?

    var ids: [String] { Array(children.keys) }

    init(
        client: NostrClient,
        streamRef: String,
        ice: [RTCIceServer],
        relayOnly: Bool,
        capacity: Int,
        maxBitrate: Int,
        maxFramerate: Int
    ) {
        self.client = client
        self.streamRef = streamRef
        self.ice = ice
        self.relayOnly = relayOnly
        self.capacity = capacity
        self.maxBitrate = maxBitrate
        self.maxFramerate = maxFramerate
    }

    func setSource(video: RTCVideoTrack?, audio: RTCAudioTrack?) {
        self.video = video
        self.audio = audio
        for child in children.values { child.peer.attach(video: video, audio: audio) }
    }

    func adopt(_ child: String) async {
        if children[child] != nil { remove(child) }
        if children.count >= capacity {
            try? await client.sendSignal(to: child, .reject(s: streamRef, reason: "full"))
            return
        }
        let peer = ManagedPeer(ice: ice, relayOnly: relayOnly)
        peer.addSendTransceivers()
        peer.attach(video: video, audio: audio)
        var stop: (() -> Void)?
        let watch = watchFailure(peer) { [weak self] in self?.remove(child) }
        stop = watch
        children[child] = Child(peer: peer, stopWatch: stop ?? {})
        onChange?()
        guard let sdp = await peer.offerSdp() else {
            remove(child)
            return
        }
        try? await client.sendSignal(to: child, .offer(s: streamRef, sdp: sdp))
    }

    func answer(_ child: String, sdp: String) async {
        guard let entry = children[child] else { return }
        await entry.peer.applyAnswer(sdp)
        entry.peer.capVideo(maxBitrate: maxBitrate, maxFramerate: maxFramerate)
    }

    func remove(_ child: String) {
        guard let entry = children.removeValue(forKey: child) else { return }
        entry.stopWatch()
        entry.peer.close()
        onChange?()
    }

    func closeAll() {
        for id in Array(children.keys) { remove(id) }
    }
}

func watchFailure(_ peer: ManagedPeer, graceMs: Int = 4000, onFail: @escaping () -> Void) -> () -> Void {
    var fired = false
    var timer: DispatchWorkItem?
    let fire = {
        if fired { return }
        fired = true
        timer?.cancel()
        onFail()
    }
    peer.onState = { state in
        switch state {
        case .failed, .closed:
            fire()
        case .disconnected:
            let work = DispatchWorkItem(block: fire)
            timer = work
            DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(graceMs), execute: work)
        default:
            timer?.cancel()
            timer = nil
        }
    }
    return {
        fired = true
        timer?.cancel()
        peer.onState = nil
    }
}
