package com.mathnotes.mobileink

import android.content.Context
import android.graphics.Matrix
import android.graphics.RectF
import android.graphics.Bitmap
import android.graphics.SurfaceTexture
import android.opengl.EGL14
import android.opengl.EGLConfig
import android.opengl.EGLContext
import android.opengl.EGLDisplay
import android.opengl.EGLSurface
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.SystemClock
import android.view.MotionEvent
import android.view.Surface
import android.view.TextureView
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.uimanager.events.RCTEventEmitter

class MobileInkCanvasView(context: Context) : TextureView(context), TextureView.SurfaceTextureListener {

    private val perpendicularAltitude: Float = Math.PI.toFloat() / 2f
    private val minimumStylusPressure: Float = 0.015f
    private val stylusPressureExponent: Float = 0.88f

    @Volatile private var drawingEngine: Long = 0
    @Volatile private var renderWidth: Int = 0
    @Volatile private var renderHeight: Int = 0
    private var logicalWidth: Int = 0
    private var logicalHeight: Int = 0
    private var engineWidth: Int = 0
    private var engineHeight: Int = 0
    private var nativeLibraryAvailable: Boolean = false
    @Volatile private var surfaceReady: Boolean = false
    private val renderThreadLock = Any()
    private var renderThread: HandlerThread? = null
    private var renderHandler: Handler? = null
    private var renderSurface: Surface? = null
    private var eglDisplay: EGLDisplay = EGL14.EGL_NO_DISPLAY
    private var eglContext: EGLContext = EGL14.EGL_NO_CONTEXT
    private var eglSurface: EGLSurface = EGL14.EGL_NO_SURFACE

    // Tool state tracking
    private var currentToolType: String = "pen"
    private var activeStrokeTool: String? = null
    var holdToShapeEnabled: Boolean = true
        set(value) {
            field = value
            if (!value) cancelHoldToShapePreview()
            queueEvent {
                if (drawingEngine != 0L) setHoldToShapeEnabledNative(drawingEngine, value)
            }
            requestInkRender()
        }
    /** "off", "low" (default, historical filter), "medium" or "high". Applies from the next stroke. */
    var smoothingLevel: String = "low"
        set(value) {
            field = value
            queueEvent {
                if (drawingEngine != 0L) applySmoothingLevel(value)
            }
        }
    private fun applySmoothingLevel(level: String) {
        if (!setSmoothingLevelNative(drawingEngine, level)) {
            android.util.Log.w("MobileInkCanvasView", "Ignoring unknown smoothingLevel '$level'")
        }
    }
    /** "none" (default), "canvas" or "page"; see cpp/SelectionConfinement.h. */
    var selectionConfinement: String = "none"
        set(value) {
            field = value
            queueEvent { if (drawingEngine != 0L) applySelectionConfinement() }
        }
    /** Equal pages splitting the canvas height in "page" confinement. */
    var selectionConfinementPageCount: Int = 1
        set(value) {
            field = value
            queueEvent { if (drawingEngine != 0L) applySelectionConfinement() }
        }
    /** The page pastes land on in "page" confinement (the shown page); -1 uses the copy's page. */
    var selectionConfinementPage: Int = -1
        set(value) {
            field = value
            queueEvent { if (drawingEngine != 0L) applySelectionConfinement() }
        }
    private fun applySelectionConfinement() {
        val mode = when (selectionConfinement) {
            "none" -> 0
            "canvas" -> 1
            "page" -> 2
            else -> {
                android.util.Log.w("MobileInkCanvasView", "Ignoring unknown selectionConfinement '$selectionConfinement'")
                0
            }
        }
        setSelectionConfinementNative(drawingEngine, mode, selectionConfinementPageCount.coerceAtLeast(1), selectionConfinementPage)
    }
    private var currentEraserMode: String = "pixel"
    private var currentStrokeWidth: Float = 3f
    private var currentStrokeColor: Int = android.graphics.Color.BLACK
    private val holdToShapeDelayMs: Long = 300
    private val holdToShapeHandler = Handler(Looper.getMainLooper())
    private val holdToShapeRunnable = Runnable { showHoldToShapePreview() }

    // Selection move state
    private var isMovingSelection: Boolean = false
    private var isTransformingSelection: Boolean = false
    private var hasSelectionMoveDelta: Boolean = false
    private var selectionTransformHandleIndex: Int = -1
    private var lastDragX: Float = 0f
    private var lastDragY: Float = 0f

    // A document load waiting for the drawing engine; touched only on the GL thread.
    private class PendingDrawingLoad(val data: ByteArray?, val onComplete: (Boolean) -> Unit)
    private var pendingDrawingLoad: PendingDrawingLoad? = null
    // Ink serialized when the view leaves the window. React can detach and
    // re-attach the same view (e.g. when its parent re-lays out); the GL
    // surface and engine are torn down then, and this restores the drawing
    // into the next engine. Touched only on the GL thread.
    private var detachedDrawing: ByteArray? = null
    private val mainHandler = Handler(Looper.getMainLooper())

    // Pointer that owns the current stroke; see onTouchEvent.
    private var activePointerId: Int = MotionEvent.INVALID_POINTER_ID

    /**
     * Drops a finger stroke that has barely begun when a second finger lands,
     * so multi-finger taps leave no ink in finger-drawing mode.
     */
    var multiFingerTapsEnabled: Boolean = false
    private var strokeDownX = 0f
    private var strokeDownY = 0f

    // Eraser cursor state (for pixel eraser)
    private var eraserCursorX: Float = 0f
    private var eraserCursorY: Float = 0f
    private var showEraserCursor: Boolean = false

    // Background type for pattern rendering (handled in C++ Skia layer)
    private var currentBackgroundType: String = "plain"
    private var currentPdfBackgroundUri: String? = null

    // Drawing policy: "default", "anyinput", or "pencilonly"
    // When "pencilonly", only stylus touches are processed for drawing
    var drawingPolicy: String = "default"
    var renderBackend: String = "ganesh"
    @Volatile var displayAppearance: String = "light"
        set(value) {
            if (field == value) return
            field = value
            requestInkRender()
        }
    var continuousDocument: Boolean = false
        set(value) {
            if (field == value) return
            field = value
            queueEvent {
                if (drawingEngine != 0L) configureDrawingEngine(engineWidth, engineHeight, true)
            }
            if (value) refreshContinuousTexture()
            else surfaceTexture?.let { if (isAvailable) configureAvailableTexture(it, width, height) }
        }
    private val effectiveRenderScale: Float
        get() = floatArrayOf(0.25f, 0.5f, 0.75f, 1f, 1.5f, 2f, 2.5f, 3f, 4f, 5f).minByOrNull { kotlin.math.abs(it - renderScale) } ?: 1f

    private fun continuousViewport(w: Int = width, h: Int = height): RectF {
        val left = renderViewportLeftRatio * w
        val top = renderViewportTopRatio * h
        val maxSide = 4096f / effectiveRenderScale
        return RectF(left, top,
            left + maxOf(1f, minOf(w - left, renderViewportWidthRatio * w, maxSide)),
            top + maxOf(1f, minOf(h - top, renderViewportHeightRatio * h, maxSide)))
    }

    private var continuousTextureUpdatePending = false
    private fun refreshContinuousTexture() {
        if (!continuousDocument || continuousTextureUpdatePending) return
        continuousTextureUpdatePending = true
        post {
            continuousTextureUpdatePending = false
            surfaceTexture?.let { if (isAvailable) configureAvailableTexture(it, width, height) }
        }
    }

