/** Downloads a file. */
export const saveFile = async (name: string, contents: string | Uint8Array<ArrayBuffer>, type: string) => {
  const url = URL.createObjectURL(new Blob([contents], { type }))
  const a = document.createElement("a")
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
