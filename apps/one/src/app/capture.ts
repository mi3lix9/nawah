/** Keeps the pointer that came down on a narrow edge, however fast it leaves: for `onPointerDown`. Native does it. */
export const capture = (e: { readonly currentTarget: object; readonly pointerId: number }) =>
  (e.currentTarget as Partial<Element>).setPointerCapture?.(e.pointerId)
