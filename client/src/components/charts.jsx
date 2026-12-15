import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Line, ComposedChart, Cell, LineChart, Legend,
} from 'recharts';
import { brl, compact, NAVY, SERIES } from '../lib';

const axis = { stroke: '#cfd6e0', tick: { fill: '#666666', fontSize: 11.5 }, tickLine: false };

function Tip({ active, payload, label, fmt = brl, extra }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="tt">
      <div className="tt-t">{payload[0]?.payload?.fullName || label}</div>
      {payload.filter((p) => p.value !== null && p.value !== undefined).map((p) => (
        <div className="tt-r" key={p.dataKey}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span className="dot" style={{ background: p.color || p.fill }} />{p.name}
          </span>
          <b className="num">{fmt(p.value)}</b>
        </div>
      ))}
      {extra && extra(payload[0].payload)}
    </div>
  );
}

/** Barras horizontais de uma série (ranking). */
export function BarList({ data, nameKey = 'name', valueKey = 'total', height, onClick, color = NAVY, colorFn, maxLabel = 34 }) {
  const rows = (data || []).map((d) => ({ ...d, fullName: d[nameKey], label: String(d[nameKey] ?? '—').length > maxLabel ? `${String(d[nameKey]).slice(0, maxLabel - 1)}…` : d[nameKey] }));
  const h = height || Math.max(140, rows.length * 30 + 30);
  return (
    <ResponsiveContainer width="100%" height={h}>
      <BarChart data={rows} layout="vertical" margin={{ left: 4, right: 24, top: 4, bottom: 4 }} barCategoryGap={6}>
        <CartesianGrid horizontal={false} stroke="#e7e7e7" />
        <XAxis type="number" {...axis} tickFormatter={compact} />
        <YAxis type="category" dataKey="label" {...axis} width={210} interval={0} />
        <Tooltip content={<Tip />} cursor={{ fill: 'rgba(37,125,224,.06)' }} />
        <Bar dataKey={valueKey} name="R$ custo" fill={color} radius={[0, 4, 4, 0]} maxBarSize={18} onClick={onClick ? (d) => onClick(d) : undefined} style={onClick ? { cursor: 'pointer' } : undefined}>
          {colorFn && rows.map((r, i) => <Cell key={i} fill={colorFn(r)} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Realizado (barras) × orçado (linha) no mesmo eixo em R$. Projeções em barras tracejadas. */
export function MonthlyChart({ data, height = 280, showBudget = true, realKey = 'total', projKey }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ left: 0, right: 12, top: 8, bottom: 0 }}>
        <defs>
          <pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="6" height="6" fill="#eef1f5" />
            <line x1="0" y1="0" x2="0" y2="6" stroke="#8a929e" strokeWidth="2" />
          </pattern>
        </defs>
        <CartesianGrid vertical={false} stroke="#e7e7e7" />
        <XAxis dataKey="label" {...axis} />
        <YAxis {...axis} tickFormatter={compact} width={62} />
        <Tooltip content={<Tip />} cursor={{ fill: 'rgba(37,125,224,.06)' }} />
        <Legend iconType="circle" wrapperStyle={{ fontSize: 12, color: '#666' }} />
        <Bar dataKey={realKey} name="Realizado" stackId="a" fill={NAVY} maxBarSize={34} radius={projKey ? [0, 0, 0, 0] : [4, 4, 0, 0]} />
        {projKey && <Bar dataKey={projKey} name="Projeção (estimativa)" stackId="a" fill="url(#hatch)" stroke="#8a929e" strokeDasharray="3 2" maxBarSize={34} radius={[4, 4, 0, 0]} />}
        {showBudget && <Line dataKey="budget" name="Orçado" stroke="#f47230" strokeWidth={2} dot={{ r: 4, strokeWidth: 2, fill: '#fff' }} type="linear" connectNulls />}
      </ComposedChart>
    </ResponsiveContainer>
  );
}

/** Linhas de várias séries (cores fixas por entidade). */
export function MultiLine({ data, series, height = 280, fmt = brl, xKey = 'label' }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ left: 0, right: 12, top: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="#e7e7e7" />
        <XAxis dataKey={xKey} {...axis} />
        <YAxis {...axis} tickFormatter={fmt === brl ? compact : (v) => v} width={62} />
        <Tooltip content={<Tip fmt={fmt} />} />
        <Legend iconType="circle" wrapperStyle={{ fontSize: 12, color: '#666' }} />
        {series.map((s, i) => (
          <Line key={s.key} dataKey={s.key} name={s.name} stroke={s.color || SERIES[i % SERIES.length]} strokeWidth={2} dot={{ r: 4, strokeWidth: 2, fill: '#fff' }} activeDot={{ r: 5 }} connectNulls />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}

/** Colunas simples verticais (uma série) — ex.: total por hotel com cor por entidade. */
export function Columns({ data, nameKey = 'name', valueKey = 'total', colorFn, height = 260, fmt = brl, onClick }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data.map((d) => ({ ...d, fullName: d[nameKey] }))} margin={{ left: 0, right: 12, top: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="#e7e7e7" />
        <XAxis dataKey={nameKey} {...axis} interval={0} />
        <YAxis {...axis} tickFormatter={compact} width={62} />
        <Tooltip content={<Tip fmt={fmt} />} cursor={{ fill: 'rgba(37,125,224,.06)' }} />
        <Bar dataKey={valueKey} name="R$ custo" maxBarSize={56} radius={[4, 4, 0, 0]} onClick={onClick} style={onClick ? { cursor: 'pointer' } : undefined}>
          {data.map((r, i) => <Cell key={i} fill={colorFn ? colorFn(r) : NAVY} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

export function PriceLine({ data, height = 240 }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ left: 0, right: 12, top: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="#e7e7e7" />
        <XAxis dataKey="label" {...axis} />
        <YAxis {...axis} tickFormatter={(v) => brl(v).replace('R$', '').trim()} width={70} domain={['auto', 'auto']} />
        <Tooltip content={<Tip />} />
        <Line dataKey="preco" name="Preço médio unitário" stroke={NAVY} strokeWidth={2} dot={{ r: 4, strokeWidth: 2, fill: '#fff' }} />
      </LineChart>
    </ResponsiveContainer>
  );
}
