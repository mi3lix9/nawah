/** Scrolls the menu, and only the menu, so that `item` is in its middle. (`scrollIntoView` would also move what is around
 *  a sheet that is still on its way in.) */
export const showItem = (item: unknown) => {
  if (!(item instanceof HTMLElement)) return
  let box = item.parentElement
  while (box && box.scrollHeight <= box.clientHeight + 1) box = box.parentElement
  if (!box?.closest("[data-surface]")) return
  const middle = (e: Element) => e.getBoundingClientRect().top + e.clientHeight / 2
  box.scrollTop += middle(item) - middle(box)
}
