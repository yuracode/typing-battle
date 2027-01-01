import { KeyboardEvent, PointerEvent, useEffect, useRef, useState } from 'react';

export interface ChartPoint {
  day: string; // YYYY-MM-DD
  value: number;
}

interface Props {
  title: string;
  unit: string;
  points: ChartPoint[]; // 日付順
  /** 縦軸の範囲と目盛り（先頭が下端、末尾が上端） */
  ticks: number[];
}

const HEIGHT = 180;
const PAD = { top: 20, right: 56, bottom: 24, left: 40 };

const time = (day: string) => Date.parse(`${day}T00:00:00Z`);
const label = (day: string) => day.slice(5).split('-').map(Number).join('/');

/** 1系列の折れ線グラフ。マウスか左右キーで1日ごとの値を読める */
export default function LineChart({ title, unit, points, ticks }: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(360);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    if (typeof ResizeObserver === 'undefined' || !boxRef.current) return;
    const observer = new ResizeObserver(([e]) => setWidth(Math.max(240, e.contentRect.width)));
    observer.observe(boxRef.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => setActive(null), [points]);

  const first = time(points[0].day);
  const span = time(points[points.length - 1].day) - first;
  const plotW = width - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const min = ticks[0];
  const max = ticks[ticks.length - 1];
  const x = (day: string) => PAD.left + (span > 0 ? ((time(day) - first) / span) * plotW : plotW / 2);
  const y = (v: number) => PAD.top + plotH - ((v - min) / (max - min)) * plotH;

  const last = points[points.length - 1];
  const shown = active === null ? null : points[active];

  const handlePointer = (e: PointerEvent<SVGSVGElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    let nearest = 0;
    points.forEach((p, i) => {
      if (Math.abs(x(p.day) - px) < Math.abs(x(points[nearest].day) - px)) nearest = i;
    });
    setActive(nearest);
  };
  const handleKey = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    setActive((i) => Math.min(points.length - 1, Math.max(0, (i ?? points.length - 1) + step)));
  };

  return (
    <figure>
      <figcaption className="text-sm font-bold text-slate-700 dark:text-slate-300">
        {title}<span className="font-normal text-slate-500 dark:text-slate-400">（{unit}）</span>
      </figcaption>
      <div ref={boxRef} className="relative">
        <svg
          width="100%"
          height={HEIGHT}
          role="img"
          aria-label={`${title}。${label(last.day)}は${last.value}${unit}`}
          tabIndex={0}
          onPointerMove={handlePointer}
          onPointerLeave={() => setActive(null)}
          onKeyDown={handleKey}
          onFocus={() => setActive((i) => i ?? points.length - 1)}
          onBlur={() => setActive(null)}
          className="block rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} className="stroke-slate-200 dark:stroke-slate-700" />
              <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end" className="fill-slate-500 dark:fill-slate-400 text-[11px] tabular-nums">{t}</text>
            </g>
          ))}
          <text x={x(points[0].day)} y={HEIGHT - 6} textAnchor="middle" className="fill-slate-500 dark:fill-slate-400 text-[11px]">
            {label(points[0].day)}
          </text>
          {span > 0 && (
            <text x={x(last.day)} y={HEIGHT - 6} textAnchor="middle" className="fill-slate-500 dark:fill-slate-400 text-[11px]">
              {label(last.day)}
            </text>
          )}
          {shown && (
            <line x1={x(shown.day)} x2={x(shown.day)} y1={PAD.top} y2={PAD.top + plotH} className="stroke-slate-400 dark:stroke-slate-500" />
          )}
          <polyline
            points={points.map((p) => `${x(p.day)},${y(p.value)}`).join(' ')}
            fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round"
            className="stroke-[#257de0] dark:stroke-[#338ced]"
          />
          {[last, ...(shown && shown !== last ? [shown] : [])].map((p) => (
            <circle key={p.day} cx={x(p.day)} cy={y(p.value)} r={5} strokeWidth={2}
              className="fill-[#257de0] dark:fill-[#338ced] stroke-white dark:stroke-slate-800" />
          ))}
          <text x={x(last.day) + 10} y={y(last.value) + 4} className="fill-slate-900 dark:fill-white text-sm font-bold">{last.value}</text>
        </svg>
        {shown && (
          <div
            className="absolute top-0 pointer-events-none rounded-lg px-2 py-1 text-xs whitespace-nowrap bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 shadow"
            style={x(shown.day) > width / 2 ? { right: width - x(shown.day) + 10 } : { left: x(shown.day) + 10 }}
          >
            <strong className="text-slate-900 dark:text-white">{shown.value}{unit}</strong>
            <span className="ml-2 text-slate-500 dark:text-slate-400">{label(shown.day)}</span>
          </div>
        )}
      </div>
    </figure>
  );
}
