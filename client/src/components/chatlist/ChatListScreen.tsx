'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { Socket } from 'socket.io-client';
import { Archive, ArchiveRestore, ChevronDown, Lock, Pin, PinOff, Search, X } from 'lucide-react';
import api from '@/src/lib/axios';
import type { Conversation, FriendItem } from '@/src/types/conversation.types';
import { filterByFolder, folderUnreadCounts, type Folder } from '@/src/lib/ui/chatFolders';
import { isSavedMessages, openDirect } from '@/src/lib/ui/openDirect';
import type { PressPoint } from '@/src/hooks/useLongPress';
import { usePeopleSearch } from '@/src/hooks/usePeopleSearch';
import { useHeaderSlot } from '@/src/components/shell/DesktopPanel';
import { PeopleResults } from '@/src/components/contacts/PeopleResults';
import { CreateGroupModal } from '@/src/components/chat/CreateGroupModal';
import { CreateChannelModal } from '@/src/components/chat/CreateChannelModal';
import { ConvRow } from './ConvRow';
import { FolderChips } from './FolderChips';
import { FloatingMenu, type MenuItem } from '@/src/components/ui/FloatingMenu';
import { NewChatFab } from './NewChatFab';
import { useToast } from '@/src/components/ui/Toast';

export interface ChatListScreenProps {
    conversations: Conversation[];
    loading: boolean;
    currentUserId: number | undefined;
    selectedConvId: number | null;
    friends: FriendItem[];
    socket: Socket | null;
    /** Mobile layout: room for the floating tab bar. */
    mobile: boolean;
    onOpen: (c: Conversation) => void;
    onAdd: (c: Conversation) => void;
    onUpdate: (p: Partial<Conversation> & { id: number }) => void;
    onSendFriendRequest: (userId: number) => Promise<void>;
    onRespondFriendRequest: (id: number, action: 'ACCEPTED' | 'DECLINED') => Promise<void>;
}

function RowSkeleton() {
    return (
        <div className="flex items-center gap-3 px-3 py-1.5">
            <div className="skeleton w-12 h-12 md:w-10 md:h-10 rounded-full shrink-0" />
            <div className="flex-1 space-y-2">
                <div className="skeleton h-3 rounded-full" style={{ width: '55%' }} />
                <div className="skeleton h-2.5 rounded-full" style={{ width: '38%' }} />
            </div>
        </div>
    );
}

