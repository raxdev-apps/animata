import React from 'react';
import type { FaceSpec } from '../engine/rivals';

/** Preprosti narisani obrazi rivalov. */
export const Face: React.FC<{ f: FaceSpec; size?: number; mood?: 'ok' | 'sad' | 'glad' }> = ({ f, size = 40, mood = 'ok' }) => {
  const ink = '#33201a';
  const crown = f.extra === 'crown';
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className="face" aria-hidden="true">
      <circle cx="32" cy="32" r="32" fill={f.bg} />
      <g>
        {f.style === 'long' && <path d="M14 56V28a18 18 0 0 1 36 0v28z" fill={f.hair} />}
        {f.style === 'bun' && <circle cx="32" cy="9" r="7" fill={f.hair} />}
        {f.style === 'mane' && (
          <g fill={f.hair}>
            {Array.from({ length: 12 }, (_, i) => (
              <circle key={i} cx={32 + Math.cos((i * Math.PI) / 6) * 16} cy={36 + Math.sin((i * Math.PI) / 6) * 16} r="7.5" />
            ))}
          </g>
        )}
        {f.style === 'curly' && (
          <g fill={f.hair}>
            {[[18, 24], [24, 15], [33, 12], [42, 16], [47, 25]].map(([x, y]) => (
              <circle key={x} cx={x} cy={y} r="8.5" />
            ))}
          </g>
        )}
        <path d="M18 64c0-8 6-11 14-11s14 3 14 11z" fill={ink} opacity=".28" />
        <rect x="17" y="17" width="30" height="35" rx="15" fill={f.skin} />
        {(f.style === 'bun' || f.style === 'short' || f.style === 'long') && (
          <path d="M16 30c0-12 7-17 16-17s16 5 16 17c-3-6-8-8-14-8-7 0-14 2-18 8z" fill={f.hair} />
        )}
        {f.extra === 'cap' && <path d="M15 25c1-9 8-13 17-13s16 4 17 13H57c-1 3-3 4-6 4H15z" fill="#4c6b2f" />}
        {f.extra === 'bow' && <path d="M41 13l8-5v11zM41 13l-7-4v9z" fill="#ffd257" />}
        <circle cx="26" cy="34" r="2.3" fill={ink} />
        <circle cx="38" cy="34" r="2.3" fill={ink} />
        {f.extra === 'glasses' && (
          <g fill="none" stroke={ink} strokeWidth="2">
            <circle cx="25.5" cy="34" r="5.6" />
            <circle cx="38.5" cy="34" r="5.6" />
            <path d="M31 34h2" />
          </g>
        )}
        {f.style === 'mane' && <path d="M29 39h6l-3 3.4z" fill={ink} />}
        {f.extra === 'beard' && <path d="M17 38c0 12 6 18 15 18s15-6 15-18c-3 4-8 5-15 5s-12-1-15-5z" fill={f.hair} />}
        {f.extra === 'mustache' && <path d="M24 43c3-3 6-2 8 0 2-2 5-3 8 0-3 2-6 2-8 1-2 1-5 1-8-1z" fill={f.hair} />}
        {f.extra !== 'mustache' && (
          <path
            d={mood === 'sad' ? 'M27 46c2-3 8-3 10 0' : mood === 'glad' ? 'M26 42c2 6 10 6 12 0z' : 'M27 43c2 3 8 3 10 0'}
            fill={mood === 'glad' ? ink : 'none'}
            stroke={ink}
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        )}
        {crown && <path d="M20 17l-2-12 8 5 6-8 6 8 8-5-2 12z" fill="#ffd257" stroke="#e59a1c" strokeWidth="1.5" strokeLinejoin="round" />}
      </g>
    </svg>
  );
};

export const YOU: FaceSpec = { bg: '#ffc64d', skin: '#f7caa3', hair: '#5a3a26', style: 'short' };
