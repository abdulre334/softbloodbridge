import { Bar, BarChart as Chart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { number } from '../lib/format.ts';
import { t } from '../lib/i18n.ts';

/** Quiet bars, with the current one in red. The same numbers are available to screen readers as a table. */
export default function BarChart({ data, name, height = 240, current }: { data: { label: string; value: number }[]; name: string; height?: number; current?: boolean }) {
  return (
    <figure>
      <div aria-hidden dir="ltr">
        <ResponsiveContainer width="100%" height={height}>
          <Chart data={data} margin={{ top: 22, right: 0, left: current ? 0 : -18, bottom: 0 }} accessibilityLayer={false}>
            <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 13 }} interval="preserveStartEnd" />
            {!current && <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 13 }} />}
            <Tooltip cursor={{ fill: 'var(--sunken)', radius: 12 }} isAnimationActive={false} content={({ active, payload, label }) => active && payload?.length ? <div className="rounded-2xl bg-[#0e1f33] px-4 py-2.5 text-sm text-white shadow-lg"><p className="text-white/70">{label}</p><p className="figure text-[18px]">{number(Number(payload[0]!.value))} {t(name).toLowerCase()}</p></div> : null} />
            <Bar dataKey="value" radius={[10, 10, 10, 10]} maxBarSize={46} isAnimationActive={false} label={current ? { position: 'top', fill: 'var(--ink)', fontSize: 13, fontWeight: 600 } : undefined}>{data.map((d, i) => <Cell key={d.label} fill={!current || i === data.length - 1 ? 'var(--red)' : 'var(--chart)'} />)}</Bar>
          </Chart>
        </ResponsiveContainer>
      </div>
      <table className="sr-only"><caption>{t(name)}</caption><tbody>{data.map((d) => <tr key={d.label}><th scope="row">{d.label}</th><td>{d.value}</td></tr>)}</tbody></table>
    </figure>
  );
}
