import { Stack } from "one"

/** The native header, shown, with this title for the screen it is rendered in (a screen may have hidden it before). */
export const ScreenTitle = ({ title }: { title: string }) => <Stack.Screen options={{ title, headerShown: true }} />
