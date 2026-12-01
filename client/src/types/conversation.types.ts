import type { Ttl, V4Payload } from '@/src/lib/v4/payload';
export type ConversationType = 'DIRECT' | 'GROUP' | 'CHANNEL';
export type MemberRole       = 'OWNER' | 'ADMIN' | 'MEMBER';
export type FriendshipStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'BLOCKED';

export interface ConvUser {
    id:        number;
    nickname:  string;
    avatarUrl: string | null;
    isOnline:  boolean;
    lastSeen?: string;
    statusEmoji?:  string | null;
}

export interface ConversationMember {
    userId:   number;
    role:     MemberRole;
    joinedAt: string;
    user:     ConvUser;
}

export interface LastMessage {
    id:        number;
    content:   string;
    senderId:  number;
    createdAt: string;
    fileUrl:   string | null;
    /** Plan 5c: the last message waits for its key from the sender (sidebar shows that). */
    _decryptState?: 'waiting';
}

export interface Conversation {
    id:          number;
    type:        ConversationType;
    name:        string | null;
    avatarUrl:   string | null;
    description: string | null;
    isOnline?:   boolean;
    myRole:      MemberRole;
    lastMessage: LastMessage | null;
    unreadCount: number;
    members:     ConversationMember[];
    updatedAt:   string;
    /** Per-user flags from the caller's membership row. */
    isPinned?:   boolean;
    isArchived?: boolean;
    pinnedMessageId?: number | null;
    pinnedMessage?: {
    id:        number;
    content:   string;
    sender: { id: number; nickname: string };
    } | null;
}

export interface ReactionUser {
    id: number;
    nickname: string;
    avatarUrl: string | null;
}

export interface Reaction {
    emoji:   string;
    count:   number;
    userIds: (number | string)[];
    users: ReactionUser[];
}

export interface ReplyPreview {
    id:        number;
    content:   string;
    deletedAt: string | null;
    sender:    { id: number; nickname: string };
}

export interface Message {
    id?:            number;
    content:        string;
    senderId:       number | string;
    conversationId: number;
    createdAt:      string | Date;
    editedAt?:      string | Date | null;
    deletedAt?:     string | Date | null;
    _sendFailed?: boolean;
    isRead:         boolean;
    reactions?:     Reaction[];
    replyToId?:     number | null;
    replyTo?:       ReplyPreview | null;
    sender?:        { id: number; nickname: string; avatarUrl: string | null };
    fileUrl?:       string | null;
    readBy?: { userId: number; nickname: string }[];
    scheduledAt?: string | null;
    isPending?: boolean;
    _queueId?: string; // for client-side tracking of unsent messages
    _localBlobUrl?: string;
    _undecryptable?: boolean; // v4 message this device could not open (shows a marker, never ciphertext)
    /** Plan 5c: with _undecryptable, whether a key request is still pending ('waiting') or not ('failed'). */
    _decryptState?: 'waiting' | 'failed';
    /** The decrypted (v4) or public (p1/p2) payload this message shows; absent when unreadable. */
    _payload?: V4Payload;
    /** Self-destruct deadline set by the server (plan 5b): (scheduledAt ?? createdAt) + ttl. */
    expiresAt?: string | null;
    _pendingCipher?: string; // ciphertext stored on optimistic msg for echo matching
    senderDeviceId?: number | null;
    envelopes?: Array<{ deviceId: number; ciphertext: string }>;
    // v4 (M2): server fields
    clientMsgId?: string | null;
    editSeq?: number;
    groupKeyMessage?: string | null;
    historyEnvelope?: string | null;
}

export interface Friendship {
    id:         number;
    senderId:   number;
    receiverId: number;
    status:     FriendshipStatus;
    createdAt:  string;
    sender?:    ConvUser;
    receiver?:  ConvUser;
}

export interface FriendItem {
    friendshipId: number;
    friend:       ConvUser;
}

export interface UserSearchResult {
    id:               number;
    nickname:         string;
    avatarUrl:        string | null;
    isOnline:         boolean;
    statusEmoji?:     string | null;
    friendshipId:     number | null;
    friendshipStatus: FriendshipStatus | null;
    isRequester:      boolean;
}

export interface QueuedMessage {
    queueId: string;
    conversationId: number;
    content: string; // plaintext; encoded (channels: "p1:") on flush
    replyToId?: number;
    /** Self-destruct delay chosen when queued (plan 5b). */
    ttl?: Ttl;
    createdAt: string;
    senderId: number | string;
}