import { Stack } from "one"

/** The native header's title for the screen it is rendered in. */
export const ScreenTitle = ({ title }: { title: string }) => <Stack.Screen options={{ title }} />
