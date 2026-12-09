package com.pocketcards.app

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.SystemClock
import kotlin.math.abs
import kotlin.math.exp

/**
 * Reads the phone's tilt for the 3D card. Uses the best motion sensor the phone has:
 * game rotation vector (gyroscope + accelerometer, smooth and drift-free for this purpose),
 * then rotation vector, then a plain accelerometer, which every phone has. With none of them
 * [start] returns false and the card keeps its idle sway.
 */
class TiltSensor(
    context: Context,
    private val displayRotation: () -> Int,
    /** Test builds only: skip the rotation-vector sensors, as on a phone without a gyroscope. */
    accelerometerOnly: Boolean = false,
    private val onTilt: (x: Float, y: Float) -> Unit,
) : SensorEventListener {
    private val manager = context.getSystemService(Context.SENSOR_SERVICE) as? SensorManager
    private val sensor: Sensor? = manager?.let {
        (if (accelerometerOnly) null else it.getDefaultSensor(Sensor.TYPE_GAME_ROTATION_VECTOR) ?: it.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR))
            ?: it.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
    }
    private val tracker = TiltTracker()
    private val matrix = FloatArray(9)
    private val up = FloatArray(3)
    private val smooth = FloatArray(3)
    private var hasSmooth = false
    private var lastNanos = 0L
    private var lastSentMs = 0L
    private var sentX = 0f
    private var sentY = 0f
    var running = false
        private set

    val available: Boolean get() = sensor != null
    val sensorName: String get() = sensor?.name ?: "none"

    fun start(): Boolean {
        val s = sensor ?: return false
        if (running) return true
        tracker.reset()
        hasSmooth = false
        lastNanos = 0L
        running = manager?.registerListener(this, s, SensorManager.SENSOR_DELAY_GAME) == true
        return running
    }

    fun stop() {
        if (!running) return
        running = false
        manager?.unregisterListener(this)
    }

    override fun onSensorChanged(event: SensorEvent) {
        val dt = if (lastNanos == 0L) 0f else (event.timestamp - lastNanos) / 1e9f
        lastNanos = event.timestamp
        if (event.sensor.type == Sensor.TYPE_ACCELEROMETER) {
            // Raw acceleration also contains hand shake: low-pass it to get gravity.
            val a = if (hasSmooth) 1f - exp(-dt.coerceIn(0f, 0.25f) / 0.11f) else 1f
            for (i in 0..2) smooth[i] += (event.values[i] - smooth[i]) * a
            hasSmooth = true
            up[0] = smooth[0]; up[1] = smooth[1]; up[2] = smooth[2]
        } else {
            SensorManager.getRotationMatrixFromVector(matrix, event.values)
            TiltTracker.upFromRotationMatrix(matrix, up)
        }
        tracker.update(up, displayRotation(), dt)
        // At most ~60 updates a second, and none while the phone is still.
        val now = SystemClock.uptimeMillis()
        if (now - lastSentMs < 15) return
        if (abs(tracker.x - sentX) < 0.003f && abs(tracker.y - sentY) < 0.003f) return
        lastSentMs = now
        sentX = tracker.x
        sentY = tracker.y
        onTilt(sentX, sentY)
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit
}
