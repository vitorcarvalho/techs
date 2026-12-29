package pt.bin.app

import android.content.Context
import org.webrtc.Camera2Enumerator
import org.webrtc.DefaultVideoDecoderFactory
import org.webrtc.DefaultVideoEncoderFactory
import org.webrtc.EglBase
import org.webrtc.MediaConstraints
import org.webrtc.PeerConnection
import org.webrtc.PeerConnectionFactory
import org.webrtc.RtpTransceiver
import org.webrtc.SdpObserver
import org.webrtc.SessionDescription
import org.webrtc.SurfaceTextureHelper
import org.webrtc.CameraVideoCapturer
import org.webrtc.VideoTrack
import org.webrtc.AudioTrack
import org.webrtc.MediaStreamTrack
import org.webrtc.PeerConnection.IceGatheringState
import org.webrtc.PeerConnection.PeerConnectionState
import org.webrtc.RtpReceiver
import org.webrtc.IceCandidate
import org.webrtc.MediaStream
import org.webrtc.DataChannel
import android.os.Handler
import android.os.Looper

object WebRtc {
    lateinit var factory: PeerConnectionFactory
        private set
    lateinit var egl: EglBase
        private set

    fun ensure(ctx: Context) {
        if (this::factory.isInitialized) return
        val app = ctx.applicationContext
        PeerConnectionFactory.initialize(PeerConnectionFactory.InitializationOptions.builder(app).createInitializationOptions())
        egl = EglBase.create()
        factory = PeerConnectionFactory.builder()
            .setVideoEncoderFactory(DefaultVideoEncoderFactory(egl.eglBaseContext, true, true))
            .setVideoDecoderFactory(DefaultVideoDecoderFactory(egl.eglBaseContext))
            .createPeerConnectionFactory()
    }

    fun ice(): List<PeerConnection.IceServer> =
        BinConfig.stun.map { PeerConnection.IceServer.builder(it).createIceServer() }
}

open class EmptySdp : SdpObserver {
    override fun onCreateSuccess(sdp: SessionDescription) {}
    override fun onSetSuccess() {}
    override fun onCreateFailure(error: String) {}
    override fun onSetFailure(error: String) {}
}

class ManagedPeer(relayOnly: Boolean) {
    private val main = Handler(Looper.getMainLooper())
    private var iceWaiters = mutableListOf<() -> Unit>()
    var onVideo: ((VideoTrack) -> Unit)? = null
    var onAudio: ((AudioTrack) -> Unit)? = null
    var onState: ((PeerConnectionState) -> Unit)? = null
    val pc: PeerConnection

    init {
        val rtc = PeerConnection.RTCConfiguration(WebRtc.ice()).apply {
            sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN
            bundlePolicy = PeerConnection.BundlePolicy.MAXBUNDLE
            iceTransportsType = if (relayOnly) PeerConnection.IceTransportsType.RELAY else PeerConnection.IceTransportsType.ALL
        }
        pc = WebRtc.factory.createPeerConnection(rtc, object : PeerConnection.Observer {
            override fun onSignalingChange(state: PeerConnection.SignalingState) {}
            override fun onIceConnectionChange(state: PeerConnection.IceConnectionState) {}
            override fun onIceConnectionReceivingChange(receiving: Boolean) {}
            override fun onIceGatheringChange(state: IceGatheringState) {
                if (state == IceGatheringState.COMPLETE) {
                    val waiters = iceWaiters.toList()
                    iceWaiters.clear()
                    waiters.forEach { it() }
                }
            }
            override fun onIceCandidate(candidate: IceCandidate) {}
            override fun onIceCandidatesRemoved(candidates: Array<out IceCandidate>) {}
            override fun onAddStream(stream: MediaStream) {}
            override fun onRemoveStream(stream: MediaStream) {}
            override fun onDataChannel(dc: DataChannel) {}
            override fun onRenegotiationNeeded() {}
            override fun onAddTrack(receiver: RtpReceiver, streams: Array<out MediaStream>) {
                when (val t = receiver.track()) {
                    is VideoTrack -> onVideo?.invoke(t)
                    is AudioTrack -> onAudio?.invoke(t)
                }
            }
            override fun onConnectionChange(newState: PeerConnectionState) {
                onState?.invoke(newState)
            }
        })!!
    }

    fun addSendTransceivers() {
        val init = RtpTransceiver.RtpTransceiverInit(RtpTransceiver.RtpTransceiverDirection.SEND_ONLY)
        pc.addTransceiver(MediaStreamTrack.MediaType.MEDIA_TYPE_VIDEO, init)
        pc.addTransceiver(MediaStreamTrack.MediaType.MEDIA_TYPE_AUDIO, init)
    }

    fun attach(video: VideoTrack?, audio: AudioTrack?) {
        pc.transceivers.forEach { t ->
            when (t.mediaType) {
                MediaStreamTrack.MediaType.MEDIA_TYPE_VIDEO -> t.sender.setTrack(video, false)
                MediaStreamTrack.MediaType.MEDIA_TYPE_AUDIO -> t.sender.setTrack(audio, false)
                else -> {}
            }
        }
    }

    fun capVideo(maxBitrate: Int, maxFramerate: Int) {
        pc.senders.filter { it.track()?.kind() == "video" }.forEach { sender ->
            val params = sender.parameters
            if (params.encodings.isNotEmpty()) {
                params.encodings[0].maxBitrateBps = maxBitrate
                params.encodings[0].maxFramerate = maxFramerate
                sender.parameters = params
            }
        }
    }

