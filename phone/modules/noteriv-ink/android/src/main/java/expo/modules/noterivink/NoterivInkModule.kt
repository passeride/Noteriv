package expo.modules.noterivink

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
    AsyncFunction("refreshDisplay") { full: Boolean ->
      appContext.currentActivity?.window?.decorView?.let { view ->
        // Let the new React layout reach the framebuffer before requesting the waveform.
        view.postOnAnimation { if (view.hasWindowFocus()) BooxDisplay.refresh(view, full) }
      }
      Unit
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("isModelDownloaded") { language: String, promise: Promise ->
      RemoteModelManager.getInstance().isModelDownloaded(modelFor(language))
        .addOnSuccessListener { promise.resolve(it) }
        .addOnFailureListener { promise.reject("ERR_INK_MODEL", "Could not check the handwriting model.", it) }
    }

    AsyncFunction("downloadModel") { language: String, promise: Promise ->
      RemoteModelManager.getInstance().download(modelFor(language), DownloadConditions.Builder().build())
        .addOnSuccessListener { promise.resolve(null) }
        .addOnFailureListener {
          promise.reject("ERR_INK_DOWNLOAD", "Could not download the handwriting model. Check your internet connection and try again.", it)
        }
    }

    View(InkPad::class) {
      Events("onStrokeCount")
      Prop("useBooxPen") { view: InkPad, enabled: Boolean -> view.useBooxPen = enabled }
      Prop("inputEnabled") { view: InkPad, enabled: Boolean -> view.inputEnabled = enabled }
      AsyncFunction("undo") { view: InkPad -> view.undo() }
      AsyncFunction("clear") { view: InkPad -> view.clear() }
      AsyncFunction("recognize") { view: InkPad, language: String, precedingText: String, promise: Promise ->
        recognize(view, language, precedingText, promise)
      }
    }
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
    val recognizer = DigitalInkRecognition.getClient(DigitalInkRecognizerOptions.builder(modelFor(language)).build())
    val context = RecognitionContext.builder()
      .setWritingArea(WritingArea(view.canvasWidth.toFloat(), view.lineHeight))
      .setPreContext(precedingText.takeLast(20))
      .build()
    recognizer.recognize(ink, context).addOnCompleteListener { result ->
      try {
        if (result.isSuccessful) {
          promise.resolve(result.result.candidates.map { it.text }.filter { it.isNotBlank() }.distinct().take(5))
        } else {
          promise.reject("ERR_INK_RECOGNITION", "Could not recognize the handwriting. Check that the language model is downloaded.", result.exception)
        }
      } finally {
        recognizer.close()
      }
    }
  }
}
