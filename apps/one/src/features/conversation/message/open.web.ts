/** A file downloads under its own name; a link opens in a new tab. */
export const openUrl = async (url: string, name?: string) => {
  const a = document.createElement("a")
  a.href = url
  if (name) a.download = name
  else {
    a.target = "_blank"
    a.rel = "noopener"
  }
  a.click()
}
