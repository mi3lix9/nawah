/**
 * The class of something that can move while it doesn't. On the web every element with a transform is a layer of its own,
 * and a layer for each message on a moving list costs more than a frame has. The binding itself stays: One mounts the
 * element again when `motion` comes or goes, which ends the drag and loses the focus.
 */
export const atRest = process.env.ONE_PLATFORM === "web" ? "at-rest" : ""
