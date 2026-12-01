// Width of the desktop floating chat panel, resizable by dragging and remembered per device.

// Telegram Web's chat column is about 360 px; narrower crowded the settings headers and rows.
export const SIDEBAR_MIN = 300;
export const SIDEBAR_MAX = 480;
export const SIDEBAR_DEFAULT = 360;
// v2: widths saved under the first key came from the 300 px era (often just a click on the
// handle); a new key gives everyone the 360 px default once.
export const SIDEBAR_KEY = 'vesper-sidebar-width-v2';

export function clampSidebarWidth(px: unknown): number {
    if (typeof px !== 'number' || !Number.isFinite(px)) return SIDEBAR_DEFAULT;
    return Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, px)));
}

export function loadSidebarWidth(): number {
    try {
        const raw = window.localStorage.getItem(SIDEBAR_KEY);
        return raw === null ? SIDEBAR_DEFAULT : clampSidebarWidth(Number(raw));
    } catch {
        return SIDEBAR_DEFAULT;
    }
}

export function saveSidebarWidth(px: number): void {
    try { window.localStorage.setItem(SIDEBAR_KEY, String(clampSidebarWidth(px))); } catch { /* blocked storage */ }
}
