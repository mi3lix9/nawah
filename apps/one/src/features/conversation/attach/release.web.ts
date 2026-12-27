/** Lets go of a file held under an address of this page. A moment later: what showed it is still being taken away. */
export const release = (uri: string) => {
  if (uri.startsWith("blob:")) setTimeout(() => URL.revokeObjectURL(uri), 500)
}
