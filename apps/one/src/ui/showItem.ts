/** The web's is showItem.web.ts. On Android nothing around a menu scrolls with it; an iPhone: not tried yet. */
export const showItem = (item: unknown) => {
  if (process.env.ONE_PLATFORM !== "android") return
  ;(item as { scrollIntoView?: (o: { block: "center" }) => void } | null)?.scrollIntoView?.({ block: "center" })
}
