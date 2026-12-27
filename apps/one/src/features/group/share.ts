import { One } from "one"

/** The system's own share sheet. */
export const canShare = () => true
export const shareLink = (url: string) => One.Share.share([{ type: "url", value: url }])
/** Copies what is still being asked for. */
export const copyReady = async (text: Promise<string>) => One.Clipboard.setString(await text)
