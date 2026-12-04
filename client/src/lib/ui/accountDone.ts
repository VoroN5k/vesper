export type GateKind = 'loading' | 'ready' | 'needs-setup' | 'needs-keys' | 'error';

/**
 * "All set" appears once, right after this page showed the setup or new-device screens and the
 * account became ready. A device that opens ready, or a reload, never sees it (nothing is stored).
 */
export function shouldShowDone(seenGate: boolean, kind: GateKind): boolean {
    return seenGate && kind === 'ready';
}
