'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { CheckSquare, Copy, Forward, Pencil, Pin, Plus, Reply, Trash2 } from 'lucide-react';
import { FloatingMenu, type MenuItem } from '@/src/components/ui/FloatingMenu';
import { EmojiPicker } from '@/src/components/chat/EmojiPicker';
import type { MessageAction } from '@/src/lib/chat/messageActions';
import type { PressPoint } from '@/src/hooks/useLongPress';

export const QUICK_REACTIONS = ['❤️', '😂', '👍', '🔥', '😮', '😢'] as const;

const ICONS: Record<MessageAction, typeof Reply> = {
    reply: Reply, edit: Pencil, copy: Copy, forward: Forward, pin: Pin, select: CheckSquare, delete: Trash2,
};

interface MessageMenuProps {
    at: PressPoint;
    /** Already filtered and ordered by messageActions(). */
    actions: MessageAction[];
    onAction: (action: MessageAction) => void;
    onReact: (emoji: string) => void;
    onClose: () => void;
}

/** Long-press / right-click menu of a message: quick reactions on top, the allowed actions below. */
export function MessageMenu({ at, actions, onAction, onReact, onClose }: MessageMenuProps) {
    const t = useTranslations('message');
    const [picker, setPicker] = useState(false);
    const react = (emoji: string) => { onReact(emoji); onClose(); };

    const items: MenuItem[] = actions.map(a => {
        const Icon = ICONS[a];
        return { id: a, label: t(`actions.${a}`), icon: <Icon size={17} />, danger: a === 'delete', onSelect: () => onAction(a) };
    });

    const header = (
        <div className="relative px-2 pt-1 pb-2 mb-1" style={{ borderBottom: '1px solid var(--border)' }}>
            <div className="flex items-center gap-0.5">
                {QUICK_REACTIONS.map(e => (
                    <button key={e} type="button" aria-label={e} onClick={() => react(e)}
                            className="w-9 h-9 rounded-full text-[22px] leading-none flex items-center justify-center cursor-pointer transition-transform hover:scale-125 active:scale-95">
                        {e}
                    </button>
                ))}
                <button type="button" aria-label={t('more_reactions')} onClick={() => setPicker(p => !p)}
                        className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer hover:bg-white/10"
                        style={{ color: 'var(--text-2)' }}>
                    <Plus size={18} />
                </button>
            </div>
            {picker && (
                <div className="absolute left-0 top-full z-10 mt-1">
                    <EmojiPicker align="left" onSelect={react} onClose={() => setPicker(false)} />
                </div>
            )}
        </div>
    );

    return <FloatingMenu at={at} items={items} header={header} onClose={onClose} />;
}
