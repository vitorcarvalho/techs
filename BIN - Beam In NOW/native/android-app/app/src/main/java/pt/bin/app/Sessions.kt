package pt.bin.app

import android.content.Context
import android.os.Handler
import android.os.Looper
import org.json.JSONArray
import org.json.JSONObject
import org.webrtc.AudioTrack
import org.webrtc.PeerConnection.PeerConnectionState
import org.webrtc.VideoTrack

private fun sig(t: String, s: String) = JSONObject().put("t", t).put("s", s)

class ChildServer(
    private val client: NostrClient,
    private val streamRef: String,
    var capacity: Int,
    private val maxBitrate: Int,
    private val maxFramerate: Int,
) {
    private data class Child(val peer: ManagedPeer, val stopWatch: () -> Unit)
    private val children = linkedMapOf<String, Child>()
    var video: VideoTrack? = null
    var audio: AudioTrack? = null
    var onChange: (() -> Unit)? = null
    val ids get() = children.keys.toList()

    fun setSource(video: VideoTrack?, audio: AudioTrack?) {
        this.video = video
        this.audio = audio
        children.values.forEach { it.peer.attach(video, audio) }
    }

    fun adopt(child: String) {
        if (children.containsKey(child)) remove(child)
        if (children.size >= capacity) {
            client.sendSignal(child, sig("reject", streamRef).put("reason", "full"))
            return
        }
        val peer = ManagedPeer(false)
        peer.addSendTransceivers()
        peer.attach(video, audio)
        val stop = watchFailure(peer) { remove(child) }
        children[child] = Child(peer, stop)
        onChange?.invoke()
        peer.offerSdp { sdp ->
            if (sdp == null) remove(child)
            else client.sendSignal(child, sig("offer", streamRef).put("sdp", sdp))
        }
    }

    fun answer(child: String, sdp: String) {
        val entry = children[child] ?: return
        entry.peer.applyAnswer(sdp) { entry.peer.capVideo(maxBitrate, maxFramerate) }
    }

    fun remove(child: String) {
        val entry = children.remove(child) ?: return
        entry.stopWatch()
        entry.peer.close()
        onChange?.invoke()
    }

    fun closeAll() {
        children.keys.toList().forEach { remove(it) }
    }
}

