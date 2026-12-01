'use client';

import { useEffect, useCallback, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useIsClient } from '@/src/hooks/useIsClient';
import { useBackToClose } from '@/src/hooks/useBackToClose';
import { X, Download, ZoomIn, ZoomOut } from 'lucide-react';
import { lockAxis } from '@/src/lib/ui/gestures';

/** A vertical drag this far (px) down closes the viewer. */
const CLOSE_SWIPE_PX = 120;

interface ImageModalProps {
    src:       string;
    alt?:      string;
    onClose:   () => void;
    /** If provided, shows a download button that triggers save with this filename */
    fileName?: string;
}

let openModalCount = 0;

export function ImageModal({ src, alt, onClose, fileName }: ImageModalProps) {
    const [scale, setScale] = useState(1);
    const [offset, setOffset] = useState({ x: 0, y: 0 });
    const [isDragging, setDragging] = useState(false);
    const dragStart = useRef({ x: 0, y: 0, ox: 0, oy: 0 });
    const mounted = useIsClient();
    useBackToClose(onClose);
    // Swipe down to close (touch, only while not zoomed): the photo follows the finger.
    const [pull, setPull] = useState(0);
    const touchStart = useRef<{ x: number; y: number } | null>(null);
    const touchAxis = useRef<'x' | 'y' | null>(null);

    // Mount, Escape Listener & Scroll Lock
    useEffect(() => {

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        document.addEventListener('keydown', handleKeyDown);


        openModalCount += 1;
        if (openModalCount === 1) {
            document.body.style.overflow = 'hidden';
        }

        return () => {
            document.removeEventListener('keydown', handleKeyDown);
            openModalCount -= 1;
            if (openModalCount === 0) {
                document.body.style.overflow = '';
            }
        };
    }, [onClose]);

    // Scroll to zoom
    const onWheel = useCallback((e: React.WheelEvent) => {
        e.preventDefault();
        setScale(s => Math.min(5, Math.max(0.5, s - e.deltaY * 0.001)));
    }, []);

    // Drag to pan
    const onMouseDown = (e: React.MouseEvent) => {
        if (scale <= 1) return;
        e.preventDefault();
        setDragging(true);
        dragStart.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
    };

    const onMouseMove = useCallback((e: React.MouseEvent) => {
        if (!isDragging) return;
        setOffset({
            x: dragStart.current.ox + e.clientX - dragStart.current.x,
            y: dragStart.current.oy + e.clientY - dragStart.current.y,
        });
    }, [isDragging]);

    const onMouseUp = () => setDragging(false);

    const resetZoom = () => { setScale(1); setOffset({ x: 0, y: 0 }); };

    const onTouchStart = (e: React.TouchEvent) => {
        if (scale !== 1 || e.touches.length !== 1) { touchStart.current = null; return; }
        touchStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        touchAxis.current = null;
    };
    const onTouchMove = (e: React.TouchEvent) => {
        const s = touchStart.current;
        if (!s) return;
        const dy = e.touches[0].clientY - s.y;
        if (touchAxis.current === null) touchAxis.current = lockAxis(e.touches[0].clientX - s.x, dy);
        if (touchAxis.current === 'y') setPull(Math.max(0, dy));
    };
    const onTouchEnd = () => {
        const closing = touchAxis.current === 'y' && pull >= CLOSE_SWIPE_PX;
        touchStart.current = null;
        touchAxis.current = null;
        setPull(0);
        if (closing) onClose();
    };

    // Download
    const handleDownload = async () => {
        // A decrypted attachment is already a local object URL: save it directly. fetch() of a
        // blob: URL would be refused by the CSP (connect-src has no blob:).
        if (src.startsWith('blob:')) {
            const a    = document.createElement('a');
            a.href     = src;
            a.download = fileName ?? 'image';
            a.click();
            return;
        }
        try {
            const res  = await fetch(src);
            const blob = await res.blob();
            const url  = URL.createObjectURL(blob);
            const a    = document.createElement('a');
            a.href     = url;
            a.download = fileName ?? 'image';
            a.click();
            URL.revokeObjectURL(url);
        } catch {
            window.open(src, '_blank');
        }
    };

    if (!mounted) return null;

    // Вміст модалки винесено в окрему змінну для передачі в Portal
    const modalContent = (
        <div
            data-image-viewer
            className="fixed inset-0 z-[9999] flex items-center justify-center"
            style={{ background: `rgba(0,0,0,${0.88 * (1 - Math.min(pull / 400, 0.6))})`, backdropFilter: 'blur(6px)', touchAction: 'none' }}
            onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
            onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={onTouchEnd}
        >
            {/* ── Top bar ── */}
            <div data-image-viewer-bar
                 className="absolute top-0 left-0 right-0 flex items-center justify-between px-4 pb-3 z-10 pointer-events-none"
                 style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}>
                <div className="flex items-center gap-2 pointer-events-auto">
                    <button
                        onClick={() => setScale(s => Math.min(5, s + 0.25))}
                        className="p-2 rounded-full text-white/70 hover:text-white hover:bg-white/10 cursor-pointer transition-all"
                        title="Збільшити"
                    >
                        <ZoomIn size={18} />
                    </button>
                    <button
                        onClick={() => setScale(s => Math.max(0.5, s - 0.25))}
                        className="p-2 rounded-full text-white/70 hover:text-white hover:bg-white/10 cursor-pointer transition-all"
                        title="Зменшити"
                    >
                        <ZoomOut size={18} />
                    </button>
                    {scale !== 1 && (
                        <button
                            onClick={resetZoom}
                            className="px-2.5 py-1 rounded-lg text-white/60 hover:text-white hover:bg-white/10 cursor-pointer transition-all text-xs font-mono"
                        >
                            {Math.round(scale * 100)}%
                        </button>
                    )}
                </div>

                <div className="flex items-center gap-1 pointer-events-auto">
                    <button
                        onClick={handleDownload}
                        className="p-2 rounded-full text-white/70 hover:text-white hover:bg-white/10 cursor-pointer transition-all"
                        title="Завантажити"
                    >
                        <Download size={18} />
                    </button>
                    <button
                        onClick={onClose}
                        className="p-2 rounded-full text-white/70 hover:text-white hover:bg-white/10 cursor-pointer transition-all"
                        title="Закрити (Esc)"
                    >
                        <X size={20} />
                    </button>
                </div>
            </div>

            {/* ── Image Wrapper ── */}
            <div
                className="relative flex items-center justify-center w-full h-full overflow-hidden"
                onWheel={onWheel}
                onMouseDown={onMouseDown}
                onMouseMove={onMouseMove}
                onMouseUp={onMouseUp}
                onMouseLeave={onMouseUp}
                style={{ cursor: scale > 1 ? (isDragging ? 'grabbing' : 'grab') : 'default' }}
            >
                <img
                    src={src}
                    alt={alt ?? 'Фото'}
                    draggable={false}
                    onDoubleClick={() => scale === 1 ? setScale(2) : resetZoom()}
                    style={{
                        transform:       `translate(${offset.x}px, ${offset.y + pull}px) scale(${scale})`,
                        transformOrigin: 'center center',
                        transition:      isDragging || pull > 0 ? 'none' : 'transform 0.15s ease',
                        maxWidth:        '90vw',
                        maxHeight:       '88vh',
                        objectFit:       'contain',
                        borderRadius:    '4px',
                        userSelect:      'none',
                        boxShadow:       '0 25px 80px rgba(0,0,0,0.6)',
                    }}
                />
            </div>

            {/* ── Hint ── */}
            {scale === 1 && (
                <p className="absolute bottom-4 left-1/2 -translate-x-1/2 text-white/30 text-xs pointer-events-none select-none">
                    Подвійний клік або скрол для масштабування
                </p>
            )}
        </div>
    );

    // Рендеримо модалку безпосередньо в <body> для уникнення проблем з CSS трансформаціями батьків
    return createPortal(modalContent, document.body);
}