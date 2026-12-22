package com.mathnotes.mobileink

import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.round
import kotlin.math.roundToInt

/**
 * Grid, dotted and graph paper with an explicit square size, written as
 * "grid-42", "dotted-34" or "graph-42.5": the number is how many squares fit
 * across the page. Mirrors cpp/PaperPattern.h, which draws the same paper in
 * thumbnails and exports; keep it and iOS's MobileInkPaperPattern in step.
 */
internal class PaperPattern private constructor(private val kind: Kind, private val across: Float) {
    private enum class Kind { GRID, DOTTED, GRAPH }

    private val minorPath = Path()
    private val majorPath = Path()
    private var pathWidth = 0f
    private var pathHeight = 0f
    private var pathPageHeight = 0f

    /** Draws in the canvas's current units, so callers scale to dp first. */
    fun draw(canvas: Canvas, paint: Paint, width: Float, height: Float, pageHeight: Float, dark: Boolean) {
        if (width <= 0f || height <= 0f || pageHeight <= 0f) return
        if (width != pathWidth || height != pathHeight || pageHeight != pathPageHeight) {
            buildPaths(width, height, pageHeight)
        }
        // Line widths are authored for the 820-unit page and follow its scale.
        val unit = width / PAGE_UNITS
        if (kind == Kind.DOTTED) {
            paint.strokeCap = Paint.Cap.ROUND
            paint.color = if (dark) DARK_DOT else LIGHT_DOT
            paint.strokeWidth = min(4f * unit, width / across * 0.055f) * 2f
            canvas.drawPath(minorPath, paint)
            paint.strokeCap = Paint.Cap.BUTT
            return
        }
        paint.color = if (dark) DARK_LINE else LIGHT_LINE
        paint.strokeWidth = if (kind == Kind.GRAPH) 0.75f * unit else unit
        canvas.drawPath(minorPath, paint)
        paint.color = if (dark) DARK_MAJOR else LIGHT_MAJOR
        paint.strokeWidth = unit
        canvas.drawPath(majorPath, paint)
    }

    private fun buildPaths(width: Float, height: Float, pageHeight: Float) {
        pathWidth = width
        pathHeight = height
        pathPageHeight = pageHeight
        minorPath.rewind()
        majorPath.rewind()
        val cell = width / across
        val columns = axis(across)
        val rows = axis(pageHeight / cell)
        for (page in 0 until max(1, (height / pageHeight).roundToInt())) {
            for (row in 0 until rows.count) {
                val y = page * pageHeight + (rows.first + row) * cell
                if (kind == Kind.DOTTED) {
                    for (column in 0 until columns.count) {
                        // A round-capped speck is a dot; see the C++ renderer.
                        val x = (columns.first + column) * cell
                        minorPath.moveTo(x, y)
                        minorPath.lineTo(x + 0.01f * width / PAGE_UNITS, y)
                    }
                } else {
                    val path = if (kind == Kind.GRAPH && rows.isMajor(row)) majorPath else minorPath
                    path.moveTo(0f, y)
                    path.lineTo(width, y)
                }
            }
        }
        if (kind == Kind.DOTTED) return
        for (column in 0 until columns.count) {
            val x = (columns.first + column) * cell
            val path = if (kind == Kind.GRAPH && columns.isMajor(column)) majorPath else minorPath
            path.moveTo(x, 0f)
            path.lineTo(x, height)
        }
    }

    private fun axis(cells: Float): Axis = when (kind) {
        Kind.GRID -> Axis.lines(cells)
        Kind.DOTTED -> Axis.dots(cells)
        Kind.GRAPH -> Axis.graph(cells)
    }

    /** Where pattern lines or dots fall along one side of a page, in squares. */
    private class Axis(val first: Float, val count: Int, val firstMajor: Int = 0) {
        fun isMajor(index: Int): Boolean = index % GRAPH_MAJOR_MULTIPLE == firstMajor % GRAPH_MAJOR_MULTIPLE

        companion object {
            private const val SLIVER = 0.3f

            private fun snapped(cells: Float): Float {
                val nearest = round(cells)
                return if (abs(cells - nearest) <= 0.05f) nearest else cells
            }

            /**
             * Squares stay square, so a side that is not a whole number of
             * them shares the remainder between both edges, one square fewer
             * when that would leave a sliver. Lines never sit on the page edge.
             */
            fun lines(cells: Float): Axis {
                val n = snapped(cells)
                var whole = floor(n)
                var margin = (n - whole) / 2f
                if (margin > 0f && margin < SLIVER && whole > 1f) {
                    whole -= 1f
                    margin = (n - whole) / 2f
                }
                return if (margin > 0f) Axis(margin, whole.toInt() + 1) else Axis(1f, max(0, whole.toInt() - 1))
            }

            /** Dots sit at square corners, or half a square in when the page fits exactly. */
            fun dots(cells: Float): Axis {
                val n = snapped(cells)
                return if (n == floor(n)) Axis(0.5f, n.toInt()) else lines(n)
            }

            /** Graph paper centers its major squares and lets minor lines follow them. */
            fun graph(cells: Float): Axis {
                val n = snapped(cells)
                val most = floor(n / GRAPH_MAJOR_MULTIPLE)
                var offset = (n - most * GRAPH_MAJOR_MULTIPLE) / 2f
                val part = offset - floor(offset)
                if (most > 1f && part > 0.001f && part < SLIVER) offset = (n - (most - 1f) * GRAPH_MAJOR_MULTIPLE) / 2f
                val before = floor(offset + 0.001f).toInt()
                var first = max(0f, offset - before)
                var firstMajor = before
                if (first < 0.001f) {
                    first = 1f
                    firstMajor = if (before == 0) GRAPH_MAJOR_MULTIPLE - 1 else before - 1
                }
                return Axis(first, max(0, ceil(n - first - 0.001f).toInt()), firstMajor)
            }
        }
    }

    companion object {
        private const val PAGE_UNITS = 820f
        private const val GRAPH_MAJOR_MULTIPLE = 5
        private const val MIN_ACROSS = 8f
        private const val MAX_ACROSS = 200f
        private val SPEC = Regex("(grid|dotted|graph)-([0-9]{1,3}(?:\\.[0-9]{1,3})?)")

        private val LIGHT_LINE = Color.rgb(224, 224, 224)
        private val DARK_LINE = Color.rgb(77, 77, 77)
        private val LIGHT_MAJOR = Color.rgb(204, 204, 204)
        private val DARK_MAJOR = Color.rgb(107, 107, 107)
        private val LIGHT_DOT = Color.rgb(184, 184, 184)
        private val DARK_DOT = Color.rgb(115, 115, 115)

        /** The sized pattern a background type names, or null for every other type. */
        fun parse(type: String): PaperPattern? {
            val match = SPEC.matchEntire(type) ?: return null
            val across = match.groupValues[2].toFloatOrNull() ?: return null
            if (across < MIN_ACROSS || across > MAX_ACROSS) return null
            val kind = when (match.groupValues[1]) {
                "grid" -> Kind.GRID
                "dotted" -> Kind.DOTTED
                else -> Kind.GRAPH
            }
            return PaperPattern(kind, across)
        }
    }
}