    var renderScale: Float = 1f
        set(value) {
            val clamped = value.takeIf { it.isFinite() }?.coerceIn(0.25f, 5f) ?: 1f
            if (field == clamped) return
            field = clamped
            surfaceTexture?.let { texture ->
                if (isAvailable) {
                    configureAvailableTexture(texture, width, height)
                }
            }
            applyRenderViewport()
            requestInkRender(force = true)
        }
    var renderViewportLeftRatio: Float = 0f
        set(value) {
            field = value.takeIf { it.isFinite() }?.coerceIn(0f, 1f) ?: 0f
            refreshContinuousTexture()
            applyRenderViewport()
            requestInkRender(force = true)
        }
    var renderViewportTopRatio: Float = 0f
        set(value) {
            field = value.takeIf { it.isFinite() }?.coerceIn(0f, 1f) ?: 0f
            refreshContinuousTexture()
            applyRenderViewport()
            requestInkRender(force = true)
        }
    var renderViewportWidthRatio: Float = 1f
        set(value) {
            field = value.takeIf { it.isFinite() }?.coerceIn(0.001f, 1f) ?: 1f
            refreshContinuousTexture()
            applyRenderViewport()
            requestInkRender(force = true)
        }
    var renderViewportHeightRatio: Float = 1f
        set(value) {
            field = value.takeIf { it.isFinite() }?.coerceIn(0.001f, 1f) ?: 1f
            refreshContinuousTexture()
            applyRenderViewport()
            requestInkRender(force = true)
        }
    var renderSuspended: Boolean = false
        set(value) {
            if (field == value) return
            field = value
            if (!value) {
                requestInkRender(force = true)
            }
        }

    init {
        // Try to load native library - don't crash if it fails
        nativeLibraryAvailable = ensureLibraryLoaded()
        ensureRenderHandler()
        isOpaque = false
        isClickable = true
        isFocusable = true
        surfaceTextureListener = this
    }

    override fun onSurfaceTextureAvailable(surfaceTexture: SurfaceTexture, width: Int, height: Int) {
        configureAvailableTexture(surfaceTexture, width, height)
    }

    override fun onSurfaceTextureSizeChanged(surfaceTexture: SurfaceTexture, width: Int, height: Int) {
        configureAvailableTexture(surfaceTexture, width, height)
    }

    override fun onSurfaceTextureDestroyed(surfaceTexture: SurfaceTexture): Boolean {
        runOnGlThreadSync(2000) {
            destroyRenderSurface()
            true
        }
        return true
    }

    override fun onSurfaceTextureUpdated(surfaceTexture: SurfaceTexture) = Unit

    override fun onSizeChanged(width: Int, height: Int, oldWidth: Int, oldHeight: Int) {
        super.onSizeChanged(width, height, oldWidth, oldHeight)
        val texture = surfaceTexture
        if (isAvailable && texture != null) {
            configureAvailableTexture(texture, width, height)
        }
    }

    private fun configureAvailableTexture(surfaceTexture: SurfaceTexture, width: Int, height: Int) {
        if (width <= 0 || height <= 0) {
            return
        }

        val visible = if (continuousDocument) continuousViewport(width, height)
            else RectF(0f, 0f, width.toFloat(), height.toFloat())
        val transform = Matrix()
        if (continuousDocument) {
            transform.setScale(visible.width() / width, visible.height() / height)
            transform.postTranslate(visible.left, visible.top)
        }
        setTransform(transform)
        val targetWidth = maxOf(1, kotlin.math.ceil(visible.width() * effectiveRenderScale).toInt())
        val targetHeight = maxOf(1, kotlin.math.ceil(visible.height() * effectiveRenderScale).toInt())
        surfaceTexture.setDefaultBufferSize(targetWidth, targetHeight)
        queueEvent {
            if (
                !surfaceReady ||
                eglDisplay == EGL14.EGL_NO_DISPLAY ||
                eglContext == EGL14.EGL_NO_CONTEXT ||
                eglSurface == EGL14.EGL_NO_SURFACE
            ) {
                createRenderSurface(surfaceTexture, width, height, targetWidth, targetHeight)
            } else if (targetWidth != renderWidth || targetHeight != renderHeight) {
                createRenderSurface(surfaceTexture, width, height, targetWidth, targetHeight)
            } else if (makeRenderContextCurrent()) {
                configureSurfaceSize(width, height, targetWidth, targetHeight)
                renderFrame()
            }
        }
    }

    private fun configureSurfaceSize(
        width: Int,
        height: Int,
        targetWidth: Int = maxOf(1, kotlin.math.ceil(width * renderScale).toInt()),
        targetHeight: Int = maxOf(1, kotlin.math.ceil(height * renderScale).toInt()),
    ) {
        logicalWidth = width
        logicalHeight = height
        renderWidth = targetWidth
        renderHeight = targetHeight

        if (width <= 0 || height <= 0) {
            return
        }
        if (!nativeLibraryAvailable) {
            android.util.Log.e("MobileInkCanvasView", "Cannot configure drawing engine because native library is unavailable")
            return
        }

        val shouldPreserveDrawing = drawingEngine != 0L
        if (drawingEngine == 0L || engineWidth != width || engineHeight != height) {
            if (continuousDocument && drawingEngine != 0L && resizeContinuousDrawingEngine(drawingEngine, width, height)) {
                engineWidth = width
                engineHeight = height
                applyRenderViewport()
            } else {
                configureDrawingEngine(width, height, shouldPreserveDrawing)
            }
        } else {
            applyRenderViewport()
        }

        // Re-apply PDF background if we have one (needs to be re-rendered at new size)
        if (!currentPdfBackgroundUri.isNullOrEmpty()) {
            setPdfBackgroundUri(currentPdfBackgroundUri)
        }
    }

    private fun createRenderSurface(
        surfaceTexture: SurfaceTexture,
        width: Int,
        height: Int,
        targetWidth: Int,
        targetHeight: Int,
    ) {
        if (width <= 0 || height <= 0 || targetWidth <= 0 || targetHeight <= 0) {
            return
        }

        destroyRenderSurface()

        renderSurface = Surface(surfaceTexture)
        eglDisplay = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY)
        if (eglDisplay == EGL14.EGL_NO_DISPLAY) {
            android.util.Log.e("MobileInkCanvasView", "Unable to get EGL display")
            return
        }

        val version = IntArray(2)
        if (!EGL14.eglInitialize(eglDisplay, version, 0, version, 1)) {
            android.util.Log.e("MobileInkCanvasView", "Unable to initialize EGL")
            destroyRenderSurface()
            return
        }

        val configAttributes = intArrayOf(
            EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT,
            EGL14.EGL_SURFACE_TYPE, EGL14.EGL_WINDOW_BIT,
            EGL14.EGL_RED_SIZE, 8,
            EGL14.EGL_GREEN_SIZE, 8,
            EGL14.EGL_BLUE_SIZE, 8,
            EGL14.EGL_ALPHA_SIZE, 8,
            EGL14.EGL_DEPTH_SIZE, 0,
            EGL14.EGL_STENCIL_SIZE, 0,
            EGL14.EGL_NONE,
        )
        val configs = arrayOfNulls<EGLConfig>(1)
        val configCount = IntArray(1)
        if (!EGL14.eglChooseConfig(
                eglDisplay,
                configAttributes,
                0,
                configs,
                0,
                configs.size,
                configCount,
                0,
            ) || configCount[0] == 0 || configs[0] == null
        ) {
            android.util.Log.e("MobileInkCanvasView", "Unable to choose EGL config")
            destroyRenderSurface()
            return
        }

        val resolvedConfig = configs[0]
        if (resolvedConfig == null) {
            android.util.Log.e("MobileInkCanvasView", "EGL config was unexpectedly null")
            destroyRenderSurface()
            return
        }

        eglContext = EGL14.eglCreateContext(
            eglDisplay,
            resolvedConfig,
            EGL14.EGL_NO_CONTEXT,
            intArrayOf(EGL14.EGL_CONTEXT_CLIENT_VERSION, 2, EGL14.EGL_NONE),
            0,
        )
        if (eglContext == EGL14.EGL_NO_CONTEXT) {
            android.util.Log.e("MobileInkCanvasView", "Unable to create EGL context")
            destroyRenderSurface()
            return
        }

        eglSurface = EGL14.eglCreateWindowSurface(
            eglDisplay,
            resolvedConfig,
            renderSurface,
            intArrayOf(EGL14.EGL_NONE),
            0,
        )
        if (eglSurface == EGL14.EGL_NO_SURFACE) {
            android.util.Log.e("MobileInkCanvasView", "Unable to create EGL window surface")
            destroyRenderSurface()
            return
        }

