import AVFoundation
import BinCore
import CoreMedia
import Foundation
import UIKit
import WebRTC

enum PeerRtc {
    static let factory: RTCPeerConnectionFactory = {
        RTCInitializeSSL()
        let encoder = RTCDefaultVideoEncoderFactory()
        let decoder = RTCDefaultVideoDecoderFactory()
        return RTCPeerConnectionFactory(encoderFactory: encoder, decoderFactory: decoder)
    }()

    static func iceServers(_ config: [IceServer]) -> [RTCIceServer] {
        config.map { RTCIceServer(urlStrings: $0.urls, username: $0.username, credential: $0.credential) }
    }
}

final class ManagedPeer: NSObject, RTCPeerConnectionDelegate {
    let pc: RTCPeerConnection
    var onVideo: ((RTCVideoTrack) -> Void)?
    var onAudio: ((RTCAudioTrack) -> Void)?
    var onState: ((RTCPeerConnectionState) -> Void)?
    private var iceWaiters: [() -> Void] = []

    init(ice: [RTCIceServer], relayOnly: Bool) {
        let rtc = RTCConfiguration()
        rtc.iceServers = ice
        rtc.sdpSemantics = .unifiedPlan
        rtc.bundlePolicy = .maxBundle
        rtc.iceTransportPolicy = relayOnly ? .relay : .all
        let constraints = RTCMediaConstraints(mandatoryConstraints: nil, optionalConstraints: ["DtlsSrtpKeyAgreement": "true"])
        guard let created = PeerRtc.factory.peerConnection(with: rtc, constraints: constraints, delegate: nil) else {
            fatalError("WebRTC peer connection failed")
        }
        pc = created
        super.init()
        pc.delegate = self
    }

    func addSendTransceivers() {
        let video = RTCRtpTransceiverInit()
        video.direction = .sendOnly
        pc.addTransceiver(of: .video, init: video)
        let audio = RTCRtpTransceiverInit()
        audio.direction = .sendOnly
        pc.addTransceiver(of: .audio, init: audio)
    }

    func attach(video: RTCVideoTrack?, audio: RTCAudioTrack?) {
        for transceiver in pc.transceivers {
            switch transceiver.mediaType {
            case .video: transceiver.sender.track = video
            case .audio: transceiver.sender.track = audio
            default: break
            }
        }
    }

    func capVideo(maxBitrate: Int, maxFramerate: Int?) {
        for sender in pc.senders where sender.track?.kind == kRTCMediaStreamTrackKindVideo {
            let params = sender.parameters
            guard !params.encodings.isEmpty else { continue }
            params.encodings[0].maxBitrateBps = NSNumber(value: maxBitrate)
            if let maxFramerate { params.encodings[0].maxFramerate = NSNumber(value: maxFramerate) }
            sender.parameters = params
        }
    }

    func offerSdp() async -> String? {
        let constraints = RTCMediaConstraints(mandatoryConstraints: nil, optionalConstraints: nil)
        guard let sdp = await withCheckedContinuation({ (cont: CheckedContinuation<RTCSessionDescription?, Never>) in
            pc.offer(for: constraints) { sdp, _ in cont.resume(returning: sdp) }
        }) else { return nil }
        guard await setLocal(sdp) else { return nil }
        await waitForIce()
        return pc.localDescription?.sdp
    }

    func acceptOffer(_ sdp: String) async -> String? {
        let remote = RTCSessionDescription(type: .offer, sdp: sdp)
        guard await setRemote(remote) else { return nil }
        let constraints = RTCMediaConstraints(mandatoryConstraints: nil, optionalConstraints: nil)
        guard let answer = await withCheckedContinuation({ (cont: CheckedContinuation<RTCSessionDescription?, Never>) in
            pc.answer(for: constraints) { sdp, _ in cont.resume(returning: sdp) }
        }) else { return nil }
        guard await setLocal(answer) else { return nil }
        await waitForIce()
        return pc.localDescription?.sdp
    }

    func applyAnswer(_ sdp: String) async {
        guard pc.signalingState == .haveLocalOffer else { return }
        _ = await setRemote(RTCSessionDescription(type: .answer, sdp: sdp))
    }

