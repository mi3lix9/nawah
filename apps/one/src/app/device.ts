/** The system's text size, 1 for the default. The web's `rem` follows it by itself. */
export const useTextScale = () => 1

/** Colors the window behind the app: what shows for a moment while it draws itself again. */
export const useWindowColor = (_color: string, _scheme: "light" | "dark", _picked: boolean) => {}

/** Only Android reads by the window's side. */
export const useWindowDirection = (_dir: "ltr" | "rtl"): void => {}

/** Only iOS starts an empty field at the side of the keyboard's language. */
export const useFieldDirection = (_dir: "ltr" | "rtl"): { onFocus?: (e: { target: unknown }) => void } => ({})
