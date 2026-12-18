export const bindDismiss = (dismiss: () => boolean) => {
  const key = (e: KeyboardEvent) => e.key === "Escape" && dismiss() && e.preventDefault()
  addEventListener("keydown", key)
  return () => removeEventListener("keydown", key)
}
