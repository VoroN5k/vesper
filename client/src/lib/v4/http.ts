// The slice of the HTTP client (axios instance in the app) that v4 account code uses;
// injected so tests can run against an in-memory fake server.
export interface Http {
    get<T = unknown>(url: string): Promise<{ data: T }>;
    post<T = unknown>(url: string, body?: unknown): Promise<{ data: T }>;
    put<T = unknown>(url: string, body?: unknown): Promise<{ data: T }>;
    delete<T = unknown>(url: string): Promise<{ data: T }>;
}

/** HTTP status of a failed request (axios-shaped error), if any. */
export function httpStatus(e: unknown): number | undefined {
    const status = (e as { response?: { status?: unknown } } | null)?.response?.status;
    return typeof status === 'number' ? status : undefined;
}
