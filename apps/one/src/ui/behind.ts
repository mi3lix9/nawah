/** Native has no `inert`: the scrim takes the taps, `aria-modal` keeps the screen reader in, and `UI.Focus.Scope` keeps a
 *  hardware keyboard's Tab and gives the focus back. (Web: behind.web.ts.) */
export const enter = (box: unknown, _opener?: unknown, _had?: unknown): (() => void) => {
  ;(box as { focus?: () => void } | null)?.focus?.()
  return () => {}
}

export const focused = (): unknown => null
