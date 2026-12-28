import { One } from "one"

/** Starts the app again, for what is read once at the start (the language). `One.Updates.reload()` would need an update server. */
export const restart = () => void One.AppInfo.reload()
