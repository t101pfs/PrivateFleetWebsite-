import { useEffect, useState } from 'react';
import { formatCompactSar } from '@/lib/salesTarget';

interface Waypoint {
  label: string;
  /** Cumulative amount at which this waypoint is reached. */
  at: number;
}

interface FlightPathProgressProps {
  achieved: number;
  target: number;
  /** Where sales should be today; drawn as a marker on the route. */
  expected: number;
  waypoints: Waypoint[];
}

const W = 1000;
const START = { x: 50, y: 200 };
const END = { x: 950, y: 200 };
const PEAK = { x: 500, y: -90 };

// The control point sits midway, so x moves evenly with t: halfway along the
// route is exactly half the target.
const pointAt = (t: number) => ({
  x: (1 - t) ** 2 * START.x + 2 * t * (1 - t) * PEAK.x + t ** 2 * END.x,
  y: (1 - t) ** 2 * START.y + 2 * t * (1 - t) * PEAK.y + t ** 2 * END.y,
});
const angleAt = (t: number) => {
  const dx = 2 * (1 - t) * (PEAK.x - START.x) + 2 * t * (END.x - PEAK.x);
  const dy = 2 * (1 - t) * (PEAK.y - START.y) + 2 * t * (END.y - PEAK.y);
  return (Math.atan2(dy, dx) * 180) / Math.PI;
};
/** The route from takeoff up to t. */
const flownPath = (t: number) => {
  const control = { x: START.x + (PEAK.x - START.x) * t, y: START.y + (PEAK.y - START.y) * t };
  const end = pointAt(t);
  return `M ${START.x} ${START.y} Q ${control.x} ${control.y} ${end.x} ${end.y}`;
};

/** Eases towards `value` whenever it changes; jumps if motion is reduced. */
function useEased(value: number) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown(value);
      return;
    }
    let frame = 0;
    let from: number | null = null;
    let began = 0;
    const step = (time: number) => {
      if (!began) began = time;
      const k = Math.min(1, (time - began) / 900);
      setShown((current) => {
        if (from === null) from = current;
        return from + (value - from) * (1 - (1 - k) ** 3);
      });
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    // Animation frames pause in a hidden tab; make sure it still lands.
    const settle = window.setTimeout(() => setShown(value), 1200);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(settle);
    };
  }, [value]);
  return shown;
}

/** Progress towards a sales target, drawn as a flight from zero to the goal. */
export function FlightPathProgress({ achieved, target, expected, waypoints }: FlightPathProgressProps) {
  const percent = (achieved / target) * 100;
  const t = useEased(Math.min(1, Math.max(0, achieved / target)));
  const plane = pointAt(t);
  const pace = expected / target;
  const today = pointAt(Math.min(1, pace));

  return (
    <div
      role="progressbar"
      aria-label="Sales target progress"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.min(100, Math.floor(percent))}
      aria-valuetext={`${Math.floor(percent)}% of target`}
    >
      {/* The drawing shrinks to about a third on a phone, so labels and the plane
          are drawn larger there to stay readable. */}
      <svg viewBox={`0 0 ${W} 275`} className="mb-5 block w-full overflow-visible sm:mb-0" aria-hidden="true">
        <path
          d={flownPath(1)}
          fill="none"
          stroke="hsl(var(--muted-foreground) / 0.35)"
          strokeWidth={3}
          strokeDasharray="2 12"
          strokeLinecap="round"
        />
        {t > 0 && <path d={flownPath(t)} fill="none" stroke="hsl(var(--accent))" strokeWidth={7} strokeLinecap="round" />}

        {/* Where the plan says we should be today */}
        {pace > 0 && pace < 1 && (
          <g>
            <line x1={today.x} x2={today.x} y1={today.y} y2={today.y - 38} stroke="hsl(var(--muted-foreground))" strokeWidth={1.5} strokeDasharray="4 4" />
            <text x={today.x} y={today.y - 44} textAnchor="middle" className="hidden fill-muted-foreground text-[15px] sm:block">
              Plan today
            </text>
          </g>
        )}

        <circle cx={START.x} cy={START.y} r={7} className="fill-accent" />
        {waypoints.map((w) => {
          const at = Math.min(1, w.at / target);
          const p = pointAt(at);
          const reached = achieved >= w.at;
          const last = at === 1;
          return (
            <g key={w.label}>
              <circle
                cx={p.x}
                cy={p.y}
                r={last ? 11 : 8}
                fill={reached ? 'hsl(var(--accent))' : 'hsl(var(--card))'}
                stroke={reached ? 'hsl(var(--card))' : 'hsl(var(--muted-foreground))'}
                strokeWidth={2.5}
              />
              <g textAnchor="middle" className="hidden sm:block">
                <text x={p.x} y={245} className="fill-foreground text-[16px] font-semibold">{w.label}</text>
                <text x={p.x} y={266} className="fill-muted-foreground text-[15px] tabular-nums">{formatCompactSar(w.at)}</text>
              </g>
              <g textAnchor="middle" className="sm:hidden">
                <text x={p.x} y={275} className="fill-foreground text-[36px] font-semibold">{w.label}</text>
                <text x={p.x} y={315} className="fill-muted-foreground text-[34px] tabular-nums">{formatCompactSar(w.at)}</text>
              </g>
            </g>
          );
        })}

        {/* Plane, nose along the route */}
        <g transform={`translate(${plane.x} ${plane.y}) rotate(${angleAt(t)})`}>
          <g className="scale-150 sm:scale-100">
            <circle r={25} fill="hsl(var(--card))" stroke="hsl(var(--accent))" strokeWidth={2.5} />
            <path
              d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z"
              transform="rotate(90) scale(1.35) translate(-11.5 -12)"
              fill="hsl(var(--accent))"
            />
          </g>
        </g>
      </svg>
    </div>
  );
}
