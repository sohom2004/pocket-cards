package com.pocketcards.app

import android.view.Surface
import kotlin.math.cos
import kotlin.math.sin
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class TiltTrackerTest {
    /** Up vector for a phone pitched [pitch] degrees up from flat and rolled [roll] degrees (right edge down = positive). */
    private fun up(pitch: Double, roll: Double): FloatArray {
        val p = Math.toRadians(pitch)
        val r = Math.toRadians(roll)
        // Start from the pitched pose (0, sin p, cos p), then rotate about the phone's own y axis.
        val y = sin(p)
        val z0 = cos(p)
        return floatArrayOf((-sin(r) * z0).toFloat(), y.toFloat(), (cos(r) * z0).toFloat())
    }

    private fun held(t: TiltTracker, v: FloatArray, rotation: Int = Surface.ROTATION_0, seconds: Float = 0.02f) = t.update(v, rotation, seconds)

    @Test fun startsCentredWhateverThePose() {
        for (pitch in listOf(0.0, 30.0, 60.0, 85.0)) {
            val t = TiltTracker()
            held(t, up(pitch, 0.0))
            assertEquals(0f, t.x, 1e-4f)
            assertEquals(0f, t.y, 1e-4f)
        }
    }

    @Test fun rightEdgeDownGivesPositiveX() {
        val t = TiltTracker(rangeDeg = 20f)
        held(t, up(0.0, 0.0))
        held(t, up(0.0, 10.0))
        assertEquals(0.5f, t.x, 0.03f)
        assertEquals(0f, t.y, 0.03f)
        held(t, up(0.0, -10.0))
        assertTrue(t.x < -0.4f)
    }

    @Test fun layingThePhoneFlatterGivesNegativeY() {
        val t = TiltTracker(rangeDeg = 20f)
        held(t, up(45.0, 0.0))
        held(t, up(35.0, 0.0))
        assertEquals(-0.5f, t.y, 0.03f)
        assertEquals(0f, t.x, 0.03f)
        held(t, up(55.0, 0.0))
        assertTrue(t.y > 0.4f)
    }

    @Test fun outputIsClamped() {
        val t = TiltTracker(rangeDeg = 20f)
        held(t, up(45.0, 0.0))
        held(t, up(45.0, 38.0), seconds = 0.001f)
        assertEquals(1f, t.x, 1e-3f)
    }

    @Test fun settlesBackToCentreWhenHeldTilted() {
        val t = TiltTracker(rangeDeg = 20f, settleSeconds = 6f)
        held(t, up(45.0, 0.0))
        repeat(50 * 30) { held(t, up(45.0, 12.0)) } // 30 seconds at 50 Hz
        assertEquals(0f, t.x, 0.02f)
    }

    @Test fun recentresQuicklyAfterABigMove() {
        val t = TiltTracker(rangeDeg = 20f)
        held(t, up(10.0, 0.0))
        repeat(50 * 3) { held(t, up(80.0, 0.0)) } // picked up: 3 seconds later it is centred again
        assertEquals(0f, t.y, 0.11f) // fast catch-up hands over to the slow drift within 2 degrees
    }

    @Test fun landscapeUsesTheScreenAxes() {
        // Phone turned 90 degrees (top edge to the left): the screen's right edge is the phone's bottom edge.
        val t = TiltTracker(rangeDeg = 20f)
        // Lying flat, then the phone's bottom edge (screen right) drops 10 degrees: up gains +y in device axes.
        held(t, floatArrayOf(0f, 0f, 1f), Surface.ROTATION_90)
        val r = Math.toRadians(10.0)
        held(t, floatArrayOf(0f, sin(r).toFloat(), cos(r).toFloat()), Surface.ROTATION_90)
        assertEquals(0.5f, t.x, 0.03f)
    }

    @Test fun rotationMatrixRowIsTheUpVector() {
        val out = FloatArray(3)
        TiltTracker.upFromRotationMatrix(floatArrayOf(1f, 0f, 0f, 0f, 1f, 0f, 0.1f, 0.2f, 0.97f), out)
        assertEquals(0.1f, out[0], 0f)
        assertEquals(0.2f, out[1], 0f)
        assertEquals(0.97f, out[2], 0f)
    }
}