    fun offerSdp(done: (String?) -> Unit) {
        pc.createOffer(object : EmptySdp() {
            override fun onCreateSuccess(sdp: SessionDescription) {
                pc.setLocalDescription(object : EmptySdp() {
                    override fun onSetSuccess() = waitIce { done(pc.localDescription?.description) }
                    override fun onSetFailure(error: String) { done(null) }
                }, sdp)
            }
            override fun onCreateFailure(error: String) { done(null) }
        }, MediaConstraints())
    }

    fun acceptOffer(sdp: String, done: (String?) -> Unit) {
        val remote = SessionDescription(SessionDescription.Type.OFFER, sdp)
        pc.setRemoteDescription(object : EmptySdp() {
            override fun onSetSuccess() {
                pc.createAnswer(object : EmptySdp() {
                    override fun onCreateSuccess(answer: SessionDescription) {
                        pc.setLocalDescription(object : EmptySdp() {
                            override fun onSetSuccess() = waitIce { done(pc.localDescription?.description) }
                            override fun onSetFailure(error: String) { done(null) }
                        }, answer)
                    }
                    override fun onCreateFailure(error: String) { done(null) }
                }, MediaConstraints())
            }
            override fun onSetFailure(error: String) { done(null) }
        }, remote)
    }

    fun applyAnswer(sdp: String, done: () -> Unit = {}) {
        if (pc.signalingState() != PeerConnection.SignalingState.HAVE_LOCAL_OFFER) {
            done(); return
        }
        pc.setRemoteDescription(object : EmptySdp() {
            override fun onSetSuccess() { done() }
            override fun onSetFailure(error: String) { done() }
        }, SessionDescription(SessionDescription.Type.ANSWER, sdp))
    }

    fun inboundVideoBytes(done: (Long) -> Unit) {
        pc.getStats { report ->
            var bytes = 0L
            report.statsMap.values.forEach { s ->
                if (s.type == "inbound-rtp" && s.members["kind"] == "video") {
                    bytes += (s.members["bytesReceived"] as? Number)?.toLong() ?: 0L
                }
            }
            done(bytes)
        }
    }

    fun close() {
        iceWaiters.clear()
        pc.close()
        pc.dispose()
    }

    private fun waitIce(timeoutMs: Long = 4000, done: () -> Unit) {
        if (pc.iceGatheringState() == IceGatheringState.COMPLETE) {
            done(); return
        }
        var finished = false
        val finish = {
            if (!finished) {
                finished = true
                done()
            }
        }
        iceWaiters += finish
        main.postDelayed(finish, timeoutMs)
    }
}

class CameraEngine(ctx: Context) {
    val videoTrack: VideoTrack
    val audioTrack: AudioTrack
    var front = false
        private set
    private val capturer: CameraVideoCapturer
    private val helper: SurfaceTextureHelper
    private var running = false

    init {
        WebRtc.ensure(ctx)
        helper = SurfaceTextureHelper.create("bin-cap", WebRtc.egl.eglBaseContext)
        val source = WebRtc.factory.createVideoSource(false)
        val enumerator = Camera2Enumerator(ctx)
        val name = enumerator.deviceNames.firstOrNull { enumerator.isBackFacing(it) } ?: enumerator.deviceNames.first()
        front = enumerator.isFrontFacing(name)
        capturer = enumerator.createCapturer(name, null)
        capturer.initialize(helper, ctx, source.capturerObserver)
        videoTrack = WebRtc.factory.createVideoTrack("bin-v", source)
        audioTrack = WebRtc.factory.createAudioTrack("bin-a", WebRtc.factory.createAudioSource(MediaConstraints()))
    }

    fun start() {
        if (running) return
        capturer.startCapture(960, 540, 24)
        running = true
    }

    /** Switch between the back and front camera. Peers keep the same track, so nobody reconnects. */
    fun flip(done: (front: Boolean) -> Unit) {
        capturer.switchCamera(object : CameraVideoCapturer.CameraSwitchHandler {
            override fun onCameraSwitchDone(isFront: Boolean) {
                front = isFront
                done(isFront)
            }
            override fun onCameraSwitchError(error: String) {}
        })
    }

    fun stop() {
        if (!running) return
        try { capturer.stopCapture() } catch (_: InterruptedException) {}
        running = false
    }

    fun release() {
        stop()
        capturer.dispose()
        helper.dispose()
        videoTrack.dispose()
        audioTrack.dispose()
    }
}

fun watchFailure(peer: ManagedPeer, onFail: () -> Unit): () -> Unit {
    var fired = false
    val main = Handler(Looper.getMainLooper())
    var delayed: Runnable? = null
    val fire = {
        if (!fired) {
            fired = true
            delayed?.let { main.removeCallbacks(it) }
            onFail()
        }
    }
    peer.onState = { state ->
        when (state) {
            PeerConnectionState.FAILED, PeerConnectionState.CLOSED -> fire()
            PeerConnectionState.DISCONNECTED -> {
                val r = Runnable { fire() }
                delayed = r
                main.postDelayed(r, 4000)
            }
            else -> delayed?.let { main.removeCallbacks(it) }
        }
    }
    return {
        fired = true
        delayed?.let { main.removeCallbacks(it) }
        peer.onState = null
    }
}
