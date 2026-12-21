package com.mathnotes.mobileink

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BlendMode
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.Paint
import android.graphics.Rect
import android.os.Build
import android.view.View
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Paper behind one notebook page: plain, ruled (standard, narrow, compact or
 * custom line count), grid, dotted, graph (standard or a set number of squares
 * across, see PaperPattern), or one page of a PDF. Mirrors the
 * iOS MobileInkBackgroundView so the same notebook looks the same on both.
 *
 * Patterns are drawn directly in dp, like the iOS view draws in points. A PDF
 * page renders off the main thread through PdfLoader into a bitmap capped at
 * MAX_PDF_SIDE pixels and stored as RGB_565, which bounds the memory of the
 * page window the JS side keeps mounted.
 */
class MobileInkBackgroundView(context: Context) : View(context) {

    var backgroundType: String = "plain"
        set(value) {
            if (field == value) return
            field = value
            sizedPattern = PaperPattern.parse(value)
            invalidate()
            refreshPdf()
        }

    private var sizedPattern: PaperPattern? = null

    var pdfBackgroundUri: String? = null
        set(value) {
            if (field == value) return
            field = value
            refreshPdf()
        }

    var displayAppearance: String = "light"
        set(value) {
            if (field == value) return
            field = value
            invalidate()
        }

