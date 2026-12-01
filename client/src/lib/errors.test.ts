import { describe, expect, it } from 'vitest';
import { AxiosError, AxiosHeaders } from 'axios';
import { getApiErrorMessage, getErrorMessage, getErrorName, getHttpStatus } from '@/src/lib/errors';

function axiosError(status: number, data: unknown): AxiosError {
    const headers = new AxiosHeaders();
    return new AxiosError('Request failed', 'ERR_BAD_RESPONSE', { headers }, null, {
        status, statusText: '', headers, config: { headers }, data,
    });
}

describe('getApiErrorMessage', () => {
    it('returns the server message string', () => {
        expect(getApiErrorMessage(axiosError(409, { message: 'Nickname taken' }))).toBe('Nickname taken');
    });

    it('returns the first validation message from a list', () => {
        expect(getApiErrorMessage(axiosError(400, { message: ['email must be an email', 'x'] })))
            .toBe('email must be an email');
    });

    it('returns undefined when the body has no usable message', () => {
        expect(getApiErrorMessage(axiosError(500, { message: 42 }))).toBeUndefined();
        expect(getApiErrorMessage(axiosError(500, 'boom'))).toBeUndefined();
        expect(getApiErrorMessage(new Error('network down'))).toBeUndefined();
        expect(getApiErrorMessage(null)).toBeUndefined();
    });
});

describe('getHttpStatus', () => {
    it('reads the response status of an HTTP error', () => {
        expect(getHttpStatus(axiosError(401, {}))).toBe(401);
    });

    it('is undefined for non-HTTP errors', () => {
        expect(getHttpStatus(new Error('x'))).toBeUndefined();
        expect(getHttpStatus('x')).toBeUndefined();
    });
});

describe('getErrorName / getErrorMessage', () => {
    it('reads name and message from Error-like values (including DOMException)', () => {
        const e = new DOMException('no camera', 'NotFoundError');
        expect(getErrorName(e)).toBe('NotFoundError');
        expect(getErrorMessage(e)).toBe('no camera');
    });

    it('is undefined for values that are not errors', () => {
        expect(getErrorName('oops')).toBeUndefined();
        expect(getErrorMessage({ message: 5 })).toBeUndefined();
        expect(getErrorMessage(undefined)).toBeUndefined();
    });
});
