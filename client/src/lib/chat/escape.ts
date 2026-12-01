// What Escape closes in the chat. Overlays (message menu, confirm dialog, forward picker) close
// themselves on Escape; while one is open the chat must not also drop a selection or an edit.

export function escapeTarget(s: {
    overlayOpen: boolean; selecting: boolean; editing: boolean; replying: boolean; searching: boolean;
}): 'none' | 'selection' | 'edit' | 'reply' | 'search' {
    if (s.overlayOpen) return 'none';
    if (s.selecting) return 'selection';
    if (s.editing) return 'edit';
    if (s.replying) return 'reply';
    if (s.searching) return 'search';
    return 'none';
}
