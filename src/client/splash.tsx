import './index.css';

import { context, requestExpandedMode } from '@devvit/web/client';
import { StrictMode, useMemo } from 'react';
import { createRoot } from 'react-dom/client';
import { generatePuzzle, getTodayMeta } from '../shared/geometry';

export const Splash = () => {
  const { dateKey, dayNumber } = useMemo(() => getTodayMeta(), []);
  const puzzle = useMemo(() => generatePuzzle(dateKey), [dateKey]);

  const outerPoints = puzzle.outer.map((p) => `${p.x},${p.y}`).join(' ');
  const corePoints = puzzle.heavyCore
    ? puzzle.heavyCore.map((p) => `${p.x},${p.y}`).join(' ')
    : null;

  return (
    <div className="relative flex flex-col items-center justify-between min-h-screen w-full bg-[#0A0F1E] text-[#F8FAFC] px-6 py-5 overflow-hidden select-none">
      {/* Subtle radial glow */}
      <div
        className="pointer-events-none absolute inset-0 opacity-40"
        style={{
          background:
            'radial-gradient(circle at 50% 42%, rgba(45, 212, 191, 0.16), transparent 62%)',
        }}
      />

      {/* Top metadata */}
      <div className="relative z-10 w-full max-w-md flex items-center justify-between text-xs font-medium tracking-wider text-slate-400">
        <span className="px-2.5 py-1 rounded-full bg-slate-800/80 border border-slate-700/70 text-teal-300">
          DAY #{dayNumber} · {dateKey}
        </span>
        <span>{puzzle.heavyCore ? '2x GOLD CORE' : 'PURE MONOLITH'}</span>
      </div>

      {/* Center visual preview */}
      <div className="relative z-10 flex flex-col items-center my-2">
        <svg viewBox="0 0 400 350" className="w-56 h-48 drop-shadow-[0_12px_32px_rgba(45,212,191,0.18)]">
          <polygon
            points={outerPoints}
            fill="#162038"
            stroke="#2DD4BF"
            strokeWidth="3"
            strokeLinejoin="round"
          />
          {corePoints && (
            <polygon
              points={corePoints}
              fill="rgba(251, 191, 36, 0.28)"
              stroke="#FBBF24"
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
          )}
          {/* Subtle cut preview line */}
          <line
            x1="55"
            y1="255"
            x2="345"
            y2="95"
            stroke="#F8FAFC"
            strokeWidth="2"
            strokeDasharray="7 7"
            opacity="0.55"
          />
        </svg>

        <h1 className="text-3xl font-extrabold tracking-tight text-white mt-1">
          PRISM SLICE
        </h1>
        <p className="text-sm text-slate-300 text-center max-w-xs mt-1">
          One straight cut. Split the mass <span className="text-teal-300 font-semibold">50% / 50%</span>.
        </p>
      </div>

      {/* CTA */}
      <div className="relative z-10 w-full max-w-xs flex flex-col items-center gap-2">
        <button
          onClick={(e) => requestExpandedMode(e.nativeEvent, 'game')}
          className="w-full py-3 px-6 rounded-xl bg-teal-400 hover:bg-teal-300 active:scale-[0.98] text-slate-950 font-bold text-base shadow-[0_0_24px_rgba(45,212,191,0.35)] transition cursor-pointer"
        >
          Play Today’s Cut
        </button>
        <div className="text-[11px] text-slate-400">
          3 attempts · Playing as u/{context.username ?? 'redditor'}
        </div>
      </div>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Splash />
  </StrictMode>
);
