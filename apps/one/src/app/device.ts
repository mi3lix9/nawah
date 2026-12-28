/** The system's text size, 1 for the default. The web's `rem` and iOS follow it by themselves. */
export const useTextScale = () => 1

/** Colors the window behind the app: what shows for a moment while it draws itself again. */
export const useWindowColor = (_color: string) => {}

/** Only Android reads by the window's side. */
export const useWindowDirection = (_dir: "ltr" | "rtl"): void => {}
