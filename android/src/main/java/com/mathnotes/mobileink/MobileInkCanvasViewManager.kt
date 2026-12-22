package com.mathnotes.mobileink

import android.graphics.Color
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.annotations.ReactProp

/**
 * MobileInkCanvasViewManager - manages the MobileInkCanvasView which handles drawing.
 * Background patterns are rendered in the C++ Skia layer, not as a separate Android View.
 * This ensures eraser works correctly and view registration is proper.
 */
class MobileInkCanvasViewManager(private val reactContext: ReactApplicationContext) :
    SimpleViewManager<MobileInkCanvasView>() {

    override fun getName() = "MobileInkCanvasView"

    override fun createViewInstance(reactContext: ThemedReactContext): MobileInkCanvasView {
        return MobileInkCanvasView(reactContext)
    }

    override fun getExportedCustomBubblingEventTypeConstants(): Map<String, Any> {
        return mapOf(
            "onDrawingChange" to mapOf(
                "phasedRegistrationNames" to mapOf("bubbled" to "onDrawingChange")
            ),
            "onDrawingBegin" to mapOf(
                "phasedRegistrationNames" to mapOf("bubbled" to "onDrawingBegin")
            ),
            "onInkSelectionChange" to mapOf(
                "phasedRegistrationNames" to mapOf("bubbled" to "onInkSelectionChange")
            )
        )
    }

    @ReactProp(name = "backgroundColor", customType = "Color")
    fun setDrawingBackgroundColor(view: MobileInkCanvasView, color: Int) {
        view.setDrawingBackgroundColor(color)
    }

    @ReactProp(name = "backgroundType")
    fun setBackgroundType(view: MobileInkCanvasView, type: String?) {
        view.setBackgroundType(type ?: "plain")
    }

    @ReactProp(name = "pdfBackgroundUri")
    fun setPdfBackgroundUri(view: MobileInkCanvasView, uri: String?) {
        view.setPdfBackgroundUri(uri)
    }

    @ReactProp(name = "drawingPolicy")
    fun setDrawingPolicy(view: MobileInkCanvasView, policy: String?) {
        view.drawingPolicy = policy ?: "default"
    }

    @ReactProp(name = "holdToShapeEnabled", defaultBoolean = true)
    fun setHoldToShapeEnabled(view: MobileInkCanvasView, enabled: Boolean) {
        view.holdToShapeEnabled = enabled
    }

    @ReactProp(name = "multiFingerTapsEnabled", defaultBoolean = false)
    fun setMultiFingerTapsEnabled(view: MobileInkCanvasView, enabled: Boolean) {
        view.multiFingerTapsEnabled = enabled
    }

    @ReactProp(name = "smoothingLevel")
    fun setSmoothingLevel(view: MobileInkCanvasView, level: String?) {
        view.smoothingLevel = level ?: "low"
    }

    @ReactProp(name = "selectionConfinement")
    fun setSelectionConfinement(view: MobileInkCanvasView, confinement: String?) {
        view.selectionConfinement = confinement ?: "none"
    }

    @ReactProp(name = "selectionConfinementPageCount", defaultInt = 1)
    fun setSelectionConfinementPageCount(view: MobileInkCanvasView, pageCount: Int) {
        view.selectionConfinementPageCount = pageCount
    }

    @ReactProp(name = "selectionConfinementPage", defaultInt = -1)
    fun setSelectionConfinementPage(view: MobileInkCanvasView, page: Int) {
        view.selectionConfinementPage = page
    }

    @ReactProp(name = "renderSuspended")
    fun setRenderSuspended(view: MobileInkCanvasView, suspended: Boolean) {
        view.renderSuspended = suspended
    }

    @ReactProp(name = "renderBackend")
    fun setRenderBackend(view: MobileInkCanvasView, backend: String?) {
        view.renderBackend = backend ?: "ganesh"
    }

    @ReactProp(name = "displayAppearance")
    fun setDisplayAppearance(view: MobileInkCanvasView, appearance: String?) {
        view.displayAppearance = appearance ?: "light"
    }

    @ReactProp(name = "continuousDocument")
    fun setContinuousDocument(view: MobileInkCanvasView, enabled: Boolean) {
        view.continuousDocument = enabled
    }

    @ReactProp(name = "renderScale")
    fun setRenderScale(view: MobileInkCanvasView, scale: Float) {
        view.renderScale = scale
    }

    @ReactProp(name = "renderViewportLeftRatio")
    fun setRenderViewportLeftRatio(view: MobileInkCanvasView, ratio: Float) {
        view.renderViewportLeftRatio = ratio
    }

    @ReactProp(name = "renderViewportTopRatio")
    fun setRenderViewportTopRatio(view: MobileInkCanvasView, ratio: Float) {
        view.renderViewportTopRatio = ratio
    }

    @ReactProp(name = "renderViewportWidthRatio")
    fun setRenderViewportWidthRatio(view: MobileInkCanvasView, ratio: Float) {
        view.renderViewportWidthRatio = ratio
    }

    @ReactProp(name = "renderViewportHeightRatio")
    fun setRenderViewportHeightRatio(view: MobileInkCanvasView, ratio: Float) {
        view.renderViewportHeightRatio = ratio
    }

    private fun parseToolColor(colorHex: String): Int {
        val trimmed = colorHex.trim()
        val hex = trimmed.removePrefix("#")
        if (hex.length == 8 && hex.all { it in '0'..'9' || it in 'a'..'f' || it in 'A'..'F' }) {
            val value = hex.toLong(16)
            val red = ((value shr 24) and 0xFF).toInt()
            val green = ((value shr 16) and 0xFF).toInt()
            val blue = ((value shr 8) and 0xFF).toInt()
            val alpha = (value and 0xFF).toInt()
            return Color.argb(alpha, red, green, blue)
        }

        return Color.parseColor(trimmed)
    }

    override fun receiveCommand(
        root: MobileInkCanvasView,
        commandId: String,
        args: ReadableArray?
    ) {
        when (commandId) {
            "clear" -> root.clear()
            "clearDocumentPage" -> {
                if (args != null && args.size() == 2) root.clearDocumentPage(args.getInt(0), args.getDouble(1).toFloat())
            }
            "undo" -> root.undo()
            "redo" -> root.redo()
            "setTool" -> {
                if (args != null && args.size() >= 3) {
                    val toolType = args.getString(0) ?: "pen"
                    val width = args.getDouble(1).toFloat()
                    val colorHex = args.getString(2) ?: "#000000"
                    val color = parseToolColor(colorHex)
                    root.setTool(toolType, width, color)
                }
            }
            "setToolWithParams" -> {
                if (args != null && args.size() >= 3) {
                    val toolType = args.getString(0) ?: "pen"
                    val width = args.getDouble(1).toFloat()
                    val colorHex = args.getString(2) ?: "#000000"
                    val color = parseToolColor(colorHex)
                    val eraserMode = if (args.size() > 3) args.getString(3) else null
                    root.setToolWithParams(toolType, width, color, eraserMode)
                }
            }
            "selectAt" -> {
                if (args != null && args.size() >= 2) {
                    val x = args.getDouble(0).toFloat()
                    val y = args.getDouble(1).toFloat()
                    root.selectAt(x, y)
                }
            }
            "clearSelection" -> root.clearSelection()
            "deleteSelection" -> root.deleteSelection()
            "copySelection" -> root.copySelection()
            // Aliases used by JS side
            "performCopy" -> root.copySelection()
            "performPaste" -> root.pasteSelection(50f, 50f)
            "performDelete" -> root.deleteSelection()
            "pasteSelection" -> {
                if (args != null && args.size() >= 2) {
                    val offsetX = args.getDouble(0).toFloat()
                    val offsetY = args.getDouble(1).toFloat()
                    root.pasteSelection(offsetX, offsetY)
                }
            }
            "moveSelection" -> {
                if (args != null && args.size() >= 2) {
                    val dx = args.getDouble(0).toFloat()
                    val dy = args.getDouble(1).toFloat()
                    root.moveSelection(dx, dy)
                }
            }
            "finalizeMove" -> root.finalizeMoveSelection()
            "deserializeDrawing" -> {
                // Deserialize from JSON string (format: {"pages":{"0":"<base64>"}})
                // Match iOS behavior: clear canvas when data is empty/missing
                if (args != null && args.size() >= 1) {
                    val jsonString = args.getString(0)
                    if (jsonString != null) {
                        try {
                            // Parse JSON to extract base64 from pages.0
                            val json = org.json.JSONObject(jsonString)
                            val pages = json.optJSONObject("pages")
                            val base64 = pages?.optString("0")
                            if (!base64.isNullOrEmpty()) {
                                val data = android.util.Base64.decode(base64, android.util.Base64.DEFAULT)
                                root.loadDrawingWhenReady(data) { success ->
                                    if (!success) android.util.Log.e("MobileInkCanvasViewManager", "Failed to load drawing")
                                }
                            } else {
                                // Match iOS: clear canvas when no data for page 0
                                root.clearCanvasAsyncForLoad()
                            }
                        } catch (e: Exception) {
                            // Clear on parse error to prevent stale data (match iOS behavior)
                            root.clearCanvasAsyncForLoad()
                            android.util.Log.e("MobileInkCanvasViewManager", "Failed to deserialize drawing", e)
                        }
                    } else {
                        // Clear when jsonString is null
                        root.clearCanvasAsyncForLoad()
                    }
                } else {
                    // Clear when no args provided
                    root.clearCanvasAsyncForLoad()
                }
            }
        }
    }
}
