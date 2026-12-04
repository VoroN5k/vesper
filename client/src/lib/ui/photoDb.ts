// Raw IndexedDB access for the wallpaper photo: db "vesper-ui", store "wallpaper".
// Values read back are untrusted; wallpaperPhoto.ts checks them.

const DB_NAME = 'vesper-ui';
const STORE = 'wallpaper';

function open(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => { req.result.createObjectStore(STORE); };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

async function run<T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await open();
    try {
        return await new Promise<T>((resolve, reject) => {
            const req = op(db.transaction(STORE, mode).objectStore(STORE));
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
    } finally {
        db.close();
    }
}

export const idbGet = (key: string): Promise<unknown> => run('readonly', s => s.get(key));
export const idbPut = async (key: string, value: unknown): Promise<void> => { await run('readwrite', s => s.put(value, key)); };
export const idbDelete = async (key: string): Promise<void> => { await run('readwrite', s => s.delete(key)); };
