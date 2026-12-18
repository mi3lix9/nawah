import { addAndroidBackHandler } from "one/android/back"

export const bindDismiss = (dismiss: () => boolean) => addAndroidBackHandler(() => void dismiss())
