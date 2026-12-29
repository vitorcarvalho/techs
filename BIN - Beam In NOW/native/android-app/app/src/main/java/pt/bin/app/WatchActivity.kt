package pt.bin.app

import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import org.json.JSONArray
import org.json.JSONObject
import org.webrtc.RendererCommon
import org.webrtc.SurfaceViewRenderer
import org.webrtc.VideoTrack

class WatchActivity : AppCompatActivity() {
    private var client: NostrClient? = null
    private var viewer: NativeViewer? = null
    private var videoTrack: VideoTrack? = null
    private val handler = Handler(Looper.getMainLooper())
    private var stopped = false
    private var playing = false
    private var ended = false
    private lateinit var overlay: TextView
    private lateinit var renderer: SurfaceViewRenderer
    private lateinit var chat: TextView
    private lateinit var meta: TextView
    private lateinit var react: Button
    private lateinit var ref: String
    private lateinit var broadcaster: String
    private var type = BroadcastType.GENERAL
    private var viewers = 0
    private var startedAt = 0
    private var reactions = 0
    private var pendingReactions = 0
    private val flushReactions = Runnable { sendReactions() }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_watch)
        WebRtc.ensure(this)
        renderer = findViewById(R.id.video)
        renderer.init(WebRtc.egl.eglBaseContext, null)
        renderer.setScalingType(RendererCommon.ScalingType.SCALE_ASPECT_FILL)
        renderer.setEnableHardwareScaler(true)
        broadcaster = intent.getStringExtra("pubkey") ?: return finish()
        val id = intent.getStringExtra("id") ?: return finish()
        ref = streamRef(broadcaster, id)
        findViewById<TextView>(R.id.title).text = intent.getStringExtra("title") ?: "Live broadcast"
        viewers = intent.getIntExtra("viewers", 0)
        startedAt = intent.getIntExtra("started", 0)
        reactions = intent.getIntExtra("reactions", 0)
        type = BroadcastType.from(intent.getStringExtra("type"))
        overlay = findViewById(R.id.overlay)
        chat = findViewById(R.id.chat)
        meta = findViewById(R.id.meta)
        react = findViewById(R.id.heart)
        renderCounts()
        val input = findViewById<EditText>(R.id.chatInput)
        findViewById<Button>(R.id.refresh).setOnClickListener { startViewer(id) }
        findViewById<Button>(R.id.send).setOnClickListener {
            val text = input.text.toString().trim()
            if (text.isNotEmpty()) {
                client?.publish(BinProtocol.KIND_CHAT, listOf(listOf("a", ref, "", "root")), text.take(280))
                input.text.clear()
            }
        }
        // Taps are batched like on the website: at most one reaction event every two seconds.
        react.setOnClickListener {
            if (pendingReactions++ == 0) handler.postDelayed(flushReactions, 2000)
        }
        val nostr = NostrClient(BinConfig.relays, NostrClient.randomSecret())
        client = nostr
        nostr.connect()
        nostr.subscribe(JSONObject().put("kinds", JSONArray().put(BinProtocol.KIND_CHAT).put(BinProtocol.KIND_HEARTS)).put("#a", JSONArray().put(ref)).put("limit", 200)) { event ->
            if (event.getInt("kind") == BinProtocol.KIND_HEARTS) {
                val n = (event.optString("content").toIntOrNull() ?: 1).coerceIn(1, 50)
                runOnUiThread {
                    reactions += n
                    renderCounts()
                }
                return@subscribe
            }
            val text = event.getString("content").take(280).trim()
            if (text.isEmpty()) return@subscribe
            val name = if (event.getString("pubkey") == broadcaster) "Broadcaster" else shortName(event.getString("pubkey"))
            runOnUiThread { chat.append("$name: $text\n") }
        }
        startViewer(id)
    }

    private fun renderCounts() {
        meta.text = "$viewers watching · ${type.reaction} ${type.label} · live for ${timeAgo(startedAt)}"
        react.text = "${type.reaction}  $reactions"
        react.contentDescription = "Send a ${type.reactionName}. $reactions so far"
    }

    private fun sendReactions() {
        val count = pendingReactions.coerceAtMost(50)
        pendingReactions = 0
        if (count > 0) client?.publish(BinProtocol.KIND_HEARTS, listOf(listOf("a", ref)), count.toString())
    }

    private fun startViewer(id: String) {
        viewer?.stop()
        playing = false
        overlay.visibility = View.VISIBLE
        overlay.text = "Asking the broadcaster for a place in the stream…"
        findViewById<Button>(R.id.refresh).visibility = View.VISIBLE
        viewer = NativeViewer(this, broadcaster, id, { name, text ->
            runOnUiThread {
                overlay.text = text
                playing = name == "playing"
                if (playing) overlay.visibility = View.GONE else overlay.visibility = View.VISIBLE
                if (name == "ended") {
                    ended = true
                    findViewById<Button>(R.id.refresh).visibility = View.GONE
                }
            }
        }, { track ->
            runOnUiThread {
                videoTrack?.removeSink(renderer)
                videoTrack = track
                track.addSink(renderer)
            }
        }, { info ->
            viewers = info.viewers
            type = info.type
            reactions = maxOf(reactions, info.reactions)
            renderCounts()
        })
        handler.postDelayed({
            if (!stopped && !playing && !ended) overlay.text = "Could not start the video. Tap Refresh to try again."
        }, 30_000)
    }

    override fun onDestroy() {
        stopped = true
        handler.removeCallbacksAndMessages(null)
        sendReactions()
        viewer?.stop()
        videoTrack?.removeSink(renderer)
        if (this::renderer.isInitialized) renderer.release()
        client?.close()
        super.onDestroy()
    }
}
