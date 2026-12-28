import type { EditText } from "one/android/android.widget"
import { activity } from "one/android-runtime"

/** Once One has set the field's text, and once more for a slow phone. */
const LOOKS = [80, 400]

/**
 * With TalkBack on, the phone's field kept what was sent (One 3.11.1): the app had emptied its own, the microphone stood in
 * Send's place, and the next message began with the last one. So the field that has the caret is looked at, and emptied when
 * it still says just that. Returns how to call it off.
 */
export const emptied = (sent: string) => {
  const timers = LOOKS.map((ms) =>
    setTimeout(() => {
      const field = activity().getCurrentFocus() as unknown as EditText | null
      if (field?.onCheckIsTextEditor() && String(field.getText()) === sent) field.setText("")
    }, ms),
  )
  return () => timers.forEach(clearTimeout)
}
