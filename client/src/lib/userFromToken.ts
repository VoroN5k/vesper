import { jwtDecode } from 'jwt-decode';
import type { JwtPayload, User } from '@/src/types/auth.types';

/** The user as the access token names it (decoded only: the server verifies the token). */
export function userFromToken(token: string): User {
    const d = jwtDecode<JwtPayload>(token);
    return { id: d.sub, nickname: d.nickname, email: d.email, role: d.role, avatarUrl: d.avatarUrl };
}
