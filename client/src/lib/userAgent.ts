// A short, human-readable label for a User-Agent string (sessions and devices lists).
// Only known names are returned; the raw string (attacker-controlled) is never echoed.
export function describeUserAgent(ua: string | null | undefined): { browser: string | null; os: string | null } {
    if (!ua) return { browser: null, os: null };
    let browser: string | null = null;
    if      (/EdgiOS/i.test(ua))      browser = 'Edge';
    else if (/Edg\//i.test(ua))       browser = 'Edge';
    else if (/OPiOS/i.test(ua))       browser = 'Opera';
    else if (/OPR\//i.test(ua))       browser = 'Opera';
    else if (/CriOS/i.test(ua))       browser = 'Chrome';
    else if (/FxiOS/i.test(ua))       browser = 'Firefox';
    else if (/YaBrowser\//i.test(ua)) browser = 'Yandex';
    else if (/Chrome\//i.test(ua))    browser = 'Chrome';
    else if (/Firefox\//i.test(ua))   browser = 'Firefox';
    else if (/Safari\//i.test(ua))    browser = 'Safari';

    let os: string | null = null;
    if      (/Windows NT 10/i.test(ua)) os = 'Windows 10/11';
    else if (/Windows/i.test(ua))       os = 'Windows';
    else if (/iPhone/i.test(ua))        os = 'iPhone';
    else if (/iPad/i.test(ua))          os = 'iPad';
    else if (/Android/i.test(ua))       os = 'Android';
    else if (/Mac OS X/i.test(ua))      os = 'macOS';
    else if (/Linux/i.test(ua))         os = 'Linux';

    return { browser, os };
}