class NativeViewer(
    ctx: Context,
    private val broadcaster: String,
    private val streamId: String,
    private val onState: (String, String) -> Unit,
    private val onVideo: (VideoTrack) -> Unit,
    private val onInfo: (StreamInfo) -> Unit = {},
) {
    private val main = Handler(Looper.getMainLooper())
    private val client = NostrClient(BinConfig.relays, NostrClient.randomSecret())
    private val treeRef = streamRef(broadcaster, streamId)
    private val server: ChildServer
    private var parent: String? = null
    private var parentPeer: ManagedPeer? = null
    private var connected = false
    private var stopped = false
    private var pending: Runnable? = null
    private var lastBytes = -1L
    private var frozen = 0
    private val early = linkedMapOf<String, Pair<String, Long>>()
    private var stopWatch: (() -> Unit)? = null

    init {
        WebRtc.ensure(ctx)
        server = ChildServer(client, treeRef, BinConfig.relayCapacity, BinConfig.maxBitrate, BinConfig.frameRate)
        server.onChange = { report() }
        client.onStatus = { _, _ -> }
        client.connect()
        client.onSignal { from, msg -> handle(from, msg) }
        client.subscribe(
            JSONObject().put("kinds", JSONArray().put(BinProtocol.KIND_LIVE)).put("authors", JSONArray().put(broadcaster)).put("#d", JSONArray().put(streamId))
        ) { event ->
            val info = parseAnnouncement(event) ?: return@subscribe
            main.post { onInfo(info) }
            if (info.status == "ended") {
                main.post { onState("ended", "This broadcast has ended.") }
                stop()
            }
        }
        main.post(object : Runnable {
            override fun run() {
                if (stopped) return
                report()
                main.postDelayed(this, 10_000)
            }
        })
        main.post(object : Runnable {
            override fun run() {
                if (stopped) return
                checkFrozen()
                main.postDelayed(this, 3_000)
            }
        })
        join()
    }

    fun stop() {
        if (stopped) return
        stopped = true
        pending?.let { main.removeCallbacks(it) }
        client.sendSignal(broadcaster, sig("leave", treeRef))
        server.closeAll()
        closeParent()
        client.close()
    }

    private fun join() {
        if (stopped) return
        onState("joining", "Asking the broadcaster for a place in the stream…")
        client.sendSignal(broadcaster, sig("join", treeRef).put("cap", BinConfig.relayCapacity).put("mobile", true))
        arm(8000) { join() }
    }

    private fun handle(from: String, msg: JSONObject) {
        if (msg.optString("s") != treeRef || stopped) return
        val fromB = from == broadcaster
        when (msg.optString("t")) {
            "assign" -> {
                if (!fromB) return
                val assigned = msg.optString("parent")
                if (assigned == parent && connected) {
                    pending?.let { main.removeCallbacks(it) }
                    return
                }
                parent = assigned
                onState("waiting", "Connecting to a peer…")
                arm(10_000) { lostParent() }
                val earlyOffer = early.remove(assigned)
                early.clear()
                if (earlyOffer != null && System.currentTimeMillis() - earlyOffer.second < 10_000) {
                    acceptParent(earlyOffer.first)
                }
            }
            "full" -> {
                if (!fromB) return
                onState("full", "Lots of viewers right now. Waiting for a free slot…")
                arm(msg.optInt("retryMs", 15_000)) { join() }
            }
            "adopt" -> if (fromB && connected) server.adopt(msg.optString("child"))
            "offer" -> {
                if (from == parent) acceptParent(msg.optString("sdp"))
                else if (early.size < 4) early[from] = msg.optString("sdp") to System.currentTimeMillis()
            }
            "answer" -> server.answer(from, msg.optString("sdp"))
            "reject" -> if (from == parent) lostParent()
        }
    }

    private fun acceptParent(sdp: String) {
        pending?.let { main.removeCallbacks(it) }
        closeParent()
        onState("connecting", "Connecting to a peer…")
        val peer = ManagedPeer(false)
        parentPeer = peer
        var remoteVideo: VideoTrack? = null
        var remoteAudio: AudioTrack? = null
        val push = { server.setSource(remoteVideo, remoteAudio) }
        peer.onVideo = {
            remoteVideo = it
            onVideo(it)
            push()
        }
        peer.onAudio = {
            remoteAudio = it
            push()
        }
        stopWatch = watchFailure(peer) { lostParent() }
        val fail = peer.onState
        peer.onState = { state ->
            fail?.invoke(state)
            if (state == PeerConnectionState.CONNECTED) {
                connected = true
                lastBytes = -1
                frozen = 0
                onState("playing", "")
                report()
            }
        }
        peer.acceptOffer(sdp) { answer ->
            val p = parent ?: return@acceptOffer
            if (answer != null) client.sendSignal(p, sig("answer", treeRef).put("sdp", answer))
        }
        arm(15_000) { if (!connected) lostParent() }
    }

    private fun lostParent() {
        if (stopped) return
        val lost = parent
        closeParent()
        onState("reconnecting", "Finding another peer…")
        if (lost == null) {
            join(); return
        }
        client.sendSignal(broadcaster, sig("orphan", treeRef).put("lost", lost))
        arm(8000) { join() }
    }

    private fun report() {
        val p = parent ?: return
        if (stopped) return
        client.sendSignal(
            broadcaster,
            sig("report", treeRef)
                .put("parent", if (connected) p else JSONObject.NULL)
                .put("children", JSONArray(server.ids))
                .put("cap", server.capacity),
        )
    }

    private fun checkFrozen() {
        val peer = parentPeer ?: return
        if (!connected) return
        peer.inboundVideoBytes { bytes ->
            if (bytes == lastBytes) {
                if (++frozen >= 2) lostParent()
            } else {
                frozen = 0
                lastBytes = bytes
            }
        }
    }

    private fun closeParent() {
        connected = false
        stopWatch?.invoke()
        stopWatch = null
        parentPeer?.close()
        parentPeer = null
    }

    private fun arm(ms: Int, fn: () -> Unit) {
        pending?.let { main.removeCallbacks(it) }
        val r = Runnable { fn() }
        pending = r
        main.postDelayed(r, ms.toLong())
    }
}

