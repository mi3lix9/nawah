/** Phones and Safari have a share sheet; most browsers on a computer don't. */
export const canShare = () => typeof navigator.share === "function"
export const shareLink = (url: string) => navigator.share({ url })
