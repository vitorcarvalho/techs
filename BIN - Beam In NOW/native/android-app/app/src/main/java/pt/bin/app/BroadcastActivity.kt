package pt.bin.app

import android.Manifest
import android.content.pm.PackageManager
import android.location.LocationListener
import android.location.LocationManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.EditText
import android.widget.ImageButton
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import org.webrtc.RendererCommon
import org.webrtc.SurfaceViewRenderer

class BroadcastActivity : AppCompatActivity() {
    private var engine: NativeBroadcaster? = null
    private var camera: CameraEngine? = null
    private val handler = Handler(Looper.getMainLooper())
    private var live = false
    private var startedAt = 0L
    private var viewers = 0
    private var reactions = 0
    private var type = BroadcastType.GENERAL
    private lateinit var loc: TextView
    private lateinit var timer: TextView
    private lateinit var renderer: SurfaceViewRenderer
    private var geohash: String? = null
    private var locationListener: LocationListener? = null

    private val permission = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { granted ->
        if (granted[Manifest.permission.CAMERA] == true) startPreview()
        if (granted[Manifest.permission.ACCESS_FINE_LOCATION] == true || granted[Manifest.permission.ACCESS_COARSE_LOCATION] == true) startGps()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_broadcast)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        WebRtc.ensure(this)
        renderer = findViewById(R.id.preview)
        renderer.init(WebRtc.egl.eglBaseContext, null)
        renderer.setScalingType(RendererCommon.ScalingType.SCALE_ASPECT_FILL)
        renderer.setMirror(false)
        loc = findViewById(R.id.location)
        timer = findViewById(R.id.timer)
        val title = findViewById<EditText>(R.id.title)
        findViewById<Button>(R.id.goLive).setOnClickListener { chooseType { picked -> goLive(title.text.toString(), picked) } }
        findViewById<Button>(R.id.end).setOnClickListener { end() }
        findViewById<ImageButton>(R.id.flip).setOnClickListener {
            camera?.flip { front -> runOnUiThread { renderer.setMirror(front) } }
        }
        val need = mutableListOf<String>()
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) need += Manifest.permission.CAMERA
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) need += Manifest.permission.RECORD_AUDIO
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) need += Manifest.permission.ACCESS_FINE_LOCATION
        if (need.isEmpty()) {
            startPreview()
            startGps()
        } else permission.launch(need.toTypedArray())
        loc.text = "Locating…"
    }

    private fun startPreview() {
        val cam = CameraEngine(this)
        camera = cam
        cam.start()
        cam.videoTrack.addSink(renderer)
        renderer.setMirror(cam.front)
        loc.text = "Camera ready."
    }

    private fun startGps() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED
        ) {
            loc.text = "Location permission is off"
            return
        }
        val lm = getSystemService(LocationManager::class.java)
        val listener = LocationListener { location ->
            if (location.accuracy <= 0 || location.accuracy > 500) {
                loc.text = "Location too rough"
                return@LocationListener
            }
            // Only the precision-7 geohash cell (about ±75 m) is published, never the exact position.
            geohash = Geo.encode(location.latitude, location.longitude, 7)
            loc.text = "On map ±${location.accuracy.toInt()} m"
            engine?.updateLocation(geohash)
        }
        val provider = when {
            lm.isProviderEnabled(LocationManager.GPS_PROVIDER) -> LocationManager.GPS_PROVIDER
            lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER) -> LocationManager.NETWORK_PROVIDER
            else -> null
        }
        if (provider == null) {
            loc.text = "No location"
            return
        }
        lm.requestLocationUpdates(provider, 5000L, 10f, listener)
        locationListener = listener
    }

    private fun chooseType(onPick: (BroadcastType) -> Unit) {
        val types = BroadcastType.entries
        MaterialAlertDialogBuilder(this)
            .setTitle("What are you broadcasting?")
            .setItems(types.map { "${it.reaction}  ${it.label} · ${it.hint}" }.toTypedArray()) { _, i -> onPick(types[i]) }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun goLive(rawTitle: String, picked: BroadcastType) {
        val cam = camera ?: return
        val (title, tags) = splitTitle(rawTitle)
        type = picked
        engine = NativeBroadcaster(this, title, tags, picked, geohash, cam, { n -> viewers = n }, { n -> reactions = n })
        live = true
        startedAt = System.currentTimeMillis() / 1000
        findViewById<Button>(R.id.goLive).visibility = View.GONE
        findViewById<EditText>(R.id.title).visibility = View.GONE
        findViewById<Button>(R.id.end).visibility = View.VISIBLE
        handler.post(object : Runnable {
            override fun run() {
                if (!live) return
                val elapsed = (System.currentTimeMillis() / 1000) - startedAt
                timer.text = "LIVE %02d:%02d · %d watching · %s %d".format(elapsed / 60, elapsed % 60, viewers, type.reaction, reactions)
                handler.postDelayed(this, 1000)
            }
        })
    }

    private fun end() {
        live = false
        engine?.stop()
        engine = null
        finish()
    }

    override fun onDestroy() {
        if (live) engine?.stop()
        locationListener?.let { getSystemService(LocationManager::class.java).removeUpdates(it) }
        camera?.videoTrack?.removeSink(renderer)
        camera?.release()
        if (this::renderer.isInitialized) renderer.release()
        super.onDestroy()
    }
}
