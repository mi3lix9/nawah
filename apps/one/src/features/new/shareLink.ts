import { One } from "one"

/** The system's own Share. */
export const canShare = () => true
export const shareLink = (link: string): Promise<unknown> => One.Share.share([{ type: "url", value: link }])
