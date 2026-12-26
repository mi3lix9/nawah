/** 44 to press for what is smaller to look at. The web only: Android would lay it over what is around it, and stretches a
 *  touch to the nearest control by itself. */
export const reach =
  process.env.ONE_PLATFORM === "web" ? "after:absolute after:-inset-x-1 after:-inset-y-1.5 after:content-['']" : ""
