import { One } from "one"

/** Hands a file or link to the app that opens it (a geo: link to maps, a file to its viewer). */
export const openUrl = (url: string, _name?: string) => One.Linking.open(url)
