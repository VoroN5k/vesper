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
        <div role="tablist" aria-label={t('label')} className="flex gap-1.5 px-3 pb-2 overflow-x-auto no-scrollbar">
            {FOLDERS.map(f => {
                const active = f === folder;
                return (
                    <button key={f} type="button" role="tab" aria-selected={active} onClick={() => onSelect(f)}
                            className="relative shrink-0 h-7 px-3 rounded-full text-[13px] font-medium cursor-pointer"
                            style={{ color: active ? '#fff' : 'var(--text-2)', background: active ? undefined : 'rgba(255,255,255,0.06)' }}>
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
