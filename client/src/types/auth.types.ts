export interface User {
    id: number;
    nickname: string;
    email?: string;
    role?: string;
    isOnline?: boolean;
    lastSeen?: Date | string;
    avatarUrl?: string | null;
    statusEmoji?: string | null;
}

export interface JwtPayload {
    sub: number;
    nickname: string;
    email: string;
    role: string;
    avatarUrl: string | null;
    statusEmoji?: string | null;
    iat: number;
    exp: number;
}

export interface AuthResponse {
    accessToken: string;
}

/** POST /auth/login: tokens directly, or a second step when 2FA is enabled. */
export type LoginResponse = AuthResponse | { mfaRequired: true; mfaToken: string };