class NativeBroadcaster(
    ctx: Context,
    private val title: String,
    private val tags: List<String>,
    private val type: BroadcastType,
    private var geohash: String?,
    val camera: CameraEngine,
    private val onViewers: (Int) -> Unit,
    private val onReactions: (Int) -> Unit,
) {
    private val main = Handler(Looper.getMainLooper())
    private val client = NostrClient(BinConfig.relays, NostrClient.randomSecret())
    private val streamId = randomStreamId()
    private val startedAt = (System.currentTimeMillis() / 1000).toInt()
    private val tree: TreeCoordinator
    private val server: ChildServer
    private var ended = false
    private var lastAnnounced = -1
    private var lastAnnouncedReactions = 0
    private var lastAnnouncedGeohash: String? = null
    private var lastAnnounceAt = 0L
    var reactions = 0
        private set
    val watchUrl get() = "${BinConfig.publicUrl}/watch.html#${client.pubkey}:$streamId"

    init {
        WebRtc.ensure(ctx)
        camera.start()
        client.connect()
        tree = TreeCoordinator(client.pubkey, BinConfig.broadcasterCapacity, TreeOptions(BinConfig.maxTreeDepth))
        val ref = streamRef(client.pubkey, streamId)
        server = ChildServer(client, ref, BinConfig.broadcasterCapacity, BinConfig.maxBitrate, BinConfig.frameRate)
        server.setSource(camera.videoTrack, camera.audioTrack)
        server.onChange = { tree.report(client.pubkey, NodeReport(null, server.ids, server.capacity)) }
        client.onSignal { from, msg -> handle(from, msg, ref) }
        client.subscribe(
            JSONObject().put("kinds", JSONArray().put(BinProtocol.KIND_HEARTS)).put("#a", JSONArray().put(ref)).put("since", startedAt - 30)
        ) { event ->
            val n = (event.optString("content").toIntOrNull() ?: 1).coerceIn(1, 50)
            main.post {
                if (ended) return@post
                reactions += n
                onReactions(reactions)
            }
        }
        announce("live")
        main.post(object : Runnable {
            override fun run() {
                if (ended) return
                announce("live")
                main.postDelayed(this, 60_000)
            }
        })
        main.post(object : Runnable {
            override fun run() {
                if (ended) return
                tree.prune().forEach { server.remove(it) }
                onViewers(tree.viewerCount)
                val changed = tree.viewerCount != lastAnnounced || reactions != lastAnnouncedReactions || geohash != lastAnnouncedGeohash
                if (changed && System.currentTimeMillis() - lastAnnounceAt > 15_000) announce("live")
                main.postDelayed(this, 5_000)
            }
        })
    }

    fun updateLocation(hash: String?) {
        geohash = hash
    }

    fun stop() {
        if (ended) return
        ended = true
        announce("ended")
        server.closeAll()
        client.close()
    }

    private fun announce(status: String) {
        lastAnnounced = tree.viewerCount
        lastAnnouncedReactions = reactions
        lastAnnouncedGeohash = geohash
        lastAnnounceAt = System.currentTimeMillis()
        val event = buildAnnouncement(streamId, title, status, startedAt, geohash, tags, tree.viewerCount, false, watchUrl, type, reactions)
        client.publish(event.kind, event.tags, event.content)
    }

    private fun handle(from: String, msg: JSONObject, ref: String) {
        if (msg.optString("s") != ref || ended) return
        when (msg.optString("t")) {
            "join" -> place(from, tree.join(from, msg.optInt("cap")), ref)
            "orphan" -> {
                val lost = msg.optString("lost")
                if (lost == client.pubkey) server.remove(from)
                place(from, if (tree.has(from)) tree.orphan(from, lost) else tree.join(from, 0), ref)
            }
            "report" -> {
                val parent = if (msg.isNull("parent")) null else msg.optString("parent")
                val children = msg.optJSONArray("children")?.let { arr -> (0 until arr.length()).map { arr.getString(it) } }.orEmpty()
                tree.report(from, NodeReport(parent, children, msg.optInt("cap")))
            }
            "leave" -> {
                tree.leave(from)
                server.remove(from)
            }
            "answer" -> server.answer(from, msg.optString("sdp"))
        }
        onViewers(tree.viewerCount)
    }

    private fun place(child: String, assignment: Assignment?, ref: String) {
        if (assignment == null) {
            client.sendSignal(child, sig("full", ref).put("retryMs", 15_000))
            return
        }
        client.sendSignal(child, sig("assign", ref).put("parent", assignment.parent).put("depth", assignment.depth))
        if (assignment.parent == client.pubkey) server.adopt(child)
        else client.sendSignal(assignment.parent, sig("adopt", ref).put("child", child))
    }
}
