import { One } from "one"

/** Starts the app again, for what is read once at the start (the language). */
export const restart = () => void One.Updates.reload().catch(() => {})
