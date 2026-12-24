import type { Appearance, Gender } from '../../world';

const SKIN = ['#f2c9a4', '#fbdcc4', '#eebf96', '#cf955f', '#a1673a', '#6d4327'];
const HAIR = { schwarz: '#221a1c', braun: '#6b3f22', blond: '#f0c14b', rot: '#c9501f', grau: '#d9d6d2' } as const;
const EYES = { braun: '#5a3418', blau: '#2f7fd0', 'grün': '#3a8f4a', grau: '#71808c' } as const;

interface Props {
  age: number;
  gender?: Gender;
  /** 0 bis 5, 0 = neutral. */
  skin?: number;
  hair?: Appearance['hair'];
  eyes?: Appearance['eyes'];
  /** Glück 0 bis 100, bestimmt den Mund. */
  mood?: number;
  alive?: boolean;
  /** Beliebige Zahl für kleine Unterschiede (Brille, Bart, Frisur). */
  variant?: number;
  /** Spuren aus der Schönheitsklinik (schoenheit.ts). */
  work?: { lippen: boolean; brauen: boolean; elfen: boolean; pflaster: boolean };
  className?: string;
}

/** Selbst gezeichnetes Gesicht: altert mit der Figur, zeigt Haut, Haare, Augen und Stimmung. */
export function Face({ age, gender = 'diverse', skin = 0, hair = 'braun', eyes = 'braun', mood = 60, alive = true, variant = 0, work, className }: Props) {
  const s = SKIN[skin] ?? SKIN[0];
  const h = age >= 64 || hair === 'grau' ? HAIR.grau : HAIR[hair as keyof typeof HAIR] ?? HAIR.braun;
  const line = skin === 5 || skin === 4 ? '#2a130a' : '#3a1d14';
  const baby = age < 3;
  const child = age >= 3 && age < 13;
  const old = age >= 64;
  const f = gender === 'female';
  const m = gender === 'male';
  const lids = !alive;

  return (
    <svg className={className ? `face ${className}` : 'face'} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      {/* Haare hinter dem Kopf */}
      {f && !baby && !child && !old && <path d={variant % 2 ? 'M8 23a16 16 0 0 1 32 0v13a5 5 0 0 1-9 2H17a5 5 0 0 1-9-2z' : 'M9 21a15 15 0 0 1 30 0v8a5 5 0 0 1-8 3H17a5 5 0 0 1-8-3z'} fill={h} />}
      {f && child && <><circle cx="8" cy="22" r="5.5" fill={h} /><circle cx="40" cy="22" r="5.5" fill={h} /></>}
      {f && old && <circle cx="24" cy="7" r="6" fill={h} />}
      {!f && !m && !baby && <path d="M9 22a15 15 0 0 1 30 0v5H9z" fill={h} />}
      {/* Schultern und Kopf */}
      <path d={baby || child ? 'M11 48a13 11 0 0 1 26 0z' : 'M5 48a19 13 0 0 1 38 0z'} fill="var(--strong)" />
      <rect x="20" y="30" width="8" height="9" rx="4" fill={s} />
      {work?.elfen && <path d="M12.500 26.500C8 25 6 20 4.500 13.500c4 2 7.500 4 9 8zM35.500 26.500C40 25 42 20 43.500 13.500c-4 2-7.500 4-9 8z" fill={s} />}
      <circle cx="11.4" cy="24" r="3" fill={s} /><circle cx="36.6" cy="24" r="3" fill={s} />
      <ellipse cx="24" cy="23" rx={baby || child ? 13.4 : 12.4} ry={baby || child ? 13 : 13.8} fill={s} />
      {/* Haare vorn */}
      {baby && <path d="M24 10c-3-1-3-5 .5-5s3 4 .5 4" fill="none" stroke={h} strokeWidth="2.4" strokeLinecap="round" />}
      {!baby && f && <path d="M11 22C10 12 16 8 24 8s14 4 13 14c-5-1-9-3-11.500-7.500C22 19 17 21.500 11 22z" fill={h} />}
      {!baby && m && !old && (variant % 3 === 1
        ? <path d="M10.800 21c-2-8 4-14 13.200-14s15 6 13.200 14c-1.500-3-3-5-4-5.500-6 1.500-13 1.500-18.400 0-1.500 1-3 3-4 5.500z" fill={h} />
        : <path d="M10.800 21C9.500 12 14 9 18 8c6-3.500 20-2 19.200 13-1.500-2.500-2.500-4.500-5-6-5 1-9.500.500-13-1.500-3.500 1-7 4-8.400 7.500z" fill={h} />)}
      {m && old && <path d="M11 24c-2.500-3-2-9 1.500-11 .5 3 0 6-1.500 11zM37 24c2.500-3 2-9-1.500-11-.5 3 0 6 1.500 11z" fill={h} />}
      {!baby && !f && !m && <path d="M11 21c-2-6 1-10 4-11 2-3 6-3.500 9-3s8 0 10 3.500c4 2 4.500 7 3 10.500-2-3-5-3-7-5-3 2-6 2-8 0-3 2.500-8 2-11 5z" fill={h} />}
      {/* Augen */}
      {lids ? (
        <path d="M16.500 24.500h4.500M27 24.500h4.500" stroke={line} strokeWidth="1.800" strokeLinecap="round" />
      ) : (
        <><circle cx="19" cy="24" r="2.300" fill={EYES[eyes] ?? EYES.braun} /><circle cx="29" cy="24" r="2.300" fill={EYES[eyes] ?? EYES.braun} />
          <circle cx="19" cy="24" r="1.100" fill="#140b08" /><circle cx="29" cy="24" r="1.100" fill="#140b08" /></>
      )}
      {!baby && mood < 35 && !lids && <path d="M16 20.500l4.500 1M32 20.500l-4.500 1" stroke={line} strokeWidth="1.600" strokeLinecap="round" />}
      {(old || variant % 5 === 4) && age >= 30 && <path d="M15 24a4 4 0 1 0 8 0 4 4 0 1 0-8 0M25 24a4 4 0 1 0 8 0 4 4 0 1 0-8 0M23 23.500h2" fill="none" stroke={line} strokeWidth="1.300" />}
      {m && age >= 28 && variant % 3 === 2 && <path d="M13 26c1 8 5 12 11 12s10-4 11-12c-3 3-6 4-11 4s-8-1-11-4z" fill={h} />}
      {m && old && variant % 3 !== 2 && <path d="M17.500 30.500c2-2.500 5-2.500 6.500-1 1.500-1.500 4.500-1.500 6.500 1-2.500 1-5 1-6.500 0-1.500 1-4 1-6.500 0z" fill={h} />}
      {work?.brauen && !lids && mood >= 35 && <path d="M15.500 19.500c1.500-2.200 4.500-2.600 6-1M32.500 19.500c-1.500-2.200-4.500-2.600-6-1" fill="none" stroke={line} strokeWidth="1.500" strokeLinecap="round" />}
      {work?.lippen && <path d="M17.500 31c1.500-3.200 4.500-3.600 6.500-2 2-1.600 5-1.200 6.500 2-1.500 4.200-11.500 4.200-13 0z" fill="#c8405a" />}
      {work?.pflaster && <path d="M20 26.500l8 3.400" stroke="#f3e3c8" strokeWidth="3.600" strokeLinecap="round" />}
      {/* Mund */}
      {baby ? (
        <><circle cx="24" cy="31" r="3.600" fill="#fff" /><circle cx="24" cy="31" r="1.500" fill="var(--strong)" /></>
      ) : mood >= 70 ? (
        <path d="M18.500 29.500h11a5.500 5 0 0 1-11 0z" fill={line} />
      ) : mood >= 35 ? (
        <path d="M19.500 31c2 1.800 7 1.800 9 0" fill="none" stroke={line} strokeWidth="1.900" strokeLinecap="round" />
      ) : (
        <path d="M19.500 33c2-2.200 7-2.200 9 0" fill="none" stroke={line} strokeWidth="1.900" strokeLinecap="round" />
      )}
    </svg>
  );
}

/** Kleine feste Zahl aus einer Id, damit dieselbe Person immer gleich aussieht. */
export function variantOf(id: string): number {
  let n = 0;
  for (const c of id) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  return n;
}
