package com.mathnotes.mobileink

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap

/** Outcome of rendering the current lasso selection for the host app. */
sealed class SelectionImageResult {
    object Empty : SelectionImageResult()
    data class Failed(val message: String) : SelectionImageResult()
    data class Image(val uri: String, val x: Float, val y: Float, val width: Float, val height: Float) : SelectionImageResult()

    fun toWritableMap(): WritableMap = Arguments.createMap().apply {
        when (val result = this@SelectionImageResult) {
            is Empty -> putBoolean("empty", true)
            is Failed -> putString("error", result.message)
            is Image -> {
                putString("uri", result.uri)
                putDouble("x", result.x.toDouble())
                putDouble("y", result.y.toDouble())
                putDouble("width", result.width.toDouble())
                putDouble("height", result.height.toDouble())
            }
        }
    }

    companion object {
        /** "transparent" or "#RRGGBB" to an opaque ARGB value; null when malformed. */
        fun parseBackground(value: String): Int? {
            if (value == "transparent") return 0
            if (value.length != 7 || value[0] != '#') return null
            val rgb = value.substring(1).toLongOrNull(16) ?: return null
            return (0xFF000000L or rgb).toInt()
        }
    }
}
