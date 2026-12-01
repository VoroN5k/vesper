import { describe, expect, it } from 'vitest';
import type { Conversation } from '@/src/types/conversation.types';
import { forwardTargets } from './forwardTargets';

const ME = 1;
const conv = (id: number, type: Conversation['type'], name: string | null, members: Array<[number, string]>) =>
    ({ id, type, name, members: members.map(([userId, role]) => ({ userId, role })) }) as unknown as Conversation;

const all = [
    conv(1, 'DIRECT', null, [[ME, 'MEMBER']]),                       // saved messages
    conv(2, 'DIRECT', 'bob', [[ME, 'MEMBER'], [2, 'MEMBER']]),
    conv(3, 'CHANNEL', 'news', [[ME, 'MEMBER'], [9, 'OWNER']]),      // cannot post
    conv(4, 'CHANNEL', 'mine', [[ME, 'OWNER']]),
    conv(5, 'GROUP', 'team', [[ME, 'MEMBER'], [2, 'MEMBER']]),
];

describe('forwardTargets', () => {
    it('lists Saved Messages under its label and skips channels the user cannot post in', () => {
        expect(forwardTargets(all, ME, 'Saved Messages', '').map((t) => [t.conv.id, t.label]))
            .toEqual([[1, 'Saved Messages'], [2, 'bob'], [4, 'mine'], [5, 'team']]);
    });

    it('filters by the shown label, case-insensitively', () => {
        expect(forwardTargets(all, ME, 'Saved Messages', 'SAV').map((t) => t.conv.id)).toEqual([1]);
        expect(forwardTargets(all, ME, 'Saved Messages', 'te').map((t) => t.conv.id)).toEqual([5]);
    });
});
