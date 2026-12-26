/** Native has no `inert` and no focus of its own to move: the scrim takes the taps, `aria-modal` keeps the screen reader
 *  in, and `UI.Focus.Scope` keeps a hardware keyboard's Tab. (Web: behind.web.ts.) */
export const enter =
  (_box: unknown, _opener?: unknown): (() => void) =>
  () => {}
