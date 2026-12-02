package expo.modules.noterivink

import android.graphics.Rect
import android.os.Build
import android.util.Log
import android.view.View
import com.onyx.android.sdk.api.device.epd.EpdController
import com.onyx.android.sdk.api.device.epd.UpdateMode

internal object BooxDisplay {
  val isBoox: Boolean = listOf(Build.MANUFACTURER, Build.BRAND).any {
    it.startsWith("onyx", ignoreCase = true) || it.equals("boox", ignoreCase = true)
  }

  fun refresh(view: View, mode: UpdateMode): Boolean {
    if (!isBoox || !view.isAttachedToWindow || !view.hasWindowFocus()) return false
    return callSdk { EpdController.invalidate(view, mode) }
  }

  fun refreshRegion(view: View, region: Rect, mode: UpdateMode) {
    if (!isBoox || !view.isAttachedToWindow || !view.hasWindowFocus()) return
    callSdk { EpdController.invalidate(view, region.left, region.top, region.right, region.bottom, mode) }
  }

  fun optimizeReading(view: View, enabled: Boolean): Boolean {
    if (!isBoox || !view.isAttachedToWindow) return false
    var applied = false
    return callSdk {
      applied = if (enabled) {
        EpdController.setViewDefaultUpdateMode(view, UpdateMode.REGAL)
        EpdController.getViewDefaultUpdateMode(view) == UpdateMode.REGAL
      } else {
        EpdController.resetViewUpdateMode(view)
      }
    } && applied
  }

  /** Some firmware versions lack parts of the vendor API. Keep Android input available. */
  fun callSdk(operation: () -> Unit): Boolean {
    return try {
      operation()
      true
    } catch (error: RuntimeException) {
      Log.w("NoterivInk", "BOOX SDK call failed", error)
      false
    } catch (error: LinkageError) {
      Log.w("NoterivInk", "BOOX SDK unavailable", error)
      false
    }
  }
}
