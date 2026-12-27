// `One.Updates.reload()` rejects in a build without an update server (One 3.11.1), so the app starts itself again.
import { Intent } from "one/android/android.content"
import { Process } from "one/android/android.os"
import { activity } from "one/android-runtime"

/** Storage is written in the background: what was just saved gets this long, or it would be lost with the process. */
const SAVING_MS = 250

export const restart = () =>
  void setTimeout(() => {
    const at = activity()
    at.startActivity(Intent.makeRestartActivityTask(at.getComponentName()))
    Process.killProcess(Process.myPid())
  }, SAVING_MS)
