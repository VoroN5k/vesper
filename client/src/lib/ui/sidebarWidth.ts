// Width of the desktop floating chat panel, resizable by dragging and remembered per device.

export const SIDEBAR_MIN = 260;
export const SIDEBAR_MAX = 420;
export const SIDEBAR_DEFAULT = 300;
export const SIDEBAR_KEY = 'vesper-sidebar-width';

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
