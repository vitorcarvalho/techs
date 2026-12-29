package pt.bin.app

import android.content.Intent
import android.os.Bundle
import android.view.Menu
import android.view.MenuItem
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.google.android.material.appbar.MaterialToolbar
import com.google.android.material.textfield.TextInputEditText
import org.json.JSONObject
import org.osmdroid.tileprovider.tilesource.TileSourceFactory
import org.osmdroid.util.GeoPoint
import org.osmdroid.views.MapView
import org.osmdroid.views.overlay.Marker

class MainActivity : AppCompatActivity() {
    private lateinit var map: MapView
    private lateinit var list: RecyclerView
    private lateinit var count: TextView
    private lateinit var relays: TextView
    private val streams = linkedMapOf<String, StreamInfo>()
    private var client: NostrClient? = null
    private val adapter = StreamAdapter { openWatch(it) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        val toolbar = findViewById<MaterialToolbar>(R.id.toolbar)
        setSupportActionBar(toolbar)
        map = findViewById(R.id.map)
        list = findViewById(R.id.list)
        count = findViewById(R.id.liveCount)
        relays = findViewById(R.id.relayStatus)
        findViewById<TextInputEditText>(R.id.search).addTextChangedListener(SimpleWatcher { refresh() })
        map.setTileSource(TileSourceFactory.MAPNIK)
        map.setMultiTouchControls(true)
        map.controller.setZoom(2.5)
        map.controller.setCenter(GeoPoint(30.0, 0.0))
        list.layoutManager = LinearLayoutManager(this)
        list.adapter = adapter
        val nostr = NostrClient(BinConfig.relays, NostrClient.randomSecret())
        client = nostr
        nostr.onStatus = { up, total -> runOnUiThread { relays.text = if (up == 0) "Offline" else "$up/$total relays" } }
        nostr.connect()
        val since = (System.currentTimeMillis() / 1000).toInt() - 6 * 3600
        nostr.subscribe(JSONObject().put("kinds", org.json.JSONArray().put(BinProtocol.KIND_LIVE)).put("#t", org.json.JSONArray().put(BinProtocol.APP_TAG)).put("since", since)) { event ->
            val tags = (0 until event.getJSONArray("tags").length()).map { i ->
                val row = event.getJSONArray("tags").getJSONArray(i)
                (0 until row.length()).map { row.getString(it) }
            }
            val info = parseAnnouncement(event.getInt("kind"), event.getInt("created_at"), event.getString("pubkey"), tags) ?: return@subscribe
            runOnUiThread {
                val prev = streams[info.key]
                if (prev == null || info.updatedAt >= prev.updatedAt) {
                    streams[info.key] = info
                    refresh()
                }
            }
        }
    }

    private fun visible(): List<StreamInfo> {
        val q = findViewById<TextInputEditText>(R.id.search).text?.toString()?.trim()?.trimStart('#')?.lowercase().orEmpty()
        return streams.values.filter { isLive(it) }.filter {
            q.isEmpty() || it.title.lowercase().contains(q) || it.tags.any { t -> t.contains(q) }
        }.sortedWith(compareByDescending<StreamInfo> { it.viewers }.thenByDescending { it.startedAt })
    }

    private fun refresh() {
        val live = visible()
        count.text = "${live.size} live now"
        adapter.submit(live)
        map.overlays.removeAll { it is Marker }
        for (s in live) {
            val g = s.geohash ?: continue
            val (lat, lon) = Geo.decode(g)
            val m = Marker(map)
            m.position = GeoPoint(lat, lon)
            m.title = s.title
            m.setOnMarkerClickListener { _, _ -> openWatch(s); true }
            map.overlays.add(m)
        }
        map.invalidate()
    }

    private fun openWatch(s: StreamInfo) {
        startActivity(Intent(this, WatchActivity::class.java).putExtra("pubkey", s.pubkey).putExtra("id", s.streamId).putExtra("title", s.title).putExtra("viewers", s.viewers).putExtra("started", s.startedAt).putExtra("type", s.type.id).putExtra("reactions", s.reactions))
    }

    override fun onCreateOptionsMenu(menu: Menu): Boolean {
        menuInflater.inflate(R.menu.toolbar, menu)
        return true
    }

    override fun onOptionsItemSelected(item: MenuItem): Boolean {
        if (item.itemId == R.id.action_live) {
            startActivity(Intent(this, BroadcastActivity::class.java))
            return true
        }
        if (item.itemId == R.id.action_share) {
            startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_TEXT, "https://bin.pt/")
            }, getString(R.string.share)))
            return true
        }
        return super.onOptionsItemSelected(item)
    }

    override fun onDestroy() {
        client?.close()
        super.onDestroy()
    }
}

class StreamAdapter(private val onClick: (StreamInfo) -> Unit) : RecyclerView.Adapter<StreamVH>() {
    private var items: List<StreamInfo> = emptyList()
    fun submit(v: List<StreamInfo>) { items = v; notifyDataSetChanged() }
    override fun onCreateViewHolder(parent: android.view.ViewGroup, viewType: Int): StreamVH {
        val tv = android.widget.TextView(parent.context).apply {
            setPadding(24, 28, 24, 28)
            minHeight = (44 * resources.displayMetrics.density).toInt()
            textSize = 16f
        }
        return StreamVH(tv)
    }
    override fun getItemCount() = items.size
    override fun onBindViewHolder(holder: StreamVH, position: Int) {
        val s = items[position]
        (holder.itemView as android.widget.TextView).text = "${s.title}\n${s.type.reaction} ${s.type.label} · ${s.viewers} watching · ${timeAgo(s.startedAt)}"
        holder.itemView.setOnClickListener { onClick(s) }
    }
}

class StreamVH(view: android.view.View) : RecyclerView.ViewHolder(view)

class SimpleWatcher(val fn: () -> Unit) : android.text.TextWatcher {
    override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
    override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) { fn() }
    override fun afterTextChanged(s: android.text.Editable?) {}
}