    private val density = resources.displayMetrics.density
    private val linePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val bitmapPaint = Paint(Paint.FILTER_BITMAP_FLAG)
    private val bitmapDestination = Rect()
    private val darkPdfPaint = Paint().apply {
        color = DARK_PDF_DIFFERENCE
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) blendMode = BlendMode.DIFFERENCE
    }
    // API 24-28 lack a difference blend: map x -> 217 - 0.702x, which is the
    // difference for dark content and keeps white paper at the same dark grey.
    private val darkPdfFallbackPaint = Paint(Paint.FILTER_BITMAP_FLAG).apply {
        val k = -179f / 255f
        colorFilter = ColorMatrixColorFilter(ColorMatrix(floatArrayOf(
            k, 0f, 0f, 0f, 217f,
            0f, k, 0f, 0f, 217f,
            0f, 0f, k, 0f, 217f,
            0f, 0f, 0f, 1f, 0f,
        )))
    }

    // Main-thread state for the rendered PDF page.
    private var pdfBitmap: Bitmap? = null
    private var pdfRequestKey: String? = null
    private var pdfGeneration = 0

    private val isDark: Boolean get() = displayAppearance == "dark"

    override fun onSizeChanged(width: Int, height: Int, oldWidth: Int, oldHeight: Int) {
        super.onSizeChanged(width, height, oldWidth, oldHeight)
        refreshPdf()
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        refreshPdf()
    }

    override fun onDetachedFromWindow() {
        super.onDetachedFromWindow()
        releasePdf()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val isPdf = backgroundType == "pdf"
        canvas.drawColor(if (isDark && !isPdf) DARK_PAPER else Color.WHITE)
        if (isPdf) {
            pdfBitmap?.let { bitmap ->
                bitmapDestination.set(0, 0, width, height)
                if (isDark && Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
                    canvas.drawBitmap(bitmap, null, bitmapDestination, darkPdfFallbackPaint)
                } else {
                    canvas.drawBitmap(bitmap, null, bitmapDestination, bitmapPaint)
                }
            }
            // Same dark treatment as iOS: difference against 85% white.
            if (isDark && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                canvas.drawRect(0f, 0f, width.toFloat(), height.toFloat(), darkPdfPaint)
            }
            return
        }

        // Draw in dp so spacing and stroke widths match the iOS points layout.
        val w = width / density
        val h = height / density
        if (w <= 0f || h <= 0f) return
        canvas.save()
        canvas.scale(density, density)
        when {
            backgroundType == "lined" || backgroundType == "lined-narrow" || backgroundType == "lined-compact" ||
                customLineCount(backgroundType) != null -> drawLined(canvas, w, h)
            backgroundType == "grid" -> drawGrid(canvas, w, h)
            backgroundType == "dotted" -> drawDotted(canvas, w, h)
            backgroundType == "graph" -> drawGraph(canvas, w, h)
            else -> sizedPattern?.draw(canvas, linePaint, w, h, singlePageHeight(w, h), isDark)
        }
        canvas.restore()
    }

    private fun drawLined(canvas: Canvas, w: Float, h: Float) {
        configureLine(if (isDark) DARK_LINE else LIGHT_LINE, 1f)
        val pageHeight = singlePageHeight(w, h)
        val target = customLineCount(backgroundType)?.let { pageHeight / it } ?: when (backgroundType) {
            "lined-narrow" -> pageHeight / 24f
            "lined-compact" -> pageHeight / 36f
            else -> TARGET_SPACING
        }
        val spacing = patternSpacing(w, h, target)
        val count = ceil(h / spacing).toInt() + 1
        for (i in 0..count) {
            val y = i * spacing
            if (y <= h) canvas.drawLine(0f, y, w, y, linePaint)
        }
    }

    private fun drawGrid(canvas: Canvas, w: Float, h: Float) {
        configureLine(if (isDark) DARK_LINE else LIGHT_LINE, 1f)
        drawGridLines(canvas, w, h, patternSpacing(w, h, TARGET_SPACING))
    }

    private fun drawDotted(canvas: Canvas, w: Float, h: Float) {
        fillPaint.color = if (isDark) DARK_LINE else LIGHT_LINE
        val spacing = patternSpacing(w, h, TARGET_SPACING)
        val columns = (w / spacing).toInt() + 1
        val rows = ceil(h / spacing).toInt() + 1
        for (i in 0..columns) {
            for (j in 0..rows) {
                val y = j * spacing
                if (y <= h) canvas.drawCircle(i * spacing, y, DOT_RADIUS, fillPaint)
            }
        }
    }

    private fun drawGraph(canvas: Canvas, w: Float, h: Float) {
        val minor = patternSpacing(w, h, TARGET_SPACING, GRAPH_MAJOR_MULTIPLE)
        configureLine(if (isDark) DARK_MINOR_GRID else LIGHT_MINOR_GRID, 0.5f)
        drawGridLines(canvas, w, h, minor)
        configureLine(if (isDark) DARK_MAJOR_GRID else LIGHT_MAJOR_GRID, 1f)
        drawGridLines(canvas, w, h, minor * GRAPH_MAJOR_MULTIPLE)
    }

    private fun drawGridLines(canvas: Canvas, w: Float, h: Float, spacing: Float) {
        for (i in 0..((w / spacing).toInt() + 1)) {
            val x = i * spacing
            canvas.drawLine(x, 0f, x, h, linePaint)
        }
        for (i in 0..((h / spacing).toInt() + 1)) {
            val y = i * spacing
            canvas.drawLine(0f, y, w, y, linePaint)
        }
    }

    private fun configureLine(color: Int, strokeWidth: Float) {
        linePaint.color = color
        linePaint.strokeWidth = strokeWidth
    }

    /** Starts (or skips, when unchanged) rendering the PDF page for the current props and size. */
    private fun refreshPdf() {
        val uri = pdfBackgroundUri
        if (backgroundType != "pdf" || uri.isNullOrEmpty() || width <= 0 || height <= 0 || !isAttachedToWindow) {
            if (backgroundType != "pdf" || uri.isNullOrEmpty()) releasePdf()
            return
        }
        val scale = min(1f, MAX_PDF_SIDE.toFloat() / max(width, height))
        val targetWidth = max(1, (width * scale).roundToInt())
        val targetHeight = max(1, (height * scale).roundToInt())
        val key = "$uri|$targetWidth|$targetHeight"
        if (key == pdfRequestKey) return
        pdfRequestKey = key
        val generation = ++pdfGeneration
        val appContext = context.applicationContext
        pdfExecutor.execute {
            val rendered = try {
                PdfLoader.loadAndRenderPdf(appContext, uri, targetWidth, targetHeight)?.let { full ->
                    val compact = full.copy(Bitmap.Config.RGB_565, false)
                    full.recycle()
                    compact
                }
            } catch (error: Exception) {
                android.util.Log.e("MobileInkBackgroundView", "Failed to render PDF background", error)
                null
            } catch (error: OutOfMemoryError) {
                android.util.Log.e("MobileInkBackgroundView", "Not enough memory for PDF background", error)
                null
            }
            post {
                if (generation != pdfGeneration || !isAttachedToWindow) {
                    rendered?.recycle()
                    return@post
                }
                if (rendered == null) {
                    pdfRequestKey = null
                    return@post
                }
                pdfBitmap?.recycle()
                pdfBitmap = rendered
                invalidate()
            }
        }
    }

    private fun releasePdf() {
        pdfGeneration++
        pdfRequestKey = null
        pdfBitmap?.recycle()
        pdfBitmap = null
        invalidate()
    }

    companion object {
        private const val TARGET_SPACING = 60f
        private const val DOT_RADIUS = 4f
        private const val GRAPH_MAJOR_MULTIPLE = 5
        private const val NOTEBOOK_ASPECT_RATIO = 11f / 8.5f
        private const val MAX_PDF_SIDE = 2048

        private val DARK_PAPER = Color.rgb(38, 38, 38)
        private val DARK_PDF_DIFFERENCE = Color.rgb(217, 217, 217)
        private val LIGHT_LINE = Color.rgb(224, 224, 224)
        private val DARK_LINE = Color.rgb(77, 77, 77)
        private val LIGHT_MINOR_GRID = Color.rgb(240, 240, 240)
        private val DARK_MINOR_GRID = Color.rgb(56, 56, 56)
        private val LIGHT_MAJOR_GRID = Color.rgb(204, 204, 204)
        private val DARK_MAJOR_GRID = Color.rgb(89, 89, 89)

        // PdfRenderer is not thread safe; one worker renders every page in turn.
        private val pdfExecutor: ExecutorService = Executors.newSingleThreadExecutor { runnable ->
            Thread(runnable, "MobileInkPdfBackground").apply { isDaemon = true }
        }

        fun customLineCount(type: String): Int? {
            val prefix = "lined-custom-"
            if (!type.startsWith(prefix)) return null
            val suffix = type.substring(prefix.length)
            if (suffix.length != 2 || !suffix.all { it.isDigit() }) return null
            return suffix.toInt().takeIf { it in 12..60 }
        }

        private fun singlePageHeight(w: Float, h: Float): Float {
            if (w <= 0f || h <= 0f) return max(h, 1f)
            val pages = max(1f, (h / (w * NOTEBOOK_ASPECT_RATIO)).roundToInt().toFloat())
            return h / pages
        }

        private fun patternSpacing(w: Float, h: Float, target: Float, requiredMultiple: Int = 1): Float {
            val pageHeight = singlePageHeight(w, h)
            if (pageHeight <= 0f) return target
            val raw = max(1, (pageHeight / target).roundToInt())
            val lines = if (requiredMultiple > 1) {
                max(requiredMultiple, (raw.toFloat() / requiredMultiple).roundToInt() * requiredMultiple)
            } else raw
            return pageHeight / max(1, lines)
        }
    }
}
