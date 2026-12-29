import SwiftUI
import WebRTC

struct VideoPane: UIViewRepresentable {
    let track: RTCVideoTrack?
    /// Mirror the local front-camera preview. What viewers receive is never mirrored.
    var mirrored = false

    func makeUIView(context: Context) -> RTCMTLVideoView {
        let view = RTCMTLVideoView(frame: .zero)
        view.videoContentMode = .scaleAspectFill
        return view
    }

    func updateUIView(_ uiView: RTCMTLVideoView, context: Context) {
        uiView.transform = mirrored ? CGAffineTransform(scaleX: -1, y: 1) : .identity
        if context.coordinator.track === track { return }
        context.coordinator.track?.remove(uiView)
        context.coordinator.track = track
        track?.add(uiView)
    }

    static func dismantleUIView(_ uiView: RTCMTLVideoView, coordinator: Coordinator) {
        coordinator.track?.remove(uiView)
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    final class Coordinator {
        var track: RTCVideoTrack?
    }
}
