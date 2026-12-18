/** Native <img> and players can't load the fake backend's `blob:` URLs: turn one into a data: URL (web: as is). */
export const loadable = async (url: string): Promise<string> => {
  if (!url.startsWith("blob:")) return url
  const blob = await (await fetch(url)).blob()
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ""
  for (const b of bytes) binary += String.fromCharCode(b)
  return `data:${blob.type || "application/octet-stream"};base64,${btoa(binary)}`
}
