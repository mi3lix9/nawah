// One 3.11 has no share sheet of the system's: Copy stands alone.
export const canShare: boolean = false

export const share = (_text: string): Promise<void> => Promise.resolve()