    func close() {
        iceWaiters.removeAll()
        pc.close()
    }

    func inboundVideoBytes() async -> Int {
        await withCheckedContinuation { cont in
            pc.statistics { report in
                var bytes = 0
                for stat in report.statistics.values where stat.type == "inbound-rtp" {
                    if stat.values["kind"] as? String == "video" {
                        bytes += (stat.values["bytesReceived"] as? NSNumber)?.intValue ?? 0
                    }
                }
                cont.resume(returning: bytes)
            }
        }
    }

    private func setLocal(_ sdp: RTCSessionDescription) async -> Bool {
        await withCheckedContinuation { cont in
            pc.setLocalDescription(sdp) { err in cont.resume(returning: err == nil) }
        }
    }

    private func setRemote(_ sdp: RTCSessionDescription) async -> Bool {
        await withCheckedContinuation { cont in
            pc.setRemoteDescription(sdp) { err in cont.resume(returning: err == nil) }
        }
    }

    private func waitForIce(timeout: TimeInterval = 4) async {
        if pc.iceGatheringState == .complete { return }
        await withCheckedContinuation { (cont: CheckedContinuation<Void, Never>) in
            var done = false
            let finish = {
                if done { return }
                done = true
                cont.resume()
            }
            iceWaiters.append(finish)
            DispatchQueue.main.asyncAfter(deadline: .now() + timeout, execute: finish)
        }
    }

    func peerConnection(_ peerConnection: RTCPeerConnection, didChange stateChanged: RTCSignalingState) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didAdd stream: RTCMediaStream) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didRemove stream: RTCMediaStream) {}
    func peerConnectionShouldNegotiate(_ peerConnection: RTCPeerConnection) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCIceConnectionState) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCIceGatheringState) {
        if newState == .complete {
            let waiters = iceWaiters
            iceWaiters.removeAll()
            waiters.forEach { $0() }
        }
    }
    func peerConnection(_ peerConnection: RTCPeerConnection, didGenerate candidate: RTCIceCandidate) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didRemove candidates: [RTCIceCandidate]) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didOpen dataChannel: RTCDataChannel) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCPeerConnectionState) {
        onState?(newState)
    }
    func peerConnection(_ peerConnection: RTCPeerConnection, didAdd rtpReceiver: RTCRtpReceiver, streams: [RTCMediaStream]) {
        if let track = rtpReceiver.track as? RTCVideoTrack { onVideo?(track) }
        if let track = rtpReceiver.track as? RTCAudioTrack { onAudio?(track) }
    }
}

final class CameraEngine {
    let videoTrack: RTCVideoTrack
    let audioTrack: RTCAudioTrack
    private(set) var front = false
    private let source: RTCVideoSource
    private let capturer: RTCCameraVideoCapturer
    private let placeholderCapturer: RTCVideoCapturer
    private var running = false
    private var placeholderTimer: Timer?
    private var observers: [NSObjectProtocol] = []

