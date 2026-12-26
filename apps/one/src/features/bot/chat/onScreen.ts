// Android and iOS: the list doesn't say which rows are on screen, so what waits is always offered.
export const useOnScreen = (_id: string | null): boolean => false
export const focusIn = (_id: string) => {}
