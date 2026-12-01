/**
 * Wraps an async action so that only one call runs at a time: a call made while the previous one is
 * still running is dropped and resolves to false. Used for "send" — on a slow phone the encryption
 * takes long enough for a second tap (or a duplicate event) to send the same text twice.
 */
export function singleFlight<A extends unknown[]>(fn: (...args: A) => Promise<unknown>) {
    let running = false;
    return async (...args: A): Promise<boolean> => {
        if (running) return false;
        running = true;
        try {
            await fn(...args);
            return true;
        } finally {
            running = false;
        }
    };
}