    init() {
        source = PeerRtc.factory.videoSource()
        capturer = RTCCameraVideoCapturer(delegate: source)
        placeholderCapturer = RTCVideoCapturer(delegate: source)
        videoTrack = PeerRtc.factory.videoTrack(with: source, trackId: "bin-v")
        let audio = PeerRtc.factory.audioSource(with: RTCMediaConstraints(mandatoryConstraints: nil, optionalConstraints: nil))
        audioTrack = PeerRtc.factory.audioTrack(with: audio, trackId: "bin-a")
        // iOS stops the camera when the phone locks or the app leaves the screen. Sound keeps going
        // (background audio mode), and a still frame keeps viewers from treating the stream as frozen.
        let center = NotificationCenter.default
        observers.append(center.addObserver(forName: .AVCaptureSessionWasInterrupted, object: nil, queue: .main) { [weak self] _ in
            self?.showPlaceholder(true)
        })
        observers.append(center.addObserver(forName: .AVCaptureSessionInterruptionEnded, object: nil, queue: .main) { [weak self] _ in
            self?.showPlaceholder(false)
        })
        observers.append(center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in
            self?.showPlaceholder(true)
        })
        observers.append(center.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
            self?.resume()
        })
    }

    deinit {
        observers.forEach(NotificationCenter.default.removeObserver)
        placeholderTimer?.invalidate()
    }

    func start(front: Bool? = nil) {
        if let front { self.front = front }
        guard let device = currentDevice(), let format = bestFormat(device) else { return }
        capturer.startCapture(with: device, format: format, fps: 24)
        running = true
    }

    /// Switch between the back and front camera. Peers keep the same track, so nobody reconnects.
    func flip() {
        front.toggle()
        if running { start() }
    }

    func stop() {
        guard running else { return }
        showPlaceholder(false)
        capturer.stopCapture()
        running = false
    }

    private func resume() {
        guard running else { return }
        showPlaceholder(false)
        start()
    }

    private func currentDevice() -> AVCaptureDevice? {
        let position: AVCaptureDevice.Position = front ? .front : .back
        let devices = RTCCameraVideoCapturer.captureDevices()
        return devices.first { $0.position == position } ?? devices.first
    }

    private func bestFormat(_ device: AVCaptureDevice) -> AVCaptureDevice.Format? {
        let formats = RTCCameraVideoCapturer.supportedFormats(for: device)
        return formats.min { lhs, rhs in
            func area(_ f: AVCaptureDevice.Format) -> Int {
                let d = CMVideoFormatDescriptionGetDimensions(f.formatDescription)
                return Int(d.width * d.height)
            }
            return abs(area(lhs) - 960 * 540) < abs(area(rhs) - 960 * 540)
        } ?? formats.last
    }

    private func showPlaceholder(_ on: Bool) {
        placeholderTimer?.invalidate()
        placeholderTimer = nil
        guard on, running, let buffer = Self.placeholderBuffer else { return }
        let push = { [weak self] in
            guard let self else { return }
            let frame = RTCVideoFrame(
                buffer: RTCCVPixelBuffer(pixelBuffer: buffer),
                rotation: ._0,
                timeStampNs: Int64(CACurrentMediaTime() * 1_000_000_000)
            )
            self.source.capturer(self.placeholderCapturer, didCapture: frame)
        }
        push()
        placeholderTimer = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { _ in push() }
    }

    private static let placeholderBuffer: CVPixelBuffer? = {
        let width = 960, height = 540
        var buffer: CVPixelBuffer?
        let attrs = [kCVPixelBufferCGImageCompatibilityKey: true, kCVPixelBufferCGBitmapContextCompatibilityKey: true] as CFDictionary
        guard CVPixelBufferCreate(kCFAllocatorDefault, width, height, kCVPixelFormatType_32BGRA, attrs, &buffer) == kCVReturnSuccess,
              let buffer else { return nil }
        CVPixelBufferLockBaseAddress(buffer, [])
        defer { CVPixelBufferUnlockBaseAddress(buffer, []) }
        guard let ctx = CGContext(
            data: CVPixelBufferGetBaseAddress(buffer),
            width: width,
            height: height,
            bitsPerComponent: 8,
            bytesPerRow: CVPixelBufferGetBytesPerRow(buffer),
            space: CGColorSpaceCreateDeviceRGB(),
            bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue
        ) else { return nil }
        ctx.setFillColor(UIColor(white: 0.08, alpha: 1).cgColor)
        ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))
        UIGraphicsPushContext(ctx)
        ctx.translateBy(x: 0, y: CGFloat(height))
        ctx.scaleBy(x: 1, y: -1)
        let style = NSMutableParagraphStyle()
        style.alignment = .center
        let title: [NSAttributedString.Key: Any] = [.font: UIFont.boldSystemFont(ofSize: 40), .foregroundColor: UIColor.white, .paragraphStyle: style]
        let body: [NSAttributedString.Key: Any] = [.font: UIFont.systemFont(ofSize: 26), .foregroundColor: UIColor(white: 0.75, alpha: 1), .paragraphStyle: style]
        ("Camera paused" as NSString).draw(in: CGRect(x: 0, y: 200, width: width, height: 50), withAttributes: title)
        ("Sound is still live. The video comes back when the broadcaster unlocks the phone." as NSString)
            .draw(in: CGRect(x: 80, y: 270, width: width - 160, height: 80), withAttributes: body)
        UIGraphicsPopContext()
        return buffer
    }()
}
