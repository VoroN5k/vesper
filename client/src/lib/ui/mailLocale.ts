/** The interface language as the server's email `locale` field accepts it; anything else is 'uk'. */
export function mailLocale(locale: string): 'uk' | 'en' {
    return locale === 'en' ? 'en' : 'uk';
}