export function ChatListScreen(props: ChatListScreenProps) {
    const {
        conversations, loading, currentUserId, selectedConvId, friends, socket, mobile,
        onOpen, onAdd, onUpdate, onSendFriendRequest, onRespondFriendRequest,
    } = props;
    const t = useTranslations('chatList');
    const tToast = useTranslations('toast');
    const toast = useToast();
    const slot = useHeaderSlot();
    const [folder, setFolder] = useState<Folder>('all');
    const [showArchived, setShowArchived] = useState(false);
    const [menu, setMenu] = useState<{ conv: Conversation; at: PressPoint } | null>(null);
    const [modal, setModal] = useState<'group' | 'channel' | null>(null);
    const people = usePeopleSearch();
    const searchRef = useRef<HTMLInputElement>(null);

    const q = people.query.trim().toLowerCase();
    const searching = people.active;
    const counts = useMemo(() => folderUnreadCounts(conversations), [conversations]);
    const visible = useMemo(() => {
        const list = filterByFolder(conversations, folder);
        const matched = searching ? list.filter(c => (c.name ?? '').toLowerCase().includes(q)) : list;
        return [...matched.filter(c => c.isPinned), ...matched.filter(c => !c.isPinned)];
    }, [conversations, folder, searching, q]);
    const archived = useMemo(() => conversations.filter(c => c.isArchived), [conversations]);

    const added = useCallback((conv: Conversation) => {
        onAdd(conv);
        onOpen(conv);
    }, [onAdd, onOpen]);

    const openWith = async (targetUserId: number, targetUser?: { nickname: string; avatarUrl?: string | null; isOnline?: boolean }) => {
        if (currentUserId === undefined) return;
        try {
            const { conv, created } = await openDirect({ targetUserId, targetUser, conversations, currentUserId, socket });
            people.setQuery('');
            if (created) added(conv); else onOpen(conv);
        } catch {
            toast(tToast('open_chat_failed'));
        }
    };

    const setPinned = async (conv: Conversation, isPinned: boolean) => {
        try {
            await api.patch(`/conversations/${conv.id}/pin-chat`, { isPinned });
            onUpdate({ id: conv.id, isPinned });
        } catch { /* the list stays as it was */ }
    };
    const setArchived = async (conv: Conversation, isArchived: boolean) => {
        try {
            await api.patch(`/conversations/${conv.id}/archive`, { isArchived });
            onUpdate({ id: conv.id, isArchived, ...(isArchived ? { isPinned: false } : {}) });
        } catch { /* the list stays as it was */ }
    };

    const onMenu = useCallback((conv: Conversation, at: PressPoint) => setMenu({ conv, at }), []);
    const closeMenu = useCallback(() => setMenu(null), []);
    const menuItems: MenuItem[] = menu ? [
        {
            id: 'pin', label: menu.conv.isPinned ? t('menu.unpin') : t('menu.pin'),
            icon: menu.conv.isPinned ? <PinOff size={17} /> : <Pin size={17} />,
            onSelect: () => void setPinned(menu.conv, !menu.conv.isPinned),
        },
        {
            id: 'archive', label: menu.conv.isArchived ? t('menu.unarchive') : t('menu.archive'),
            icon: menu.conv.isArchived ? <ArchiveRestore size={17} /> : <Archive size={17} />,
            onSelect: () => void setArchived(menu.conv, !menu.conv.isArchived),
        },
    ] : [];

    const row = (conv: Conversation) => (
        <ConvRow key={conv.id} conv={conv} isSelected={conv.id === selectedConvId}
                 isSaved={isSavedMessages(conv, currentUserId)} onOpen={onOpen} onMenu={onMenu} />
    );

    return (
        <div className="relative flex-1 min-h-0 flex flex-col" style={{ background: mobile ? 'var(--bg-surface)' : undefined }}>
            {/* Header */}
            <div className="shrink-0 flex items-center gap-2 px-3 pt-3 pb-2 md:pl-3 md:pr-4 md:pt-2 md:pb-3">
                {slot}
                {mobile && <h1 className="flex-1 text-center text-[18px] font-bold tracking-tight" style={{ color: 'var(--text-1)' }}>Vesper</h1>}
                {!mobile && (
                    <label className="flex-1 h-11 rounded-full flex items-center gap-3 pl-4 pr-3" style={{ background: 'rgba(255,255,255,0.06)' }}>
                        <Search size={20} style={{ color: 'var(--text-3)' }} aria-hidden="true" />
                        <input ref={searchRef} value={people.query} onChange={e => people.setQuery(e.target.value)}
                               placeholder={t('search')} aria-label={t('search')}
                               className="flex-1 min-w-0 bg-transparent outline-none text-[16px]" style={{ color: 'var(--text-1)', caretColor: 'var(--accent)' }} />
                        {people.query && (
                            <button type="button" aria-label={t('clear')} onClick={() => people.setQuery('')} className="cursor-pointer" style={{ color: 'var(--text-3)' }}>
                                <X size={14} />
                            </button>
                        )}
                    </label>
                )}
            </div>

            {mobile && (
                <label className="shrink-0 mx-3 mb-2 h-9 rounded-full flex items-center gap-2 px-3" style={{ background: 'rgba(255,255,255,0.06)' }}>
                    <Search size={15} style={{ color: 'var(--text-3)' }} aria-hidden="true" />
                    <input ref={searchRef} value={people.query} onChange={e => people.setQuery(e.target.value)}
                           placeholder={t('search')} aria-label={t('search')}
                           className="flex-1 min-w-0 bg-transparent outline-none text-[16px]" style={{ color: 'var(--text-1)', caretColor: 'var(--accent)' }} />
                    {people.query && (
                        <button type="button" aria-label={t('clear')} onClick={() => people.setQuery('')} className="cursor-pointer" style={{ color: 'var(--text-3)' }}>
                            <X size={14} />
                        </button>
                    )}
                </label>
            )}

            {!searching && <FolderChips folder={folder} counts={counts} onSelect={setFolder} />}

            <div className="flex-1 min-h-0 overflow-y-auto chat-scroll" style={{ paddingBottom: mobile ? 150 : 72 }}>
                {loading ? (
                    Array.from({ length: 7 }).map((_, i) => <RowSkeleton key={i} />)
                ) : (
                    <>
                        {visible.map(row)}
                        {visible.length === 0 && !searching && (
                            <p className="px-6 py-10 text-center text-[14px]" style={{ color: 'var(--text-3)' }}>{t('empty')}</p>
                        )}
                        {searching && visible.length === 0 && (
                            <p className="px-4 py-3 text-[13px]" style={{ color: 'var(--text-3)' }}>{t('no_chats_found')}</p>
                        )}

                        {!searching && archived.length > 0 && (
                            <>
                                <button type="button" onClick={() => setShowArchived(v => !v)} aria-expanded={showArchived}
                                        className="w-full flex items-center gap-3 px-4 py-3 text-[14px] cursor-pointer hover:bg-white/[0.03]"
                                        style={{ color: 'var(--text-2)' }}>
                                    <Archive size={17} />
                                    <span className="flex-1 text-left">{t('archive')}</span>
                                    <span className="text-[12px]" style={{ color: 'var(--text-3)' }}>{archived.length}</span>
                                    <ChevronDown size={15} className="transition-transform" style={{ transform: showArchived ? 'rotate(180deg)' : undefined }} />
                                </button>
                                {showArchived && archived.map(row)}
                            </>
                        )}

                        {searching && (
                            <PeopleResults results={people.results} loading={people.loading}
                                           onOpenChat={u => void openWith(u.id, u)}
                                           onSendRequest={onSendFriendRequest}
                                           onAccept={id => onRespondFriendRequest(id, 'ACCEPTED')}
                                           onRequestSent={id => people.patchResult(id, { friendshipStatus: 'PENDING', isRequester: true })} />
                        )}

                        {!mobile && (
                            <p className="flex items-center justify-center gap-1.5 py-4 text-[11.5px]" style={{ color: 'var(--text-3)' }}>
                                <Lock size={11} /> {t('e2e')}
                            </p>
                        )}
                    </>
                )}
            </div>

            <NewChatFab raised={mobile}
                        onNewChat={() => searchRef.current?.focus()}
                        onNewGroup={() => setModal('group')}
                        onNewChannel={() => setModal('channel')}
                        onSaved={() => { if (currentUserId !== undefined) void openWith(currentUserId); }} />

            {menu && <FloatingMenu at={menu.at} items={menuItems} onClose={closeMenu} />}

            {modal === 'group' && (
                <CreateGroupModal friends={friends} currentUserId={currentUserId}
                                  onClose={() => setModal(null)}
                                  onCreated={conv => { socket?.emit('joinConversation', { conversationId: conv.id }); added(conv); setModal(null); }} />
            )}
            {modal === 'channel' && (
                <CreateChannelModal onClose={() => setModal(null)}
                                    onCreated={conv => { socket?.emit('joinConversation', { conversationId: conv.id }); added(conv); setModal(null); }} />
            )}
        </div>
    );
}
