'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Bookmark, Hash, MessageCirclePlus, Pencil, Users } from 'lucide-react';
import { FloatingMenu, type MenuItem } from '@/src/components/ui/FloatingMenu';

interface NewChatFabProps {
    onNewChat: () => void;
    onNewGroup: () => void;
    onNewChannel: () => void;
    onSaved: () => void;
    /** Mobile sits above the tab bar; desktop in the panel corner. */
    raised: boolean;
}

export function NewChatFab({ onNewChat, onNewGroup, onNewChannel, onSaved, raised }: NewChatFabProps) {
    const t = useTranslations('chatList.new');
    const [at, setAt] = useState<{ clientX: number; clientY: number } | null>(null);

    const items: MenuItem[] = [
        { id: 'chat', label: t('chat'), icon: <MessageCirclePlus size={17} />, onSelect: onNewChat },
        { id: 'group', label: t('group'), icon: <Users size={17} />, onSelect: onNewGroup },
        { id: 'channel', label: t('channel'), icon: <Hash size={17} />, onSelect: onNewChannel },
        { id: 'saved', label: t('saved'), icon: <Bookmark size={17} />, onSelect: onSaved },
    ];

    return (
        <>
            <button type="button" aria-label={t('label')} aria-haspopup="menu" aria-expanded={at !== null}
                    onClick={e => {
                        const r = e.currentTarget.getBoundingClientRect();
                        setAt({ clientX: r.right, clientY: r.top - 6 });
                    }}
                    className={`absolute right-4 z-20 w-[52px] h-[52px] md:w-11 md:h-11 rounded-full star-fill text-white flex items-center justify-center cursor-pointer transition-transform active:scale-90 hover:scale-105 ${raised ? 'bottom-[84px]' : 'bottom-4'}`}
                    style={{ boxShadow: '0 6px 20px var(--accent-glow)' }}>
                <Pencil size={20} />
            </button>
            {at && <FloatingMenu at={at} items={items} onClose={() => setAt(null)} />}
        </>
    );
}
