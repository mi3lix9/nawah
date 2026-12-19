// Native: no IntersectionObserver; a channel is read when it is opened (./seen.web.ts marks the Feed as it scrolls).
export const useSeen = (_enabled: boolean, _onSeen: (postId: string) => void) => (_el: unknown) => {}
