import { Area, AreaChart, CartesianGrid, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatKm } from '../../shared/format';
import type { ProfilePoint } from '../../shared/profile';

function PointDetails({ point }: { point: ProfilePoint }) {
  return (
    <div className="rounded-md border bg-overlay px-2 py-1 font-mono text-xs shadow-md">
      <p>{formatKm(point.distKm)}</p>
      <p>{Math.round(point.altM ?? 0)} m</p>
      {point.slopePct !== null && <p>Pente {Math.round(point.slopePct)} %</p>}
    </div>
  );
}

export function ProfileChart({
  points,
  cursorIndex,
  onCursorChange,
}: {
  points: ProfilePoint[];
  cursorIndex: number | null;
  onCursorChange: (index: number | null) => void;
}) {
  const cursor = cursorIndex === null ? undefined : points[cursorIndex];

  return (
    <ResponsiveContainer className="font-mono text-xs [&_.recharts-surface]:outline-none">
      <AreaChart
        data={points}
        margin={{ top: 6, right: 8, bottom: 0, left: 0 }}
        onMouseMove={(state) => onCursorChange(state.activeTooltipIndex ?? null)}
        onMouseLeave={() => onCursorChange(null)}
      >
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis
          dataKey="distKm"
          type="number"
          domain={[0, 'dataMax']}
          tick={{ fill: 'var(--muted)' }}
          tickLine={false}
          axisLine={false}
          tickFormatter={(value: number) => `${Math.round(value * 10) / 10} km`}
        />
        <YAxis
          dataKey="altM"
          domain={['auto', 'auto']}
          width={60}
          tick={{ fill: 'var(--muted)' }}
          tickLine={false}
          axisLine={false}
          tickFormatter={(value: number) => `${Math.round(value)} m`}
        />
        <Tooltip
          isAnimationActive={false}
          cursor={{ stroke: 'var(--border)' }}
          content={({ active, payload }) => {
            const point = payload?.[0]?.payload as ProfilePoint | undefined;
            return active && point ? <PointDetails point={point} /> : null;
          }}
        />
        <Area
          dataKey="altM"
          type="monotone"
          stroke="var(--accent)"
          fill="var(--accent)"
          fillOpacity={0.25}
          strokeWidth={2}
          isAnimationActive={false}
          dot={false}
          activeDot={false}
        />
        {cursor && cursor.altM !== null && (
          <ReferenceDot x={cursor.distKm} y={cursor.altM} r={4} fill="#f59e0b" stroke="#fff" />
        )}
      </AreaChart>
    </ResponsiveContainer>
  );
}
