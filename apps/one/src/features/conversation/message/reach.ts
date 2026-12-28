/** 44 to press for what is smaller to look at. The web only: Android would lay it over what is around it. There what is
 *  smaller needs a box of its own (`Beside` in MessageRow.tsx): a touch beside it goes to what is under the finger. */
const web = process.env.ONE_PLATFORM === "web"
export const reach = web ? "after:absolute after:-inset-1.5 after:content-['']" : ""
/** For a name on a line of its own over the text: most of it above, so the text below can still be selected. The line
 *  itself stands over the text (`z-1`). */
export const reachName = web ? "after:absolute after:-inset-x-1 after:-top-4 after:-bottom-1 after:content-['']" : ""
/** For a sticker among words. */
export const reachSticker = web ? "after:absolute after:-inset-2.5 after:content-['']" : ""
