import './index.css';

import type React from 'react';
import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type {
  InitResponse,
  LeaderboardEntry,
  ShareCommentResponse,
  SubmitScoreResponse,
} from '../shared/api';
import {
  evaluateSlice,
  generatePuzzle,
  getTodayMeta,
  Point,
  polygonCenter,
  SliceResult,
} from '../shared/geometry';

type Mode = 'daily' | 'practice';

type AttemptRecord = {
  attempt: number;
  accuracy: number;
  pctA: number;
  pctB: number;
  rank: 'S' | 'A' | 'B' | 'C' | 'D';
};

const MAX_ATTEMPTS = 3;

export const App = () => {
  const svgRef = useRef<SVGSVGElement | null>(null);

  const [mode, setMode] = useState<Mode>('daily');
  const [practiceSeed, setPracticeSeed] = useState<number>(() => Date.now());

  const [serverData, setServerData] = useState<InitResponse | null>(null);
  const [streak, setStreak] = useState(0);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [showBoard, setShowBoard] = useState(false);

  const [attempts, setAttempts] = useState<AttemptRecord[]>([]);
  const [lastSlice, setLastSlice] = useState<SliceResult | null>(null);
  const [lastLine, setLastLine] = useState<{ p1: Point; p2: Point } | null>(null);

  const [dragStart, setDragStart] = useState<Point | null>(null);
  const [dragEnd, setDragEnd] = useState<Point | null>(null);

  const [shareState, setShareState] = useState<'idle' | 'sending' | 'sent' | 'copied'>('idle');
  const [toast, setToast] = useState<string | null>(null);

  const todayMeta = useMemo(() => getTodayMeta(), []);
  const dateKey = serverData?.dateKey ?? todayMeta.dateKey;
  const dayNumber = serverData?.dayNumber ?? todayMeta.dayNumber;

  const puzzle = useMemo(() => {
    return mode === 'daily' ? generatePuzzle(dateKey) : generatePuzzle(practiceSeed);
  }, [mode, dateKey, practiceSeed]);

  useEffect(() => {
    let active = true;
    fetch('/api/init')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: InitResponse | null) => {
        if (!active || !data) return;
        setServerData(data);
        setStreak(data.streak);
        setLeaderboard(data.leaderboard);
      })
      .catch(() => {
        // Fallback offline/local preview works smoothly without blocking play
      });
    return () => {
      active = false;
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  }, []);

  const toSvgCoords = (clientX: number, clientY: number): Point | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * 400;
    const y = ((clientY - rect.top) / rect.height) * 350;
    return { x, y };
  };

  const dailyDone = mode === 'daily' && attempts.length >= MAX_ATTEMPTS;

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dailyDone) return;
    const pt = toSvgCoords(e.clientX, e.clientY);
    if (!pt) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragStart(pt);
    setDragEnd(pt);
    setLastSlice(null);
    setLastLine(null);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragStart) return;
    const pt = toSvgCoords(e.clientX, e.clientY);
    if (pt) setDragEnd(pt);
  };

  const handlePointerUp = async () => {
    if (!dragStart || !dragEnd) {
      setDragStart(null);
      setDragEnd(null);
      return;
    }

    const res = evaluateSlice(puzzle, dragStart, dragEnd);
    const line = { p1: dragStart, p2: dragEnd };
    setDragStart(null);
    setDragEnd(null);

    if (!res.valid) {
      showToast('Draw a line all the way across the shape');
      return;
    }

    setLastSlice(res);
    setLastLine(line);

    if (mode === 'daily') {
      const nextAttempt: AttemptRecord = {
        attempt: attempts.length + 1,
        accuracy: res.accuracy,
        pctA: res.pctA,
        pctB: res.pctB,
        rank: res.rank,
      };
      const updated = [...attempts, nextAttempt];
      setAttempts(updated);

      // Submit best score to Redis
      try {
        const resp = await fetch('/api/score', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            accuracy: res.accuracy,
            pctA: res.pctA,
            pctB: res.pctB,
            rank: res.rank,
          }),
        });
        if (resp.ok) {
          const data = (await resp.json()) as SubmitScoreResponse;
          setStreak(data.streak);
          setLeaderboard(data.leaderboard);
        }
      } catch {
        // Ignore network errors in local preview
      }
    }
  };

  const bestAttempt = useMemo(() => {
    if (attempts.length === 0) return null;
    return attempts.reduce((best, cur) => (cur.accuracy > best.accuracy ? cur : best), attempts[0]!);
  }, [attempts]);

  const handleShareComment = async () => {
    const target = bestAttempt ?? (lastSlice ? { ...lastSlice, attempt: 1 } : null);
    if (!target) return;
    setShareState('sending');
    try {
      const resp = await fetch('/api/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accuracy: target.accuracy,
          pctA: target.pctA,
          pctB: target.pctB,
          rank: target.rank,
          attemptsUsed: attempts.length || 1,
          streak: streak || 1,
          dayNumber,
        }),
      });
      if (resp.ok) {
        await resp.json() as ShareCommentResponse;
        setShareState('sent');
        showToast('Result posted to Reddit comments!');
        return;
      }
    } catch {
      // Fallback to clipboard copy
    }
    const fallbackText =
      `PRISM SLICE Day #${dayNumber} · Split ${target.pctA.toFixed(1)}% | ${target.pctB.toFixed(1)}% · ` +
      `Accuracy ${target.accuracy.toFixed(1)}% (${target.rank}-Rank)`;
    navigator.clipboard?.writeText(fallbackText).catch(() => {});
    setShareState('copied');
    showToast('Result copied to clipboard!');
  };

  const switchToPractice = () => {
    setMode('practice');
    setPracticeSeed(Date.now());
    setLastSlice(null);
    setLastLine(null);
  };

  const switchToDaily = () => {
    setMode('daily');
    setLastSlice(null);
    setLastLine(null);
  };

  // Compute separation vector for split animation
  const splitOffset = useMemo(() => {
    if (!lastLine || !lastSlice?.valid) return { dx: 0, dy: 0 };
    const vx = lastLine.p2.x - lastLine.p1.x;
    const vy = lastLine.p2.y - lastLine.p1.y;
    const len = Math.hypot(vx, vy) || 1;
    // Normal vector pointing to sideA
    return { dx: (-vy / len) * 9, dy: (vx / len) * 9 };
  }, [lastLine, lastSlice]);

  const centerA = useMemo(
    () => (lastSlice?.valid ? polygonCenter(lastSlice.sideA) : { x: 150, y: 175 }),
    [lastSlice]
  );
  const centerB = useMemo(
    () => (lastSlice?.valid ? polygonCenter(lastSlice.sideB) : { x: 250, y: 175 }),
    [lastSlice]
  );

  const rankColor = (r: string) => {
    if (r === 'S') return 'text-amber-300 bg-amber-400/20 border-amber-400/40';
    if (r === 'A') return 'text-teal-300 bg-teal-400/20 border-teal-400/40';
    if (r === 'B') return 'text-sky-300 bg-sky-400/20 border-sky-400/40';
    return 'text-slate-300 bg-slate-700/50 border-slate-600';
  };

  return (
    <div className="min-h-screen w-full bg-[#0A0F1E] text-[#F8FAFC] flex flex-col items-center justify-between px-4 py-3 select-none">
      {/* Top HUD */}
      <header className="w-full max-w-xl flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-teal-400/15 border border-teal-400/40 flex items-center justify-center text-teal-300 font-black text-sm">
            ✂
          </div>
          <div>
            <div className="text-sm font-extrabold tracking-tight leading-none flex items-center gap-2">
              PRISM SLICE
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-800 text-teal-300 border border-slate-700">
                {mode === 'daily' ? `DAY #${dayNumber}` : 'PRACTICE'}
              </span>
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              {puzzle.heavyCore ? 'Gold Core = 2x Mass' : 'Uniform Density'}
              {streak > 0 ? ` · ${streak}🔥 streak` : ''}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => (mode === 'daily' ? switchToPractice() : switchToDaily())}
            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 cursor-pointer"
          >
            {mode === 'daily' ? 'Practice' : 'Back to Daily'}
          </button>
          <button
            onClick={() => setShowBoard((v) => !v)}
            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-300 cursor-pointer"
          >
            {showBoard ? 'Game' : `Top (${leaderboard.length})`}
          </button>
        </div>
      </header>

      {/* Toast */}
      {toast && (
        <div className="fixed top-14 z-50 px-3.5 py-2 rounded-full bg-slate-800 border border-teal-400/40 text-xs font-semibold text-teal-200 shadow-lg">
          {toast}
        </div>
      )}

      {/* Main Content: Leaderboard OR Game Canvas */}
      {showBoard ? (
        <div className="w-full max-w-xl flex-1 my-3 bg-[#11182C] border border-slate-800 rounded-2xl p-4 flex flex-col gap-3 overflow-y-auto">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">Daily Leaderboard · Day #{dayNumber}</h2>
            <span className="text-xs text-slate-400">{leaderboard.length} ranked</span>
          </div>
          {leaderboard.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-sm text-slate-400 py-12">
              No scores yet today — be the first to slice!
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {leaderboard.map((entry, idx) => (
                <div
                  key={entry.username}
                  className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-slate-900/80 border border-slate-800"
                >
                  <div className="flex items-center gap-3">
                    <span className="w-6 text-center font-mono text-xs font-bold text-slate-400">
                      #{idx + 1}
                    </span>
                    <span className="text-sm font-semibold text-white">u/{entry.username}</span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="text-xs font-mono text-slate-400">
                      {entry.pctA.toFixed(1)}% | {entry.pctB.toFixed(1)}%
                    </span>
                    <span className="text-sm font-bold text-teal-300 font-mono">
                      {entry.accuracy.toFixed(1)}%
                    </span>
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded border ${rankColor(entry.rank)}`}
                    >
                      {entry.rank}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="w-full max-w-xl flex-1 flex flex-col items-center justify-center my-2 gap-2">
          {/* Status / Accuracy readout */}
          <div className="w-full flex items-center justify-between px-1 text-xs">
            <div className="flex items-center gap-1.5">
              {mode === 'daily' ? (
                Array.from({ length: MAX_ATTEMPTS }).map((_, i) => {
                  const att = attempts[i];
                  return (
                    <span
                      key={i}
                      className={`px-2 py-0.5 rounded-md font-mono font-semibold border ${
                        att
                          ? rankColor(att.rank)
                          : i === attempts.length
                            ? 'border-teal-400/60 text-teal-300 bg-teal-400/10'
                            : 'border-slate-800 text-slate-500 bg-slate-900'
                      }`}
                    >
                      {att ? `${att.accuracy.toFixed(1)}%` : `#${i + 1}`}
                    </span>
                  );
                })
              ) : (
                <button
                  onClick={switchToPractice}
                  className="px-2.5 py-0.5 rounded-md bg-teal-400/15 border border-teal-400/40 text-teal-300 font-semibold cursor-pointer"
                >
                  New Shape ↻
                </button>
              )}
            </div>

            {lastSlice?.valid ? (
              <div className="flex items-center gap-2">
                <span className="text-slate-400">Accuracy:</span>
                <span className="text-sm font-extrabold font-mono text-white">
                  {lastSlice.accuracy.toFixed(1)}%
                </span>
                <span
                  className={`text-xs font-extrabold px-2 py-0.5 rounded border ${rankColor(lastSlice.rank)}`}
                >
                  {lastSlice.rank}
                </span>
              </div>
            ) : (
              <span className="text-slate-400">Drag across the prism to slice 50/50</span>
            )}
          </div>

          {/* Interactive SVG Canvas */}
          <div className="relative w-full aspect-[400/330] max-h-[360px] bg-[#11182C] border border-slate-800 rounded-2xl overflow-hidden shadow-inner">
            <svg
              ref={svgRef}
              viewBox="0 0 400 350"
              className="w-full h-full touch-none cursor-crosshair"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
            >
              {/* Subtle grid */}
              <defs>
                <pattern id="prism-grid" width="25" height="25" patternUnits="userSpaceOnUse">
                  <path
                    d="M 25 0 L 0 0 0 25"
                    fill="none"
                    stroke="rgba(148, 163, 184, 0.07)"
                    strokeWidth="1"
                  />
                </pattern>
              </defs>
              <rect width="400" height="350" fill="url(#prism-grid)" />

              {lastSlice?.valid ? (
                <>
                  {/* Split Half A */}
                  <g
                    style={{
                      transform: `translate(${-splitOffset.dx}px, ${-splitOffset.dy}px)`,
                      transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
                    }}
                  >
                    <polygon
                      points={lastSlice.sideA.map((p) => `${p.x},${p.y}`).join(' ')}
                      fill="#16233E"
                      stroke="#2DD4BF"
                      strokeWidth="2.5"
                      strokeLinejoin="round"
                    />
                    {lastSlice.heavyA.length >= 3 && (
                      <polygon
                        points={lastSlice.heavyA.map((p) => `${p.x},${p.y}`).join(' ')}
                        fill="rgba(251, 191, 36, 0.32)"
                        stroke="#FBBF24"
                        strokeWidth="2"
                      />
                    )}
                    <text
                      x={centerA.x}
                      y={centerA.y}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fill="#F8FAFC"
                      fontSize="16"
                      fontWeight="800"
                      fontFamily="monospace"
                    >
                      {lastSlice.pctA.toFixed(1)}%
                    </text>
                  </g>

                  {/* Split Half B */}
                  <g
                    style={{
                      transform: `translate(${splitOffset.dx}px, ${splitOffset.dy}px)`,
                      transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
                    }}
                  >
                    <polygon
                      points={lastSlice.sideB.map((p) => `${p.x},${p.y}`).join(' ')}
                      fill="#1B2A4A"
                      stroke="#38BDF8"
                      strokeWidth="2.5"
                      strokeLinejoin="round"
                    />
                    {lastSlice.heavyB.length >= 3 && (
                      <polygon
                        points={lastSlice.heavyB.map((p) => `${p.x},${p.y}`).join(' ')}
                        fill="rgba(251, 191, 36, 0.32)"
                        stroke="#FBBF24"
                        strokeWidth="2"
                      />
                    )}
                    <text
                      x={centerB.x}
                      y={centerB.y}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fill="#F8FAFC"
                      fontSize="16"
                      fontWeight="800"
                      fontFamily="monospace"
                    >
                      {lastSlice.pctB.toFixed(1)}%
                    </text>
                  </g>
                </>
              ) : (
                <>
                  {/* Intact Monolith */}
                  <polygon
                    points={puzzle.outer.map((p) => `${p.x},${p.y}`).join(' ')}
                    fill="#16233E"
                    stroke="#2DD4BF"
                    strokeWidth="3"
                    strokeLinejoin="round"
                  />
                  {puzzle.heavyCore && (
                    <polygon
                      points={puzzle.heavyCore.map((p) => `${p.x},${p.y}`).join(' ')}
                      fill="rgba(251, 191, 36, 0.28)"
                      stroke="#FBBF24"
                      strokeWidth="2.5"
                      strokeLinejoin="round"
                    />
                  )}
                </>
              )}

              {/* Active drag laser line */}
              {dragStart && dragEnd && (
                <g>
                  <line
                    x1={dragStart.x}
                    y1={dragStart.y}
                    x2={dragEnd.x}
                    y2={dragEnd.y}
                    stroke="#F8FAFC"
                    strokeWidth="2.5"
                    strokeDasharray="6 5"
                  />
                  <circle cx={dragStart.x} cy={dragStart.y} r="4.5" fill="#2DD4BF" />
                  <circle cx={dragEnd.x} cy={dragEnd.y} r="4.5" fill="#FBBF24" />
                </g>
              )}
            </svg>
          </div>
        </div>
      )}

      {/* Bottom Action Bar */}
      <footer className="w-full max-w-xl flex items-center justify-between gap-2 pt-1">
        {bestAttempt && mode === 'daily' ? (
          <>
            <div className="text-xs text-slate-300">
              Best today:{' '}
              <strong className="text-teal-300 font-mono">
                {bestAttempt.accuracy.toFixed(1)}% ({bestAttempt.rank})
              </strong>
              {dailyDone && <span className="text-slate-400"> · Complete!</span>}
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={handleShareComment}
                disabled={shareState === 'sending'}
                className="px-3.5 py-2 rounded-xl bg-teal-400 hover:bg-teal-300 text-slate-950 font-bold text-xs cursor-pointer transition"
              >
                {shareState === 'sending'
                  ? 'Posting…'
                  : shareState === 'sent'
                    ? 'Posted ✓'
                    : shareState === 'copied'
                      ? 'Copied ✓'
                      : 'Post to Comments'}
              </button>
              {dailyDone && (
                <button
                  onClick={switchToPractice}
                  className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-semibold text-xs cursor-pointer"
                >
                  Practice
                </button>
              )}
            </div>
          </>
        ) : (
          <div className="w-full flex items-center justify-between text-xs text-slate-400">
            <span>Goal: 50.0% / 50.0% balance</span>
            <span>u/{serverData?.username ?? 'player'}</span>
          </div>
        )}
      </footer>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
