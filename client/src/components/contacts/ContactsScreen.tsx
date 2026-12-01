'use client';

import { useTranslations } from 'next-intl';
import { Check, MessageCircle, Search, UserMinus, X } from 'lucide-react';
import type { ConvUser, FriendItem, Friendship } from '@/src/types/conversation.types';
import { usePeopleSearch } from '@/src/hooks/usePeopleSearch';
import { useHeaderSlot } from '@/src/components/shell/DesktopPanel';
import { PeopleResults } from './PeopleResults';
import { PersonRow, RowAction } from './PersonRow';

export interface ContactsScreenProps {
    friends: FriendItem[];
    pendingRequests: Friendship[];
    mobile: boolean;
    onRespond: (id: number, action: 'ACCEPTED' | 'DECLINED') => Promise<void>;
    onRemove: (friendId: number) => Promise<void>;
    onSendRequest: (userId: number) => Promise<void>;
    onOpenChat: (userId: number, user: Pick<ConvUser, 'nickname' | 'avatarUrl' | 'isOnline'>) => void;
}

function SectionLabel({ children }: { children: React.ReactNode }) {
    return <p className="px-4 pt-3 pb-1 text-[12px] uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>{children}</p>;
}

export function ContactsScreen({ friends, pendingRequests, mobile, onRespond, onRemove, onSendRequest, onOpenChat }: ContactsScreenProps) {
    const t = useTranslations('contacts');
    const slot = useHeaderSlot();
    const people = usePeopleSearch();

    return (
        <div className="relative flex-1 min-h-0 flex flex-col" style={{ background: mobile ? 'var(--bg-surface)' : undefined }}>
            <div className="shrink-0 flex items-center gap-2 px-3 pt-3 pb-2" style={{ paddingTop: mobile ? 'max(12px, env(safe-area-inset-top))' : undefined }}>
                {slot}
                <h1 className={`text-[18px] font-bold tracking-tight ${mobile ? 'flex-1 text-center' : 'flex-1'}`} style={{ color: 'var(--text-1)' }}>
                    {t('title')}
                </h1>
            </div>
            <label className="shrink-0 mx-3 mb-2 h-9 rounded-full flex items-center gap-2 px-3" style={{ background: 'rgba(255,255,255,0.06)' }}>
                <Search size={15} style={{ color: 'var(--text-3)' }} aria-hidden="true" />
                <input value={people.query} onChange={e => people.setQuery(e.target.value)}
                       placeholder={t('search')} aria-label={t('search')}
                       className="flex-1 min-w-0 bg-transparent outline-none text-[16px] md:text-[14px]" style={{ color: 'var(--text-1)', caretColor: 'var(--accent)' }} />
            </label>

            <div className="flex-1 min-h-0 overflow-y-auto chat-scroll" style={{ paddingBottom: mobile ? 100 : 16 }}>
                {people.active ? (
                    <PeopleResults results={people.results} loading={people.loading}
                                   onOpenChat={u => { people.setQuery(''); onOpenChat(u.id, u); }}
                                   onSendRequest={onSendRequest}
                                   onAccept={id => onRespond(id, 'ACCEPTED')}
                                   onRequestSent={id => people.patchResult(id, { friendshipStatus: 'PENDING', isRequester: true })} />
                ) : (
                    <>
                        {pendingRequests.length > 0 && (
                            <section aria-label={t('requests')}>
                                <SectionLabel>{t('requests')} · {pendingRequests.length}</SectionLabel>
                                {pendingRequests.map(req => req.sender && (
                                    <PersonRow key={req.id} user={req.sender} actions={<>
                                        <RowAction label={t('accept')} tone="ok" onClick={() => void onRespond(req.id, 'ACCEPTED')}><Check size={17} /></RowAction>
                                        <RowAction label={t('decline')} tone="danger" onClick={() => void onRespond(req.id, 'DECLINED')}><X size={17} /></RowAction>
                                    </>} />
                                ))}
                            </section>
                        )}

                        {friends.length > 0 && (
                            <section aria-label={t('friends')}>
                                <SectionLabel>{t('friends')} · {friends.length}</SectionLabel>
                                {friends.map(f => (
                                    <PersonRow key={f.friendshipId} user={f.friend}
                                               onClick={() => onOpenChat(f.friend.id, f.friend)}
                                               actions={<>
                                                   <RowAction label={t('message')} onClick={() => onOpenChat(f.friend.id, f.friend)}><MessageCircle size={17} /></RowAction>
                                                   <RowAction label={t('remove')} tone="danger" onClick={() => void onRemove(f.friend.id)}><UserMinus size={17} /></RowAction>
                                               </>} />
                                ))}
                            </section>
                        )}

                        {friends.length === 0 && pendingRequests.length === 0 && (
                            <p className="px-6 py-10 text-center text-[14px]" style={{ color: 'var(--text-3)' }}>{t('empty')}</p>
                        )}
                    </>
                )}
            </div>
        </div>
    );
}
