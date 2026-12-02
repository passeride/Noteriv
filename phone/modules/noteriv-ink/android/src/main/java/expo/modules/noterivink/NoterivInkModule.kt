package expo.modules.noterivink

import android.util.Log
import com.onyx.android.sdk.api.device.epd.UpdateMode
import com.google.mlkit.common.model.DownloadConditions
import com.google.mlkit.common.model.RemoteModelManager
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognition
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognitionModel
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognitionModelIdentifier
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognizerOptions
import com.google.mlkit.vision.digitalink.recognition.RecognitionContext
import com.google.mlkit.vision.digitalink.recognition.WritingArea
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class NoterivInkModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("NoterivInk")
    Function("isBoox") { BooxDisplay.isBoox }
    AsyncFunction("refreshDisplay") { full: Boolean, promise: Promise ->
      val view = appContext.currentActivity?.window?.decorView
      if (view == null || !view.isAttachedToWindow) {
        promise.resolve(false)
      } else {
        // Let React layout reach the framebuffer before requesting the waveform.
        view.postOnAnimation {
          promise.resolve(BooxDisplay.refresh(view, if (full) UpdateMode.GC else UpdateMode.REGAL))
        }
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("optimizeReading") { enabled: Boolean ->
      appContext.currentActivity?.window?.decorView?.let { BooxDisplay.optimizeReading(it, enabled) } ?: false
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("isModelDownloaded") { language: String, promise: Promise ->
      modelOperation(promise, "ERR_INK_MODEL") {
        RemoteModelManager.getInstance().isModelDownloaded(modelFor(language))
          .addOnSuccessListener { ready -> promise.resolve(ready == true) }
          .addOnFailureListener { modelFailure(promise, "ERR_INK_MODEL", "Could not check the handwriting model.", it) }
      }
    }

    AsyncFunction("downloadModel") { language: String, promise: Promise ->
      val message = "Could not download the handwriting model. Check the connection and available storage, then try again."
      modelOperation(promise, "ERR_INK_DOWNLOAD") {
        RemoteModelManager.getInstance().download(modelFor(language), DownloadConditions.Builder().build())
          .addOnSuccessListener { promise.resolve(null) }
          .addOnFailureListener { modelFailure(promise, "ERR_INK_DOWNLOAD", message, it) }
      }
    }

    View(InkPad::class) {
      Events("onStrokeCount", "onPenMode")
      Prop("useBooxPen") { view: InkPad, enabled: Boolean -> view.useBooxPen = enabled }
      Prop("inputEnabled") { view: InkPad, enabled: Boolean -> view.inputEnabled = enabled }
      AsyncFunction("undo") { view: InkPad -> view.undo() }
      AsyncFunction("clear") { view: InkPad -> view.clear() }
      AsyncFunction("recognize") { view: InkPad, language: String, precedingText: String, promise: Promise ->
        modelOperation(promise, "ERR_INK_RECOGNITION") {
          recognize(view, language, precedingText, promise)
        }
      }
    }
  }

  private inline fun modelOperation(promise: Promise, code: String, operation: () -> Unit) {
    try {
      operation()
    } catch (error: RuntimeException) {
      modelFailure(promise, code, "The handwriting engine could not start. Restart Noteriv and try again.", error)
    } catch (error: LinkageError) {
      modelFailure(promise, code, "The handwriting engine is unavailable in this Android build.", error)
    }
  }

  private fun modelFailure(promise: Promise, code: String, message: String, error: Throwable) {
    Log.w("NoterivInk", message, error)
    promise.reject(code, message, error)
  }

  private fun modelFor(language: String): DigitalInkRecognitionModel {
    val identifier = requireNotNull(DigitalInkRecognitionModelIdentifier.fromLanguageTag(language)) {
      "Handwriting recognition is unavailable for this language."
    }
    return DigitalInkRecognitionModel.builder(identifier).build()
  }

  private fun recognize(view: InkPad, language: String, precedingText: String, promise: Promise) {
    val ink = view.snapshot()
    if (ink.strokes.isEmpty() || view.canvasWidth == 0 || view.lineHeight == 0f) {
      promise.resolve(emptyList<String>())
      return
    }
    val context = RecognitionContext.builder()
      .setWritingArea(WritingArea(view.canvasWidth.toFloat(), view.lineHeight))
      .setPreContext(precedingText.takeLast(20))
      .build()
    val recognizer = DigitalInkRecognition.getClient(DigitalInkRecognizerOptions.builder(modelFor(language)).build())
    val task = try {
      recognizer.recognize(ink, context)
    } catch (error: Throwable) {
      recognizer.close()
      throw error
    }
    task.addOnCompleteListener { result ->
      try {
        if (result.isSuccessful) {
          promise.resolve(result.result.candidates.map { it.text }.filter { it.isNotBlank() }.distinct().take(5))
        } else {
          modelFailure(promise, "ERR_INK_RECOGNITION", "Could not recognize handwriting.",
            result.exception ?: IllegalStateException("Recognition did not complete"))
        }
      } finally {
        recognizer.close()
      }
    }
  }
}