        if (!makeRenderContextCurrent()) {
            destroyRenderSurface()
            return
        }

        surfaceReady = true
        configureSurfaceSize(width, height, targetWidth, targetHeight)
        renderFrame()
    }

    private fun makeRenderContextCurrent(): Boolean {
        if (
            eglDisplay == EGL14.EGL_NO_DISPLAY ||
            eglContext == EGL14.EGL_NO_CONTEXT ||
            eglSurface == EGL14.EGL_NO_SURFACE
        ) {
            return false
        }

        val success = EGL14.eglMakeCurrent(eglDisplay, eglSurface, eglSurface, eglContext)
        if (!success) {
            android.util.Log.e("MobileInkCanvasView", "Unable to make EGL context current")
        }
        return success
    }

    private fun destroyRenderSurface() {
        surfaceReady = false

        if (drawingEngine != 0L && eglDisplay != EGL14.EGL_NO_DISPLAY) {
            makeRenderContextCurrent()
            releaseGaneshContext(drawingEngine)
        }

        if (eglDisplay != EGL14.EGL_NO_DISPLAY) {
            EGL14.eglMakeCurrent(
                eglDisplay,
                EGL14.EGL_NO_SURFACE,
                EGL14.EGL_NO_SURFACE,
                EGL14.EGL_NO_CONTEXT,
            )
            if (eglSurface != EGL14.EGL_NO_SURFACE) {
                EGL14.eglDestroySurface(eglDisplay, eglSurface)
            }
            if (eglContext != EGL14.EGL_NO_CONTEXT) {
                EGL14.eglDestroyContext(eglDisplay, eglContext)
            }
            EGL14.eglTerminate(eglDisplay)
        }

        eglSurface = EGL14.EGL_NO_SURFACE
        eglContext = EGL14.EGL_NO_CONTEXT
        eglDisplay = EGL14.EGL_NO_DISPLAY
        renderSurface?.release()
        renderSurface = null
    }

    private fun configureDrawingEngine(width: Int, height: Int, preserveExistingDrawing: Boolean) {
        val preservedDrawing = if (preserveExistingDrawing && drawingEngine != 0L) {
            try {
                serializeDrawing(drawingEngine)
            } catch (e: Exception) {
                android.util.Log.e("MobileInkCanvasView", "Failed to preserve drawing while resizing", e)
                null
            }
        } else {
            null
        }

        if (drawingEngine != 0L) {
            releaseGaneshContext(drawingEngine)
            destroyDrawingEngine(drawingEngine)
            drawingEngine = 0
        }

        drawingEngine = createDrawingEngine(width, height, continuousDocument)
        if (drawingEngine != 0L) {
            setHoldToShapeEnabledNative(drawingEngine, holdToShapeEnabled)
            applySmoothingLevel(smoothingLevel)
            applySelectionConfinement()
        }
        engineWidth = width
        engineHeight = height

        if (drawingEngine == 0L) {
            return
        }

        setBackgroundType(drawingEngine, currentBackgroundType)
        applyCurrentToolToEngine(drawingEngine)
        applyRenderViewport()

        val restoredDrawing = preservedDrawing ?: detachedDrawing
        detachedDrawing = null
        if (restoredDrawing != null && restoredDrawing.isNotEmpty()) {
            if (!deserializeDrawing(drawingEngine, restoredDrawing)) {
                android.util.Log.e("MobileInkCanvasView", "Failed to restore drawing into the new engine")
            }
            applyRenderViewport()
        }

        resetTransientInteractionState()
        post { emitSelectionChange() }
        applyPendingDrawingLoad()
    }

    private fun renderFrame() {
        val engine = drawingEngine
        if (!surfaceReady || engine == 0L || renderWidth <= 0 || renderHeight <= 0) {
            return
        }
        if (!makeRenderContextCurrent()) {
            return
        }
        if (renderGaneshToCurrentSurface(engine, renderWidth, renderHeight, displayAppearance == "dark")) {
            EGL14.eglSwapBuffers(eglDisplay, eglSurface)
        }
    }

    private fun applyRenderViewport() = queueEvent {
        val engine = drawingEngine
        if (engine == 0L || engineWidth <= 0 || engineHeight <= 0) {
            return@queueEvent
        }

        val left = renderViewportLeftRatio.coerceIn(0f, 1f) * engineWidth
        val top = renderViewportTopRatio.coerceIn(0f, 1f) * engineHeight
        val viewportWidth = minOf(
            engineWidth.toFloat() - left,
            renderViewportWidthRatio.coerceIn(0.001f, 1f) * engineWidth
        )
        val viewportHeight = minOf(
            engineHeight.toFloat() - top,
            renderViewportHeightRatio.coerceIn(0.001f, 1f) * engineHeight
        )

        val actualRenderScale = if (continuousDocument) effectiveRenderScale else if (renderWidth > 0 && engineWidth > 0) {
            (renderWidth.toFloat() / engineWidth.toFloat()).coerceIn(0.25f, 5f)
        } else {
            renderScale.coerceIn(0.25f, 5f)
        }

        val continuous = if (continuousDocument) continuousViewport(engineWidth, engineHeight) else null
        setRenderViewport(
            engine, actualRenderScale,
            continuous?.left ?: left, continuous?.top ?: top,
            continuous?.width() ?: maxOf(1f, viewportWidth),
            continuous?.height() ?: maxOf(1f, viewportHeight)
        )
    }

    private fun ensureRenderHandler(): Handler {
        synchronized(renderThreadLock) {
            val existingThread = renderThread
            val existingHandler = renderHandler
            if (existingThread != null && existingThread.isAlive && existingHandler != null) {
                return existingHandler
            }

            val thread = HandlerThread("MobileInkCanvasViewRender").also { it.start() }
            val handler = Handler(thread.looper)
            renderThread = thread
            renderHandler = handler
            return handler
        }
    }

    private fun stopRenderThread() {
        val threadToStop = synchronized(renderThreadLock) {
            val thread = renderThread
            renderThread = null
            renderHandler = null
            thread
        }
        threadToStop?.quitSafely()
    }

    private fun queueEvent(block: () -> Unit) {
        val handler = ensureRenderHandler()
        if (Looper.myLooper() == handler.looper) {
            block()
            return
        }

        if (!handler.post(block)) {
            android.util.Log.e("MobileInkCanvasView", "Failed to post GL operation to render thread")
        }
    }

    /**
     * Set background type for pattern rendering.
     * Patterns are rendered in the C++ Skia layer.
     */
    fun setBackgroundType(type: String) {
        currentBackgroundType = type
        queueEvent {
            if (drawingEngine != 0L) {
                setBackgroundType(drawingEngine, type)
            }
        }
        requestInkRender()
    }

    /**
     * Set PDF background URI for PDF page rendering.
     * Loads the PDF, renders it to a bitmap, and passes to C++ for display.
     */
    fun setPdfBackgroundUri(uri: String?) {
        currentPdfBackgroundUri = uri

        if (uri.isNullOrEmpty()) {
            // Clear PDF background
            queueEvent {
                if (drawingEngine != 0L) {
                    setPdfBackgroundBitmap(drawingEngine, null)
                }
            }
            requestInkRender()
            return
        }

        // Load PDF and render to bitmap on background thread
        Thread {
            val pdfBitmap = PdfLoader.loadAndRenderPdf(context, uri, logicalWidth, logicalHeight)
            if (pdfBitmap != null) {
                queueEvent {
                    if (drawingEngine != 0L) {
                        setPdfBackgroundBitmap(drawingEngine, pdfBitmap)
                        setBackgroundType(drawingEngine, "pdf")
                    }
                    // Recycle bitmap after passing to C++ (it copies the pixels)
                    pdfBitmap.recycle()
                }
                requestInkRender()
            } else {
                android.util.Log.e("MobileInkCanvasView", "Failed to load PDF background")
            }
        }.start()
    }

    // Track the registered React tag to properly unregister on detach
    private var registeredTag: Int = -1

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        ensureRenderHandler()
        // Register this view with MobileInkModule for bridgeless architecture support
        // The 'id' is set by React Native to the view's React tag
        if (id != -1 && id != 0) {
            registeredTag = id
            MobileInkModule.registerView(id, this)
        }
        val texture = surfaceTexture
        val currentWidth = width
        val currentHeight = height
        if (!surfaceReady && isAvailable && texture != null && currentWidth > 0 && currentHeight > 0) {
            configureAvailableTexture(texture, currentWidth, currentHeight)
        }
    }

    // Called by React Native when the view's id (React tag) is set
    override fun setId(id: Int) {
        super.setId(id)
        // Register with the new id if we haven't already and we're attached
        if (id != -1 && id != 0 && isAttachedToWindow && registeredTag != id) {
            // Unregister old tag if any
            if (registeredTag != -1) {
                MobileInkModule.unregisterView(registeredTag)
            }
            registeredTag = id
            MobileInkModule.registerView(id, this)
        }
    }

    override fun onDetachedFromWindow() {
        cancelHoldToShapePreview()

        // Unregister this view from MobileInkModule
        if (registeredTag != -1) {
            MobileInkModule.unregisterView(registeredTag)
            registeredTag = -1
        }

        runOnGlThreadSync(2000) {
            if (drawingEngine != 0L) {
                detachedDrawing = try {
                    serializeDrawing(drawingEngine)
                } catch (e: Exception) {
                    android.util.Log.e("MobileInkCanvasView", "Failed to preserve drawing on detach", e)
                    null
                }
                if (eglDisplay != EGL14.EGL_NO_DISPLAY) {
                    makeRenderContextCurrent()
                    releaseGaneshContext(drawingEngine)
                }
                destroyDrawingEngine(drawingEngine)
                drawingEngine = 0
            }
            destroyRenderSurface()
            true
        }
        stopRenderThread()
        super.onDetachedFromWindow()
    }

    private fun requestInkRender(force: Boolean = false) {
        if (!renderSuspended || force) {
            queueEvent {
                renderFrame()
            }
        }
    }

    private fun isPen(tool: String): Boolean = tool == "pen" || tool == "pen-even"

    private fun canPreviewHoldToShape(): Boolean {
        return holdToShapeEnabled && (isPen(currentToolType) ||
            currentToolType == "pencil" ||
            currentToolType == "marker" ||
            currentToolType == "calligraphy")
    }

    private fun scheduleHoldToShapePreview() {
        cancelHoldToShapePreview()
        if (!canPreviewHoldToShape()) return
        holdToShapeHandler.postDelayed(holdToShapeRunnable, holdToShapeDelayMs)
    }

    private fun cancelHoldToShapePreview() {
        holdToShapeHandler.removeCallbacks(holdToShapeRunnable)
    }

    private fun showHoldToShapePreview() {
        if (!canPreviewHoldToShape() || drawingEngine == 0L) return

        val timestamp = SystemClock.uptimeMillis()
        queueEvent {
            if (drawingEngine != 0L) {
                updateHoldShapePreview(drawingEngine, timestamp)
            }
        }
        requestInkRender()
    }

    private fun normalizedPressure(rawPressure: Float, isStylusInput: Boolean): Float {
        val clamped = if (rawPressure.isFinite()) rawPressure.coerceIn(0f, 1f) else 1f
        return if (isStylusInput) {
            maxOf(minimumStylusPressure, Math.pow(clamped.toDouble(), stylusPressureExponent.toDouble()).toFloat())
        } else {
            maxOf(0.1f, clamped)
        }
    }

    private fun normalizedAltitudeFromTilt(rawTilt: Float, isStylusInput: Boolean): Float {
        if (!isStylusInput) {
            return perpendicularAltitude
        }
        val altitude = perpendicularAltitude - rawTilt
        return if (altitude.isFinite()) altitude.coerceIn(0f, perpendicularAltitude) else perpendicularAltitude
    }

    private fun selectionBoundsContain(x: Float, y: Float, bounds: FloatArray, padding: Float): Boolean {
        return x >= bounds[0] - padding &&
            x <= bounds[2] + padding &&
            y >= bounds[1] - padding &&
            y <= bounds[3] + padding
    }

    private fun selectionHandleHitTest(x: Float, y: Float, bounds: FloatArray): Int? {
        if (bounds.size != 4 || bounds[2] <= bounds[0] || bounds[3] <= bounds[1]) {
            return null
        }

        val centerX = (bounds[0] + bounds[2]) * 0.5f
        val centerY = (bounds[1] + bounds[3]) * 0.5f
        val handles = arrayOf(
            0 to floatArrayOf(bounds[0], bounds[1]),
            1 to floatArrayOf(centerX, bounds[1]),
            2 to floatArrayOf(bounds[2], bounds[1]),
            3 to floatArrayOf(bounds[0], centerY),
            4 to floatArrayOf(bounds[2], centerY),
            5 to floatArrayOf(bounds[0], bounds[3]),
            6 to floatArrayOf(centerX, bounds[3]),
            7 to floatArrayOf(bounds[2], bounds[3])
        )
        val hitRadius = 28f * resources.displayMetrics.density
        val hitRadiusSquared = hitRadius * hitRadius

        for ((handleIndex, point) in handles) {
            val dx = x - point[0]
            val dy = y - point[1]
            if (dx * dx + dy * dy <= hitRadiusSquared) {
                return handleIndex
            }
        }
        return null
    }

    private fun handleFingerSelectionTouch(x: Float, y: Float): Boolean {
        if (currentToolType == "text" || drawingEngine == 0L) {
            return false
        }

        cancelHoldToShapePreview()
        showEraserCursor = false

        val selectionCount = getSelectionCount()
        val bounds = if (selectionCount > 0) getSelectionBounds() else null
        if (bounds != null) {
            val handleIndex = selectionHandleHitTest(x, y, bounds)
            if (handleIndex != null) {
                queueEvent {
                    if (drawingEngine != 0L) {
                        beginSelectionTransform(drawingEngine, handleIndex)
                    }
                }
                isTransformingSelection = true
                selectionTransformHandleIndex = handleIndex
                hasSelectionMoveDelta = false
                lastDragX = x
                lastDragY = y
                requestInkRender()
                return true
            }

            if (selectionBoundsContain(x, y, bounds, 24f * resources.displayMetrics.density)) {
                isMovingSelection = true
                hasSelectionMoveDelta = false
                lastDragX = x
                lastDragY = y
                requestInkRender()
                return true
            }
        }

        val hadSelection = selectionCount > 0
        val selectedShape = runOnGlThreadSync {
            if (drawingEngine != 0L) {
                if (hadSelection) {
                    clearSelection(drawingEngine)
                }
                selectShapeStrokeAt(drawingEngine, x, y)
            } else {
                false
            }
        } ?: false

        if (selectedShape) {
            isMovingSelection = true
            hasSelectionMoveDelta = false
            lastDragX = x
            lastDragY = y
            requestInkRender()
            emitSelectionChange()
            return true
        }

        if (hadSelection) {
            requestInkRender()
            emitSelectionChange()
            return true
        }

        return false
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        if (!nativeLibraryAvailable) {
            android.util.Log.e("MobileInkCanvasView", "onTouchEvent: native library not available")
            return false
        }
        if (drawingEngine == 0L) {
            android.util.Log.e("MobileInkCanvasView", "onTouchEvent: drawingEngine is 0")
            return false
        }

        // One pointer owns a stroke. Other fingers or a resting palm never
        // feed it, and a stylus that lands while a finger owns a stroke takes
        // over (that finger was the palm), so S Pen / USI input wins.
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                activePointerId = event.getPointerId(0)
                val handled = handleStrokePointer(event, 0, MotionEvent.ACTION_DOWN)
                if (!handled) activePointerId = MotionEvent.INVALID_POINTER_ID
                return handled
            }
            MotionEvent.ACTION_POINTER_DOWN -> {
                val index = event.actionIndex
                if (!isStylusPointer(event, index)) {
                    discardFreshFingerStroke(event)
                    return true
                }
                val ownerIndex = event.findPointerIndex(activePointerId)
                if (ownerIndex >= 0) {
                    // Only a finger stroke is replaced, never a stylus stroke or a selection move.
                    if (isStylusPointer(event, ownerIndex) || activeStrokeTool == null) return true
                    handleStrokePointer(event, ownerIndex, MotionEvent.ACTION_CANCEL, discard = true)
                }
                activePointerId = event.getPointerId(index)
                if (!handleStrokePointer(event, index, MotionEvent.ACTION_DOWN)) activePointerId = MotionEvent.INVALID_POINTER_ID
                return true
            }
            MotionEvent.ACTION_MOVE -> {
                val index = event.findPointerIndex(activePointerId)
                if (index < 0) return true
                return handleStrokePointer(event, index, MotionEvent.ACTION_MOVE)
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_POINTER_UP, MotionEvent.ACTION_CANCEL -> {
                val cancelled = event.actionMasked == MotionEvent.ACTION_CANCEL
                val index = if (cancelled) event.findPointerIndex(activePointerId) else event.actionIndex
                if (index < 0 || event.getPointerId(index) != activePointerId) {
                    if (cancelled) activePointerId = MotionEvent.INVALID_POINTER_ID
                    return true
                }
                val discard = isPlatformCancelled(event)
                val phase = if (cancelled || discard) MotionEvent.ACTION_CANCEL else MotionEvent.ACTION_UP
                val handled = handleStrokePointer(event, index, phase, discard)
                activePointerId = MotionEvent.INVALID_POINTER_ID
                return handled
            }
        }
        return true
    }

    private fun discardFreshFingerStroke(event: MotionEvent) {
        val ownerIndex = event.findPointerIndex(activePointerId)
        if (!multiFingerTapsEnabled || activeStrokeTool == null || ownerIndex < 0 ||
            isStylusPointer(event, ownerIndex) || isMovingSelection || isTransformingSelection ||
            event.eventTime - event.downTime >= FRESH_STROKE_MS ||
            kotlin.math.hypot(event.getX(ownerIndex) - strokeDownX, event.getY(ownerIndex) - strokeDownY) >=
            FRESH_STROKE_DISTANCE_DP * resources.displayMetrics.density) return
        handleStrokePointer(event, ownerIndex, MotionEvent.ACTION_CANCEL, discard = true)
        activePointerId = MotionEvent.INVALID_POINTER_ID
        sendEvent("onDrawingChange", Arguments.createMap().apply { putBoolean("strokeDiscarded", true) })
    }

    private fun isStylusPointer(event: MotionEvent, index: Int): Boolean {
        val toolType = event.getToolType(index)
        return toolType == MotionEvent.TOOL_TYPE_STYLUS || toolType == MotionEvent.TOOL_TYPE_ERASER
    }

    /** Android 13+ marks a pointer it decided was accidental (e.g. a palm) with FLAG_CANCELED. */
    private fun isPlatformCancelled(event: MotionEvent): Boolean =
        android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.TIRAMISU &&
            (event.flags and MotionEvent.FLAG_CANCELED) != 0

    /**
     * Applies one pointer of [event] to the stroke. [action] is the stroke
     * phase (DOWN, MOVE, UP or CANCEL); [discard] drops the stroke instead
     * of committing it when the platform cancelled the touch.
     */
    private fun handleStrokePointer(event: MotionEvent, pointerIndex: Int, action: Int, discard: Boolean = false): Boolean {
        val x = event.getX(pointerIndex)
        val y = event.getY(pointerIndex)
        val isStylusInput = isStylusPointer(event, pointerIndex)

        if (action == MotionEvent.ACTION_DOWN &&
            !isStylusInput &&
            handleFingerSelectionTouch(x, y)
        ) {
            parent?.requestDisallowInterceptTouchEvent(true)
            return true
        }

        val isSelectionInteraction = currentToolType == "select" || isMovingSelection || isTransformingSelection
        if (drawingPolicy == "pencilonly" && !isStylusInput && !isSelectionInteraction) {
            return false
        }

        // CRITICAL: Request parent to not intercept touch events
        // This is essential for drawing - without it, ScrollView or other parents
        // will intercept ACTION_MOVE events, causing only dots to appear
        parent?.requestDisallowInterceptTouchEvent(true)

        val pressure = normalizedPressure(event.getPressure(pointerIndex), isStylusInput)

        // Get stylus tilt (altitude) - AXIS_TILT is tilt angle from perpendicular
        // 0 = perpendicular to screen, pi/2 = parallel to screen
        val tilt = event.getAxisValue(MotionEvent.AXIS_TILT, pointerIndex)
        val altitude = normalizedAltitudeFromTilt(tilt, isStylusInput)

        // Get stylus orientation (azimuth) - angle around the perpendicular axis
        val azimuth = if (isStylusInput) event.getAxisValue(MotionEvent.AXIS_ORIENTATION, pointerIndex) else 0f
        val eventTimestamp = event.eventTime

        when (action) {
            MotionEvent.ACTION_DOWN -> {
                // An even-width pen is still the pen to everything outside the engine.
                activeStrokeTool = if (isPen(currentToolType)) "pen" else currentToolType
                strokeDownX = x
                strokeDownY = y
                // For select tool, check if tapping inside existing selection to move it
                if (currentToolType == "select" && drawingEngine != 0L) {
                    val selectionCount = getSelectionCount()
                    if (selectionCount > 0) {
                        val bounds = getSelectionBounds()
                        if (bounds != null && isPointInBounds(x, y, bounds)) {
                            // Start moving the selection
                            isMovingSelection = true
                            hasSelectionMoveDelta = false
                            lastDragX = x
                            lastDragY = y
                            cancelHoldToShapePreview()
                            return true
                        }
                    }
                }

                // Update eraser cursor position for pixel eraser
                if (currentToolType == "eraser" && currentEraserMode == "pixel") {
                    eraserCursorX = x
                    eraserCursorY = y
                    showEraserCursor = true
                }

                // Queue touch event to GL thread to avoid race conditions with render thread
                queueEvent {
                    if (drawingEngine != 0L) {
                        // Set eraser cursor in C++ engine (radius is half the stroke width)
                        if (currentToolType == "eraser" && currentEraserMode == "pixel") {
                            setEraserCursor(drawingEngine, x, y, currentStrokeWidth / 2f, true)
                        }
                        touchBegan(drawingEngine, x, y, pressure, azimuth, altitude, eventTimestamp, isStylusInput)
                    }
                }
                requestInkRender()
                scheduleHoldToShapePreview()
                sendDrawingBeginEvent(x, y)
            }
            MotionEvent.ACTION_MOVE -> {
                if (isTransformingSelection && drawingEngine != 0L) {
                    cancelHoldToShapePreview()
                    val moved = x != lastDragX || y != lastDragY
                    if (moved) {
                        hasSelectionMoveDelta = true
                    }
                    queueEvent {
                        if (drawingEngine != 0L) {
                            updateSelectionTransform(drawingEngine, x, y)
                            post { emitSelectionChange() }
                        }
                    }
                    lastDragX = x
                    lastDragY = y
                    requestInkRender()
                    return true
                }

                // Handle selection move
                if (isMovingSelection && drawingEngine != 0L) {
                    cancelHoldToShapePreview()
                    val dx = x - lastDragX
                    val dy = y - lastDragY
                    if (dx != 0f || dy != 0f) {
                        hasSelectionMoveDelta = true
                        queueEvent {
                            if (drawingEngine != 0L) {
                                moveSelection(drawingEngine, dx, dy)
                                post { emitSelectionChange() }
                            }
                        }
                    }
                    lastDragX = x
                    lastDragY = y
                    requestInkRender()
                    return true
                }

                // Update eraser cursor position (local state)
                if (currentToolType == "eraser" && currentEraserMode == "pixel") {
                    eraserCursorX = x
                    eraserCursorY = y
                }

                // Pixel eraser interpolates between samples in C++ and scans
                // existing strokes per sample, so replaying Android history here
                // multiplies the expensive work without improving coverage.
                val shouldProcessHistoricalPoints =
                    currentToolType != "eraser" || currentEraserMode != "pixel"

                // Collect historical points for batch processing
                val historySize = event.historySize
                val historicalPoints = mutableListOf<FloatArray>()
                val historicalTimestamps = mutableListOf<Long>()
                if (shouldProcessHistoricalPoints) {
                    for (i in 0 until historySize) {
                        val hx = event.getHistoricalX(pointerIndex, i)
                        val hy = event.getHistoricalY(pointerIndex, i)
                        val hp = normalizedPressure(event.getHistoricalPressure(pointerIndex, i), isStylusInput)
                        val hTilt = event.getHistoricalAxisValue(MotionEvent.AXIS_TILT, pointerIndex, i)
                        val hAltitude = normalizedAltitudeFromTilt(hTilt, isStylusInput)
                        val hAzimuth = if (isStylusInput) {
                            event.getHistoricalAxisValue(MotionEvent.AXIS_ORIENTATION, pointerIndex, i)
                        } else {
                            0f
                        }
                        historicalPoints.add(floatArrayOf(hx, hy, hp, hAzimuth, hAltitude))
                        historicalTimestamps.add(event.getHistoricalEventTime(i))
                    }
                }

                // Queue all touch moves to GL thread
                queueEvent {
                    if (drawingEngine != 0L) {
                        // Update eraser cursor in C++ engine
                        if (currentToolType == "eraser" && currentEraserMode == "pixel") {
                            setEraserCursor(drawingEngine, x, y, currentStrokeWidth / 2f, true)
                        }
                        // Process historical points
                        for ((index, point) in historicalPoints.withIndex()) {
                            touchMoved(
                                drawingEngine,
                                point[0],
                                point[1],
                                point[2],
                                point[3],
                                point[4],
                                historicalTimestamps[index],
                                isStylusInput
                            )
                        }
                        // Process current point
                        touchMoved(drawingEngine, x, y, pressure, azimuth, altitude, eventTimestamp, isStylusInput)
                    }
                }
                requestInkRender()
                scheduleHoldToShapePreview()
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                cancelHoldToShapePreview()
                val isCancel = action == MotionEvent.ACTION_CANCEL

                if (isTransformingSelection && drawingEngine != 0L) {
                    val didTransformSelection = hasSelectionMoveDelta && !isCancel
                    queueEvent {
                        if (drawingEngine != 0L) {
                            if (didTransformSelection) {
                                finalizeSelectionTransform(drawingEngine)
                            } else {
                                cancelSelectionTransform(drawingEngine)
                            }
                            post { emitSelectionChange() }
                        }
                    }
                    isTransformingSelection = false
                    selectionTransformHandleIndex = -1
                    hasSelectionMoveDelta = false
                    requestInkRender()
                    if (didTransformSelection) {
                        sendEvent("onDrawingChange", Arguments.createMap())
                    }
                    return true
                }

                // Finalize selection move
                if (isMovingSelection && drawingEngine != 0L) {
                    val didMoveSelection = hasSelectionMoveDelta && !isCancel
                    if (didMoveSelection) {
                        queueEvent {
                            if (drawingEngine != 0L) {
                                finalizeMove(drawingEngine)
                                post { emitSelectionChange() }
                            }
                        }
                    } else {
                        post { emitSelectionChange() }
                    }
                    isMovingSelection = false
                    hasSelectionMoveDelta = false
                    requestInkRender()
                    if (didMoveSelection) {
                        sendEvent("onDrawingChange", Arguments.createMap())
                    }
                    return true
                }

                // Hide eraser cursor (local state)
                showEraserCursor = false

                // Queue touch end to GL thread to avoid race conditions
                queueEvent {
                    if (drawingEngine != 0L) {
                        setEraserCursor(drawingEngine, 0f, 0f, 0f, false)
                        if (discard) cancelStroke(drawingEngine)
                        else touchEnded(drawingEngine, if (isCancel) 0L else eventTimestamp)
                    }
                    if (currentToolType == "select") {
                        post { emitSelectionChange() }
                    }
                }
                requestInkRender()
                if (currentToolType != "select" && !discard) {
                    val payload = Arguments.createMap()
                    if (!isCancel && activeStrokeTool != null) payload.putString("completedStrokeTool", activeStrokeTool)
                    sendEvent("onDrawingChange", payload)
                }
                activeStrokeTool = null
            }
        }

        return true
    }

    fun clearDocumentPage(pageIndex: Int, pageHeight: Float) {
        val success = runOnGlThreadSync {
            drawingEngine != 0L && clearDocumentPageNative(drawingEngine, pageIndex, pageHeight)
        } ?: false
        if (success) {
            resetTransientInteractionState()
            requestInkRender()
            emitSelectionChange()
            sendEvent("onDrawingChange", Arguments.createMap())
        }
    }

    fun clear() {
        loadDrawingWhenReady(null) { sendEvent("onDrawingChange", Arguments.createMap()) }
    }

    fun clearCanvasAsyncForLoad() {
        queueEvent {
            if (drawingEngine != 0L) {
                clearCanvas(drawingEngine)
                post { emitSelectionChange() }
            }
        }
        requestInkRender()
    }

    fun recordExternalEdit(before: String, after: String): Boolean = runOnGlThreadSync {
        drawingEngine != 0L && recordExternalEditNative(drawingEngine, before, after)
    } ?: false

    private fun applyHistory(redo: Boolean) {
        queueEvent {
            if (drawingEngine != 0L) {
                val payload = if (redo) redoStroke(drawingEngine) else undoStroke(drawingEngine)
                post {
                    emitSelectionChange()
                    val event = Arguments.createMap()
                    event.putString("historyAction", if (redo) "redo" else "undo")
                    if (payload != null) {
                        val external = Arguments.createMap()
                        external.putString("payload", payload)
                        event.putMap("externalEdit", external)
                    }
                    requestInkRender()
                    sendEvent("onDrawingChange", event)
                }
            }
        }
    }

    fun undo() = applyHistory(false)
    fun redo() = applyHistory(true)

    fun setTool(toolType: String, width: Float, color: Int) {
        cancelHoldToShapePreview()
        currentToolType = toolType
        currentEraserMode = "pixel"
        currentStrokeWidth = width
        currentStrokeColor = color
        resetTransientInteractionState()

        queueEvent {
            if (drawingEngine != 0L) {
                if (toolType != "select") {
                    clearSelection(drawingEngine)
                    post { emitSelectionChange() }
                }
                applyCurrentToolToEngine(drawingEngine)
            }
        }
        requestInkRender()
    }

    fun setToolWithParams(toolType: String, width: Float, color: Int, eraserMode: String?) {
        cancelHoldToShapePreview()

        // Update tool state (local - doesn't need queuing)
        currentToolType = toolType
        currentEraserMode = eraserMode ?: "pixel"
        currentStrokeWidth = width
        currentStrokeColor = color
        resetTransientInteractionState()

        // Queue engine operations to GL thread. The eraser cursor is hidden
        // centrally in SkiaDrawingEngine::setToolWithParams (reached via
        // applyCurrentToolToEngine) from the supplied tool/mode, so no
        // race-prone cursor check is needed here.
        queueEvent {
            if (drawingEngine != 0L) {
                // Clear selection when switching away from select tool
                if (toolType != "select") {
                    clearSelection(drawingEngine)
                    post { emitSelectionChange() }
                }
                applyCurrentToolToEngine(drawingEngine)
            }
        }
        requestInkRender()
    }

    private fun applyCurrentToolToEngine(engine: Long) {
        setToolWithParams(
            engine,
            currentToolType,
            currentStrokeWidth,
            currentStrokeColor,
            currentEraserMode
        )
    }

    private fun resetTransientInteractionState() {
        isMovingSelection = false
        isTransformingSelection = false
        hasSelectionMoveDelta = false
        selectionTransformHandleIndex = -1
        lastDragX = 0f
        lastDragY = 0f
    }

    // Helper to check if a point is inside selection bounds
    private fun isPointInBounds(x: Float, y: Float, bounds: FloatArray): Boolean {
        // bounds is [minX, minY, maxX, maxY]
        return x >= bounds[0] && x <= bounds[2] && y >= bounds[1] && y <= bounds[3]
    }

    fun setDrawingBackgroundColor(color: Int) {
        setBackgroundColor(color)
        requestInkRender()
    }

    // Selection operations
    fun selectAt(x: Float, y: Float): Boolean {
        val result = runOnGlThreadSync {
            if (drawingEngine != 0L) selectStrokeAt(drawingEngine, x, y) else false
        } ?: false
        if (result) {
            requestInkRender()
            emitSelectionChange()
        }
        return result
    }

    fun clearSelection() {
        queueEvent {
            if (drawingEngine != 0L) {
                clearSelection(drawingEngine)
                post { emitSelectionChange() }
            }
        }
        requestInkRender()
    }

    fun deleteSelection() {
        queueEvent {
            if (drawingEngine != 0L) {
                deleteSelection(drawingEngine)
                post { emitSelectionChange() }
            }
        }
        requestInkRender()
        sendEvent("onDrawingChange", Arguments.createMap())
    }

    fun copySelection() {
        queueEvent {
            if (drawingEngine != 0L) {
                copySelection(drawingEngine)
            }
        }
    }

    fun pasteSelection(offsetX: Float, offsetY: Float) {
        queueEvent {
            if (drawingEngine != 0L) {
                pasteSelection(drawingEngine, offsetX, offsetY)
                post { emitSelectionChange() }
            }
        }
        requestInkRender()
        sendEvent("onDrawingChange", Arguments.createMap())
    }

    fun moveSelection(dx: Float, dy: Float) {
        queueEvent {
            if (drawingEngine != 0L) {
                moveSelection(drawingEngine, dx, dy)
                post { emitSelectionChange() }
            }
        }
        requestInkRender()
    }

    fun finalizeMoveSelection() {
        queueEvent {
            if (drawingEngine != 0L) {
                finalizeMove(drawingEngine)
                post { emitSelectionChange() }
            }
        }
    }

    fun getSelectionCount(): Int {
        return runOnGlThreadSync {
            if (drawingEngine != 0L) getSelectionCount(drawingEngine) else 0
        } ?: 0
    }

    fun getSelectionBounds(): FloatArray? {
        return runOnGlThreadSync {
            if (drawingEngine != 0L) getSelectionBounds(drawingEngine) else null
        }
    }

    // State queries
    fun canUndo(): Boolean = runOnGlThreadSync {
        drawingEngine != 0L && canUndo(drawingEngine)
    } ?: false
    fun canRedo(): Boolean = runOnGlThreadSync {
        drawingEngine != 0L && canRedo(drawingEngine)
    } ?: false
    fun isEmpty(): Boolean = runOnGlThreadSync {
        drawingEngine == 0L || isEmpty(drawingEngine)
    } ?: true

    // Helper for synchronous GL thread operations with timeout
    private fun <T> runOnGlThreadSync(timeoutMs: Long = 2000, block: () -> T?): T? {
        val handler = ensureRenderHandler()
        if (Looper.myLooper() == handler.looper) {
            return block()
        }

        val latch = java.util.concurrent.CountDownLatch(1)
        var result: T? = null
        var failure: Throwable? = null
        if (!handler.post {
            try {
                result = block()
            } catch (throwable: Throwable) {
                failure = throwable
            } finally {
                latch.countDown()
            }
        }) {
            android.util.Log.e("MobileInkCanvasView", "Failed to post synchronous GL operation")
            return null
        }
        try {
            val completed = latch.await(timeoutMs, java.util.concurrent.TimeUnit.MILLISECONDS)
            if (!completed) {
                android.util.Log.e("MobileInkCanvasView", "GL thread operation timed out after ${timeoutMs}ms")
            }
        } catch (e: InterruptedException) {
            android.util.Log.e("MobileInkCanvasView", "GL thread operation interrupted", e)
            Thread.currentThread().interrupt()
        }
        failure?.let { throw it }
        return result
    }

    /**
     * Copies the committed strokes on the GL thread and returns an owned
     * native snapshot (0 if unavailable). The caller must pass a nonzero
     * handle to [releaseDrawingSnapshot]. Encoding the copy off the UI and GL
     * threads keeps autosave from blocking touch input and rendering.
     */
    fun takeDrawingSnapshot(): Long {
        if (drawingEngine == 0L) return 0L
        // 0 = pending, CLAIMED = the caller stopped waiting. Whichever side
        // loses the race frees the snapshot, so a timeout cannot leak it.
        val slot = java.util.concurrent.atomic.AtomicLong(0L)
        runOnGlThreadSync<Unit>(3000) {
            if (drawingEngine != 0L) {
                val handle = snapshotDrawing(drawingEngine)
                if (handle != 0L && !slot.compareAndSet(0L, handle)) freeDrawingSnapshot(handle)
            }
            Unit
        }
        return slot.getAndSet(SNAPSHOT_CLAIMED)
    }

    fun releaseDrawingSnapshot(snapshot: Long) {
        if (snapshot != 0L) freeDrawingSnapshot(snapshot)
    }

    /** Serializes a snapshot on the calling thread; call off the UI thread. */
    fun serializeDrawing(): ByteArray? {
        val handle = takeDrawingSnapshot()
        if (handle == 0L) return null
        return try {
            serializeDrawingSnapshot(handle)
        } finally {
            releaseDrawingSnapshot(handle)
        }
    }

    /**
     * Loads a serialized drawing ([data], or a cleared canvas when null) as
     * soon as the drawing engine exists. The engine is created only after the
     * TextureView's surface becomes available, which on a slow device can be
     * well after React asks for the document; loading then used to fail and
     * left the canvas blank and read-only. A newer load replaces an older
     * pending one, which completes with false. Completes on the main thread
     * without blocking it.
     */
    fun loadDrawingWhenReady(data: ByteArray?, onComplete: (Boolean) -> Unit) {
        val load = PendingDrawingLoad(data, onComplete)
        queueEvent {
            pendingDrawingLoad?.let { replaced -> mainHandler.post { replaced.onComplete(false) } }
            pendingDrawingLoad = load
            applyPendingDrawingLoad()
        }
        mainHandler.postDelayed({
            queueEvent {
                if (pendingDrawingLoad === load) {
                    pendingDrawingLoad = null
                    android.util.Log.w("MobileInkCanvasView", "Drawing load timed out waiting for the drawing engine")
                    mainHandler.post { load.onComplete(false) }
                }
            }
        }, PENDING_LOAD_TIMEOUT_MS)
    }

    /** Runs on the GL thread once a load is pending and the engine exists. */
    private fun applyPendingDrawingLoad() {
        val load = pendingDrawingLoad ?: return
        val engine = drawingEngine
        if (engine == 0L) return
        pendingDrawingLoad = null
        val data = load.data
        val success = if (data == null) {
            clearCanvas(engine)
            true
        } else {
            deserializeDrawing(engine, data)
        }
        if (!success) android.util.Log.w("MobileInkCanvasView", "Drawing load could not deserialize the document")
        mainHandler.post {
            if (success) {
                resetTransientInteractionState()
                requestInkRender()
                emitSelectionChange()
            }
            load.onComplete(success)
        }
    }

    /**
     * The selected strokes as a PNG data URI and their rendered rect in view
     * points (padding included); "empty" without a selection.
     */
    fun getSelectionImage(outputScale: Float, padding: Float, backgroundArgb: Int): SelectionImageResult {
        if (drawingEngine == 0L) return SelectionImageResult.Failed("Ink canvas is unavailable")
        val density = resources.displayMetrics.density
        if (!outputScale.isFinite() || outputScale <= 0f || !padding.isFinite() || padding < 0f || density <= 0f) {
            return SelectionImageResult.Failed("Invalid selection image options")
        }
        val bounds = FloatArray(4)
        // Engine units are pixels: convert the requested points to engine units.
        val png = runOnGlThreadSync {
            if (drawingEngine != 0L) renderSelectionPng(drawingEngine, outputScale / density, padding * density, backgroundArgb, bounds)
            else null
        } ?: return SelectionImageResult.Failed("Selection image could not be rendered")
        if (png.isEmpty()) return SelectionImageResult.Empty
        return SelectionImageResult.Image(
            "data:image/png;base64," + android.util.Base64.encodeToString(png, android.util.Base64.NO_WRAP),
            bounds[0] / density, bounds[1] / density, (bounds[2] - bounds[0]) / density, (bounds[3] - bounds[1]) / density,
        )
    }

    fun getBase64PngData(scale: Float): String? {
        if (drawingEngine == 0L || logicalWidth == 0 || logicalHeight == 0) return null
        return runOnGlThreadSync { exportToBase64(scale, Bitmap.CompressFormat.PNG, 100) }
    }

    fun getBase64JpegData(scale: Float, compression: Float): String? {
        if (drawingEngine == 0L || logicalWidth == 0 || logicalHeight == 0) return null
        val quality = (compression * 100).toInt().coerceIn(0, 100)
        return runOnGlThreadSync { exportToBase64(scale, Bitmap.CompressFormat.JPEG, quality) }
    }

    private fun exportToBase64(scale: Float, format: Bitmap.CompressFormat, quality: Int): String? {
        return try {
            val actualScale = if (scale > 0f) scale else resources.displayMetrics.density
            val width = (logicalWidth * actualScale).toInt().coerceAtLeast(1)
            val height = (logicalHeight * actualScale).toInt().coerceAtLeast(1)
            val finalBitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
            if (drawingEngine != 0L) renderToPixelsScaled(drawingEngine, finalBitmap, actualScale)

            val stream = java.io.ByteArrayOutputStream()
            finalBitmap.compress(format, quality, stream)
            finalBitmap.recycle()

            val mimeType = if (format == Bitmap.CompressFormat.PNG) "png" else "jpeg"
            "data:image/$mimeType;base64," + android.util.Base64.encodeToString(stream.toByteArray(), android.util.Base64.NO_WRAP)
        } catch (e: Exception) {
            android.util.Log.e("MobileInkCanvasView", "Export error", e)
            null
        }
    }

    private fun sendEvent(eventName: String, params: com.facebook.react.bridge.WritableMap) {
        val reactContext = context as ReactContext
        reactContext
            .getJSModule(RCTEventEmitter::class.java)
            .receiveEvent(id, eventName, params)
    }

    private fun sendDrawingBeginEvent(x: Float, y: Float) {
        // JS lays out in dp (iOS reports points); touches arrive in view pixels.
        val density = resources.displayMetrics.density
        val payload = Arguments.createMap()
        payload.putDouble("x", (x / density).toDouble())
        payload.putDouble("y", (y / density).toDouble())
        sendEvent("onDrawingBegin", payload)
    }

    private fun emitSelectionChange() {
        val payload = Arguments.createMap()
        val bounds = getSelectionBounds()
        val count = getSelectionCount()
        payload.putInt("count", count)
        if (count > 0 && bounds != null && bounds.size == 4) {
            // Engine bounds are view pixels; JS (like iOS points) works in dp.
            val density = resources.displayMetrics.density
            val boundsMap = Arguments.createMap()
            boundsMap.putDouble("x", (bounds[0] / density).toDouble())
            boundsMap.putDouble("y", (bounds[1] / density).toDouble())
            boundsMap.putDouble("width", ((bounds[2] - bounds[0]) / density).toDouble())
            boundsMap.putDouble("height", ((bounds[3] - bounds[1]) / density).toDouble())
            payload.putMap("bounds", boundsMap)
        } else {
            payload.putNull("bounds")
        }
        sendEvent("onInkSelectionChange", payload)
    }

    // Native method declarations
    private external fun createDrawingEngine(width: Int, height: Int, continuous: Boolean): Long
    private external fun resizeContinuousDrawingEngine(engine: Long, width: Int, height: Int): Boolean
    private external fun destroyDrawingEngine(engine: Long)
    private external fun setRenderViewport(engine: Long, renderScale: Float, visibleLeft: Float, visibleTop: Float, visibleWidth: Float, visibleHeight: Float)

    // Touch handling with full stylus support
    private external fun cancelStroke(engine: Long)
    private external fun touchBegan(engine: Long, x: Float, y: Float, pressure: Float, azimuth: Float, altitude: Float, timestamp: Long, isStylusInput: Boolean)
    private external fun touchMoved(engine: Long, x: Float, y: Float, pressure: Float, azimuth: Float, altitude: Float, timestamp: Long, isStylusInput: Boolean)
    private external fun touchEnded(engine: Long, timestamp: Long)
    private external fun updateHoldShapePreview(engine: Long, timestamp: Long): Boolean
    private external fun setHoldToShapeEnabledNative(engine: Long, enabled: Boolean)
    private external fun setSelectionConfinementNative(engine: Long, mode: Int, pageCount: Int, pastePage: Int)
    private external fun setSmoothingLevelNative(engine: Long, level: String): Boolean

    // Canvas operations
    private external fun clearDocumentPageNative(engine: Long, pageIndex: Int, pageHeight: Float): Boolean
    private external fun clearCanvas(engine: Long)
    private external fun recordExternalEditNative(engine: Long, before: String, after: String): Boolean
    private external fun undoStroke(engine: Long): String?
    private external fun redoStroke(engine: Long): String?

    // Tool settings
    private external fun setStrokeColor(engine: Long, color: Int)
    private external fun setStrokeWidth(engine: Long, width: Float)
    private external fun setTool(engine: Long, toolType: String)
    private external fun setToolWithParams(engine: Long, toolType: String, width: Float, color: Int, eraserMode: String)
    private external fun setEraserCursor(engine: Long, x: Float, y: Float, radius: Float, visible: Boolean)
    private external fun setBackgroundType(engine: Long, backgroundType: String)
    private external fun setPdfBackgroundBitmap(engine: Long, bitmap: Bitmap?)

    // Selection operations
    private external fun selectStrokeAt(engine: Long, x: Float, y: Float): Boolean
    private external fun selectShapeStrokeAt(engine: Long, x: Float, y: Float): Boolean
    private external fun clearSelection(engine: Long)
    private external fun deleteSelection(engine: Long)
    private external fun copySelection(engine: Long)
    private external fun pasteSelection(engine: Long, offsetX: Float, offsetY: Float)
    private external fun moveSelection(engine: Long, dx: Float, dy: Float)
    private external fun finalizeMove(engine: Long)
    private external fun beginSelectionTransform(engine: Long, handleIndex: Int)
    private external fun updateSelectionTransform(engine: Long, x: Float, y: Float)
    private external fun finalizeSelectionTransform(engine: Long)
    private external fun cancelSelectionTransform(engine: Long)
    private external fun getSelectionCount(engine: Long): Int
    private external fun getSelectionBounds(engine: Long): FloatArray?
    private external fun renderSelectionPng(engine: Long, outputScale: Float, padding: Float, backgroundArgb: Int, outBounds: FloatArray): ByteArray?

    // State queries
    private external fun canUndo(engine: Long): Boolean
    private external fun canRedo(engine: Long): Boolean
    private external fun isEmpty(engine: Long): Boolean

    // Serialization
    private external fun serializeDrawing(engine: Long): ByteArray?
    private external fun snapshotDrawing(engine: Long): Long
    private external fun serializeDrawingSnapshot(snapshot: Long): ByteArray?
    private external fun freeDrawingSnapshot(snapshot: Long)
    private external fun deserializeDrawing(engine: Long, data: ByteArray): Boolean

    // Rendering
    private external fun renderGaneshToCurrentSurface(engine: Long, width: Int, height: Int, dark: Boolean): Boolean
    private external fun releaseGaneshContext(engine: Long)
    private external fun renderToPixelsScaled(engine: Long, bitmap: Bitmap, scale: Float)

    companion object {
        private const val PENDING_LOAD_TIMEOUT_MS = 15_000L
        private const val SNAPSHOT_CLAIMED = -1L
        private const val FRESH_STROKE_MS = 200L
        private const val FRESH_STROKE_DISTANCE_DP = 12f
        private var libraryLoaded = false

        @Synchronized
        fun ensureLibraryLoaded(): Boolean {
            if (!libraryLoaded) {
                try {
                    System.loadLibrary("mobileink")
                    libraryLoaded = true
                } catch (e: UnsatisfiedLinkError) {
                    android.util.Log.e("MobileInkCanvasView", "Failed to load mobileink library: ${e.message}")
                    return false
                }
            }
            return libraryLoaded
        }
    }
}
