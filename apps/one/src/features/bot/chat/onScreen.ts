// Android and iOS: the list doesn't say which rows are on screen, so a card in the open Thread counts as seen (a chat
// opens at its end, where it is), and only one in another place, or not loaded yet, is offered.
export const useOnScreen = (_id: string | null, here: boolean, known: boolean): boolean => here && known
export const focusIn = (_id: string) => {}
