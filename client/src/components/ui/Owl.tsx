// The living owl: the emblem's head, with its mood shown only through the eyes
// (design: docs/design/2026-12-04-ui-part3-design.md §5.6).

export type OwlMood = 'idle' | 'sleep' | 'error' | 'happy';

const HEAD = 'M1014,282L1041,298 1088,312 1135,298 1162,282 1145,323 1150,338 1147,349 1135,361 1111,375 1088,408 1065,375 1041,361 1029,349 1026,338 1031,323Z';
const BEAK = 'M1088,380L1097,388 1088,413 1079,388Z';
const INK = '#2a2142';

function Eyes({ mood }: { mood: OwlMood }) {
    switch (mood) {
        case 'idle':
            return (
                <>
                    <path className="owl-blink" fill="#ffb86b" d="M1046,340L1076,356 1066,364Z" />
                    <path className="owl-blink" fill="#ffb86b" d="M1130,340L1100,356 1110,364Z" />
                </>
            );
        case 'sleep':
            return (
                <>
                    <path d="M1044,350 L1074,358 M1132,350 L1102,358" stroke={INK} strokeWidth="7" strokeLinecap="round" />
                    <text x="1150" y="300" fill="#b9a2ff" fontSize="28" fontFamily="sans-serif">z</text>
                </>
            );
        case 'error':
            return (
                <>
                    <path d="M1046,340 L1074,352 1060,362Z M1130,340 L1102,352 1116,362Z" fill={INK} />
                    <path d="M1040,326 L1072,338 M1136,326 L1104,338" stroke={INK} strokeWidth="6" strokeLinecap="round" />
                </>
            );
        case 'happy':
            return (
                <path d="M1046,358 L1060,342 1074,358 M1102,358 L1116,342 1130,358" stroke={INK} strokeWidth="7"
                      fill="none" strokeLinecap="round" strokeLinejoin="round" />
            );
    }
}

export function Owl({ mood, size = 78, glow = false, className }: {
    mood: OwlMood;
    size?: number;
    glow?: boolean;
    className?: string;
}) {
    const owl = (
        <svg data-mood={mood} aria-hidden="true" viewBox="1000 268 176 156"
             width={size} height={Math.round(size * 156 / 176)} className={glow ? undefined : className}>
            <path fill="#e0d5fa" d={HEAD} />
            <Eyes mood={mood} />
            <path fill="#ffb84d" d={BEAK} />
        </svg>
    );
    if (!glow) return owl;
    return (
        <div aria-hidden="true" className={`grid place-items-center ${className ?? ''}`}
             style={{
                 width: size * 1.25, height: size * 1.05,
                 background: 'radial-gradient(circle at 50% 55%, rgba(139,92,246,0.38), rgba(139,92,246,0) 66%)',
             }}>
            {owl}
        </div>
    );
}
