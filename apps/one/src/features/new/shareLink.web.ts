/** Only some browsers have it. */
export const canShare = () => typeof navigator.share === "function"
export const shareLink = (link: string): Promise<unknown> => navigator.share({ url: link })
