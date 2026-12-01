'use client';

import { useTranslations } from 'next-intl';
import { motion } from 'framer-motion';
import { FOLDERS, type Folder } from '@/src/lib/ui/chatFolders';

interface FolderChipsProps {
    folder: Folder;
    counts: Record<Folder, number>;
    onSelect: (f: Folder) => void;
}

export function FolderChips({ folder, counts, onSelect }: FolderChipsProps) {
    const t = useTranslations('chatList.folders');
    return (
        <div role="tablist" aria-label={t('label')} data-swipe-ignore className="flex gap-1.5 px-3 pb-2 overflow-x-auto no-scrollbar md:mx-2 md:mb-2 md:p-[3px] md:gap-0 md:rounded-full md:bg-black/20">
            {FOLDERS.map(f => {
                const active = f === folder;
                return (
                    <button key={f} type="button" role="tab" aria-selected={active} onClick={() => onSelect(f)}
                            className={`relative shrink-0 h-7 px-3 rounded-full text-[13px] font-medium cursor-pointer md:flex-1 md:h-10 md:px-2 md:text-[15px] md:bg-transparent ${active ? '' : 'bg-white/[0.06]'}`}
                            style={{ color: active ? '#fff' : 'var(--text-2)' }}>
                        {active && (
                            <motion.span layoutId="folder-active" className="absolute inset-0 rounded-full"
                                         style={{ background: 'var(--bubble-mine)' }}
                                         transition={{ type: 'spring', stiffness: 500, damping: 40 }} />
                        )}
                        <span className="relative">
                            {t(f)}{counts[f] > 0 && <span className="ml-1 opacity-80">{counts[f]}</span>}
                        </span>
                    </button>
                );
            })}
        </div>
    );
}
