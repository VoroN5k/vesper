import s from './landing.module.css';

// 90 stars at fixed positions (the mockup's formula), so server and client render the same.
const STARS = Array.from({ length: 90 }, (_, i) => ({
    left: `${(i * 37.7) % 100}%`,
    top: `${(i * 53.3) % 100}%`,
    animationDelay: `${((i % 13) * 0.37).toFixed(2)}s`,
}));

export function Stars() {
    return (
        <div className={s.stars} aria-hidden="true">
            {STARS.map((style, i) => <i key={i} style={style} />)}
        </div>
    );
}
