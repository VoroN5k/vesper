// Serialises async work per key (one Double Ratchet session, one group chain): the next
// call for a key starts only after the previous one settled (CLAUDE.md §5 "withLock").
// With a lock manager (navigator.locks) the same key is also exclusive across the tabs of
// this browser, which share the session state in IndexedDB: two tabs must never encrypt at
// the same ratchet or chain step (that would reuse an AES-GCM key and nonce).

/** The subset of the Web Locks API used here. */
export interface LockManagerLike {
    request<T>(name: string, callback: () => Promise<T>): Promise<T>;
}

/** navigator.locks when the browser has it (all current browsers), else undefined. */
export function browserLocks(): LockManagerLike | undefined {
    const locks = (globalThis as { navigator?: { locks?: LockManagerLike } }).navigator?.locks;
    return locks && typeof locks.request === 'function' ? locks : undefined;
}

export class KeyedLock<K = string> {
    private readonly tails = new Map<K, Promise<unknown>>();

    constructor(private readonly prefix = 'vesper', private readonly locks?: LockManagerLike) {}

    run<T>(key: K, fn: () => Promise<T>): Promise<T> {
        const locks = this.locks;
        const guarded = locks ? () => locks.request(`${this.prefix}:${String(key)}`, fn) : fn;
        const prev = this.tails.get(key) ?? Promise.resolve();
        const next = prev.then(guarded, guarded);
        const tail = next.catch(() => undefined);
        this.tails.set(key, tail);
        void tail.then(() => { if (this.tails.get(key) === tail) this.tails.delete(key); });
        return next;
    }
}
