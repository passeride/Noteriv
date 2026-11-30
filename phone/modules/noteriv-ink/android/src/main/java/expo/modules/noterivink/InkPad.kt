package expo.modules.noterivink

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.MotionEvent
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.view.View
import android.widget.LinearLayout
import com.google.mlkit.vision.digitalink.recognition.Ink
import com.onyx.android.sdk.api.device.epd.EpdController
import com.onyx.android.sdk.data.note.TouchPoint
import com.onyx.android.sdk.pen.RawInputCallback
import com.onyx.android.sdk.pen.TouchHelper
import com.onyx.android.sdk.pen.data.TouchPointList
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlin.math.max

class InkPad(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  override val shouldUseAndroidLayout = true

  private data class Sample(val x: Float, val y: Float, val pressure: Float, val time: Long)
  private val strokes = mutableListOf<List<Sample>>()
  private val pending = mutableListOf<Sample>()
  private val main = Handler(Looper.getMainLooper())
  private val density = resources.displayMetrics.density
  private val penWidth = 2.5f * density
  private val eraseRadius = 14f * density
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    color = Color.BLACK
    strokeCap = Paint.Cap.ROUND
  }
  private var pointer = -1
  private var erasing = false
  private val erasePath = mutableListOf<Sample>()
  private var rawPen: TouchHelper? = null
  private var rawSession = 0
  private var booxFailed = false
  private var surfaceReady = false
  private val onStrokeCount by EventDispatcher<Map<String, Int>>()

  private val paper = object : SurfaceView(context) {
    override fun onTouchEvent(event: MotionEvent) = capture(event)
  }
  val canvasWidth: Int get() = paper.width
  val lineHeight: Float get() = (80f * density).coerceAtMost(paper.height.toFloat())

  var useBooxPen = false
    set(value) {
      if (field == value) return
      field = value
      booxFailed = false
      updateRawPen()
    }

  var inputEnabled = true
    set(value) {
      if (field == value) return
      field = value
      cancelStroke()
      updateRawPen()
    }

  init {
    paper.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
    addView(paper, LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    paper.holder.addCallback(object : SurfaceHolder.Callback {
      override fun surfaceCreated(holder: SurfaceHolder) {
        surfaceReady = true
        render()
        updateRawPen()
      }

      override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {
        closeRawPen()
        render()
        updateRawPen()
      }

      override fun surfaceDestroyed(holder: SurfaceHolder) {
        surfaceReady = false
        closeRawPen()
        cancelStroke()
      }
    })
  }

  override fun onWindowFocusChanged(hasWindowFocus: Boolean) {
    super.onWindowFocusChanged(hasWindowFocus)
    if (!hasWindowFocus) cancelStroke()
    updateRawPen()
  }

  override fun onDetachedFromWindow() {
    closeRawPen()
    cancelStroke()
    super.onDetachedFromWindow()
  }

  private fun updateRawPen() {
    if (!BooxDisplay.isBoox || !useBooxPen || !inputEnabled || !surfaceReady ||
      !isAttachedToWindow || !hasWindowFocus() || booxFailed
    ) {
      closeRawPen()
      return
    }
    if (rawPen != null) return
    val limit = Rect()
    if (!paper.getLocalVisibleRect(limit) || limit.isEmpty) return
    val session = ++rawSession
    var pressureMax = 0f

    fun accept(points: TouchPointList, erase: Boolean) {
      val samples = points.points.map { point ->
        val pressure = if (pressureMax > 0f) (point.pressure / pressureMax).coerceIn(0f, 1f) else 0.5f
        Sample(point.x, point.y, pressure, point.timestamp)
      }
      main.post {
        if (session != rawSession || rawPen == null || samples.isEmpty()) return@post
        if (erase) eraseStrokes(samples) else strokes.add(samples)
        changed()
      }
    }

    val callback = object : RawInputCallback() {
      override fun onBeginRawDrawing(isScribble: Boolean, point: TouchPoint?) = Unit
      override fun onEndRawDrawing(isScribble: Boolean, point: TouchPoint?) = Unit
      override fun onRawDrawingTouchPointMoveReceived(point: TouchPoint?) = Unit
      override fun onRawDrawingTouchPointListReceived(points: TouchPointList) = accept(points, false)
      override fun onBeginRawErasing(isScribble: Boolean, point: TouchPoint?) = Unit
      override fun onEndRawErasing(isScribble: Boolean, point: TouchPoint?) = Unit
      override fun onRawErasingTouchPointMoveReceived(point: TouchPoint?) = Unit
      override fun onRawErasingTouchPointListReceived(points: TouchPointList) = accept(points, true)
    }

    val opened = BooxDisplay.callSdk {
      pressureMax = EpdController.getMaxTouchPressure()
      val helper = TouchHelper.create(paper, callback)
      rawPen = helper
      helper.setStrokeWidth(penWidth).setLimitRect(limit, emptyList()).openRawDrawing()
      check(helper.isRawDrawingCreated) { "BOOX raw ink could not start" }
      helper.setRawDrawingEnabled(true)
      helper.setRawDrawingRenderEnabled(true)
    }
    if (!opened) {
      booxFailed = true
      closeRawPen()
    }
  }

  private fun closeRawPen() {
    val helper = rawPen ?: return
    rawSession++
    rawPen = null
    BooxDisplay.callSdk { helper.setRawDrawingEnabled(false) }
    BooxDisplay.callSdk { helper.closeRawDrawing() }
  }

  private fun capture(event: MotionEvent): Boolean {
    if (!inputEnabled || event.actionMasked == MotionEvent.ACTION_CANCEL) {
      cancelStroke()
      return true
    }
    // TouchHelper owns stylus capture while its raw mode is active.
    if (rawPen != null) return true

    val index = event.actionIndex
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN, MotionEvent.ACTION_POINTER_DOWN -> {
        if (pointer != -1) return true
        val tool = event.getToolType(index)
        if (tool != MotionEvent.TOOL_TYPE_STYLUS && tool != MotionEvent.TOOL_TYPE_ERASER) return true
        pointer = event.getPointerId(index)
        erasing = tool == MotionEvent.TOOL_TYPE_ERASER ||
          (event.buttonState and MotionEvent.BUTTON_STYLUS_PRIMARY) != 0
        append(event, index)
      }
      MotionEvent.ACTION_MOVE -> {
        val pen = event.findPointerIndex(pointer)
        if (pen >= 0) append(event, pen)
      }
      MotionEvent.ACTION_UP, MotionEvent.ACTION_POINTER_UP -> {
        if (event.getPointerId(index) != pointer) return true
        if (Build.VERSION.SDK_INT >= 33 && (event.flags and MotionEvent.FLAG_CANCELED) != 0) {
          cancelStroke()
          return true
        }
        append(event, index)
        if (erasing) eraseStrokes(erasePath) else if (pending.isNotEmpty()) strokes.add(pending.toList())
        pending.clear()
        erasePath.clear()
        pointer = -1
        changed()
      }
    }
    return true
  }

  private fun append(event: MotionEvent, index: Int) {
    val points = if (erasing) erasePath else pending
    for (position in 0 until event.historySize) {
      points.add(Sample(event.getHistoricalX(index, position), event.getHistoricalY(index, position),
        event.getHistoricalPressure(index, position), event.getHistoricalEventTime(position)))
    }
    points.add(Sample(event.getX(index), event.getY(index), event.getPressure(index), event.eventTime))
    scheduleRender()
  }

  private fun cancelStroke() {
    pointer = -1
    if (pending.isNotEmpty() || erasePath.isNotEmpty()) {
      pending.clear()
      erasePath.clear()
      scheduleRender()
    }
  }

  private fun eraseStrokes(samples: List<Sample>) {
    val radiusSquared = eraseRadius * eraseRadius
    strokes.removeAll { stroke ->
      samples.any { sample ->
        stroke.indices.any { index ->
          val start = stroke[max(0, index - 1)]
          val end = stroke[index]
          val vx = end.x - start.x
          val vy = end.y - start.y
          val size = vx * vx + vy * vy
          val fraction = if (size == 0f) 0f else
            (((sample.x - start.x) * vx + (sample.y - start.y) * vy) / size).coerceIn(0f, 1f)
          val dx = sample.x - (start.x + fraction * vx)
          val dy = sample.y - (start.y + fraction * vy)
          dx * dx + dy * dy <= radiusSquared
        }
      }
    }
  }

  fun undo() {
    strokes.removeLastOrNull()
    changed()
  }

  fun clear() {
    cancelStroke()
    strokes.clear()
    changed()
  }

  fun snapshot(): Ink {
    val ink = Ink.builder()
    for (samples in strokes) {
      val stroke = Ink.Stroke.builder()
      for (point in samples) stroke.addPoint(Ink.Point.create(point.x, point.y, point.time))
      ink.addStroke(stroke.build())
    }
    return ink.build()
  }

  private fun changed() {
    onStrokeCount(mapOf("count" to strokes.size))
    scheduleRender()
  }

  private var renderPending = false
  private fun scheduleRender() {
    if (renderPending) return
    renderPending = true
    paper.postOnAnimation {
      renderPending = false
      render()
    }
  }

  private fun render() {
    if (!surfaceReady) return
    val holder = paper.holder
    val canvas = holder.lockCanvas() ?: return
    try {
      canvas.drawColor(Color.WHITE)
      for (stroke in strokes) drawStroke(canvas, stroke)
      drawStroke(canvas, pending)
    } finally {
      holder.unlockCanvasAndPost(canvas)
    }
    if (rawPen != null) BooxDisplay.refresh(paper)
  }

  private fun drawStroke(canvas: Canvas, points: List<Sample>) {
    val first = points.firstOrNull() ?: return
    canvas.drawCircle(first.x, first.y, widthFor(first.pressure) / 2f, paint)
    for (index in 1 until points.size) {
      val from = points[index - 1]
      val to = points[index]
      paint.strokeWidth = widthFor((from.pressure + to.pressure) / 2f)
      canvas.drawLine(from.x, from.y, to.x, to.y, paint)
    }
  }

  private fun widthFor(pressure: Float) = penWidth * (0.6f + 1.1f * pressure.coerceIn(0f, 1f))
}
