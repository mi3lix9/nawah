/** Phones' browsers hand files to other apps; most computers' don't, and then there is no button for it. */
export const canShare =
  typeof navigator !== "undefined" &&
  navigator.canShare?.({ files: [new File(["x"], "x.png", { type: "image/png" })] }) === true

export const shareMedia = async (url: string, name: string, type: string) => {
  const blob = await (await fetch(url)).blob()
  await navigator.share({ files: [new File([blob], name, { type: blob.type || type })] }).catch((e: Error) => {
    if (e.name !== "AbortError") throw e
  })
}
