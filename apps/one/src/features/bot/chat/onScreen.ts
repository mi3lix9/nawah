// Android and iOS: the list doesn't say which rows are on screen, so a card in the open Thread counts as seen (a chat
// opens at its end, where it is), and only one in another place is offered.
export const useOnScreen = (_id: string | null, here: boolean): boolean => here
export const focusIn = (_id: string) => {}
