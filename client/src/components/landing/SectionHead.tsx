import { Reveal } from './Reveal';
import s from './landing.module.css';

export function SectionHead({ id, label, title1, title2, lead }: { id: string; label: string; title1: string; title2: string; lead: string }) {
    return (
        <Reveal id={id} className={s.sec}>
            <div>
                <div className={s.label}>{label}</div>
                <h2 className={s.h2}>{title1}<br /><span className={s.sc}>{title2}</span></h2>
            </div>
            <p>{lead}</p>
        </Reveal>
    );
}
