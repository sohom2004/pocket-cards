package com.pocketcards.app

import android.view.Surface
import kotlin.math.abs
import kotlin.math.asin
import kotlin.math.atan2
import kotlin.math.exp
import kotlin.math.sqrt

/**
 * Turns "which way is up, seen from the phone" into the two numbers the card uses.
 *
 * Input is the up direction in device coordinates (x: right edge, y: top edge, z: out of the
 * screen). A phone lying face-up gives (0, 0, 1); held upright it gives (0, 1, 0). Both the
 * rotation-vector sensors and a plain accelerometer can supply it.
 *
 * Output is x, y in -1..1, relative to how the phone was being held when tracking started:
 *  x > 0  the right edge has dropped away from the viewer
 *  y < 0  the top edge has dropped away from the viewer
 * The rest pose follows the phone slowly, so the card settles back to centre in any posture.
 */
class TiltTracker(
    private val rangeDeg: Float = 20f,
    private val settleSeconds: Float = 6f,
) {
    private var hasBase = false
    private var baseRoll = 0f
    private var basePitch = 0f
    /** A big move is in progress: follow it quickly until the card is back at centre. */
    private var recentring = false

    var x = 0f
        private set
    var y = 0f
        private set

    fun reset() {
        hasBase = false
        recentring = false
        x = 0f
        y = 0f
    }

    /** [up] need not be normalised. [dt] is seconds since the previous reading. */
    fun update(up: FloatArray, displayRotation: Int, dt: Float) {
        val len = sqrt(up[0] * up[0] + up[1] * up[1] + up[2] * up[2])
        if (len < 1e-4f) return
        var ux = up[0] / len
        var uy = up[1] / len
        val uz = up[2] / len
        // Express the vector in the axes of the screen as currently rotated.
        when (displayRotation) {
            Surface.ROTATION_90 -> { val t = ux; ux = -uy; uy = t }
            Surface.ROTATION_180 -> { ux = -ux; uy = -uy }
            Surface.ROTATION_270 -> { val t = ux; ux = uy; uy = -t }
        }
        val roll = Math.toDegrees(asin(ux.coerceIn(-1f, 1f).toDouble())).toFloat()
        val pitch = Math.toDegrees(atan2(uy.toDouble(), uz.toDouble())).toFloat()
        if (!hasBase) {
            hasBase = true
            baseRoll = roll
            basePitch = pitch
        }
        var dRoll = roll - baseRoll
        var dPitch = wrap(pitch - basePitch)
        // Drift the rest pose towards the current one. Far outside the range the phone was put
        // down or picked up, not tilted to look at the card: then catch up quickly, all the way.
        if (abs(dRoll) > rangeDeg * 2 || abs(dPitch) > rangeDeg * 2) recentring = true
        else if (abs(dRoll) < 2f && abs(dPitch) < 2f) recentring = false
        val k = 1f - exp(-dt.coerceIn(0f, 0.25f) / (if (recentring) 0.35f else settleSeconds))
        baseRoll += dRoll * k
        basePitch = wrap(basePitch + dPitch * k)
        dRoll = roll - baseRoll
        dPitch = wrap(pitch - basePitch)
        x = (-dRoll / rangeDeg).coerceIn(-1f, 1f)
        y = (dPitch / rangeDeg).coerceIn(-1f, 1f)
    }

    private fun wrap(deg: Float): Float {
        var d = deg % 360f
        if (d > 180f) d -= 360f
        if (d < -180f) d += 360f
        return d
    }

    companion object {
        /** Up direction from a rotation matrix (device to world, z up): its third row. */
        fun upFromRotationMatrix(r: FloatArray, out: FloatArray) {
            out[0] = r[6]
            out[1] = r[7]
            out[2] = r[8]
        }
    }
}
