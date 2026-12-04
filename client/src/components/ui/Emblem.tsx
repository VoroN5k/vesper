// The Vesper emblem (same artwork as public/icons/emblem.svg), inline so it needs no request.
// An empty title marks it decorative (hidden from screen readers).

export function Emblem({ className, title = 'Vesper' }: { className?: string; title?: string }) {
    return (
        <svg viewBox="803 176 570 463" className={className}
             {...(title ? { role: 'img', 'aria-label': title } : { 'aria-hidden': true })}>
            <path fill="#e0d5fa" d="M817,190L991,317 1013,363 1067,400 1088,451 1109,400 1163,363 1185,317 1359,190 1336,312 1204,379 1186,392 1314,346 1282,415 1161,434 1221,448 1176,483 1132,460 1150,506 1111,570 1088,625 1065,570 1026,506 1044,460 1000,483 955,448 1015,434 894,415 862,346 990,392 972,379 840,312Z" />
            <path fill="#e0d5fa" fillRule="evenodd" d="M1014,282L1041,298 1088,312 1135,298 1162,282 1145,323 1150,338 1147,349 1135,361 1111,375 1088,408 1065,375 1041,361 1029,349 1026,338 1031,323ZM1038,330L1078,354 1085,382 1071,369 1066,362 1050,356ZM1138,330L1098,354 1091,382 1105,369 1110,362 1126,356Z" />
            <path fill="#ffb84d" d="M1088,380L1097,388 1088,413 1079,388Z" />
        </svg>
    );
}
