package expo.modules.noterivink

import android.os.Build
import android.util.Log
import android.view.View
import com.onyx.android.sdk.api.device.epd.EpdController
import com.onyx.android.sdk.api.device.epd.UpdateMode

internal object BooxDisplay {
  val isBoox: Boolean = listOf(Build.MANUFACTURER, Build.BRAND).any {
    it.startsWith("onyx", ignoreCase = true) || it.equals("boox", ignoreCase = true)
  }

  fun refresh(view: View, full: Boolean = false) {
    if (!isBoox || !view.isAttachedToWindow) return
    callSdk { EpdController.invalidate(view, if (full) UpdateMode.GC else UpdateMode.GU) }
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
