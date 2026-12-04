/** Digits of a pasted code ("123 456", "123-456") if exactly `length` remain, else null. */
export function digitsFromPaste(text: string, length: number): string | null {
    const digits = text.replace(/\D/g, '');
    return digits.length === length ? digits : null;
}
