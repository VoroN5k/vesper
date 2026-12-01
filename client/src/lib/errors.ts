import { isAxiosError } from 'axios';

/** NestJS error body: a single message or a list from validation. */
interface ApiErrorBody {
    message?: unknown;
}

/** The server's error message (first one for validation lists), if any. */
export function getApiErrorMessage(e: unknown): string | undefined {
    if (!isAxiosError<ApiErrorBody>(e)) return undefined;
    const data = e.response?.data;
    const message = typeof data === 'object' && data !== null ? data.message : undefined;
    if (typeof message === 'string') return message;
    if (Array.isArray(message) && typeof message[0] === 'string') return message[0];
    return undefined;
}

/** HTTP status of a failed request, if the error came from one. */
export function getHttpStatus(e: unknown): number | undefined {
    return isAxiosError(e) ? e.response?.status : undefined;
}

/** `name` of an Error or DOMException (e.g. "CanceledError", "NotFoundError"). */
export function getErrorName(e: unknown): string | undefined {
    return typeof e === 'object' && e !== null && typeof (e as { name?: unknown }).name === 'string'
        ? (e as { name: string }).name
        : undefined;
}

/** `message` of an Error-like value. */
export function getErrorMessage(e: unknown): string | undefined {
    return typeof e === 'object' && e !== null && typeof (e as { message?: unknown }).message === 'string'
        ? (e as { message: string }).message
        : undefined;
}
