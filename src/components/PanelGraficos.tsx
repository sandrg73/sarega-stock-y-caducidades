import { useMemo, useState } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { seriesPanel, type PanelDatos } from '@/lib/services/dashboardService';

const etiqueta = (fecha: string) => fecha.slice(5).split('-').reverse().join('/');
const formato = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 3 });

export function PanelGraficos({ datos }: { datos: PanelDatos }) {
  const [seleccion, setSeleccion] = useState('');
  const unidades = [...new Set([...datos.lotes.map(l => l.unidad), ...datos.movimientos.map(m => m.unidad)])].filter(Boolean).sort();
  const unidad = unidades.includes(seleccion) ? seleccion : unidades[0] ?? '';
  const series = useMemo(() => seriesPanel(datos, unidad), [datos, unidad]);
  const stockColor = 'hsl(var(--primary))';
  const items = [
    { titulo: 'Evolución del stock', nota: `Últimos 30 días · ${series.conciliados} lotes con historial conciliado · ${series.sinConciliar} excluidos`, vacio: !series.conciliados, clave: 'stock', nombre: `Existencia física (${unidad})`, color: stockColor },
    { titulo: 'Próximos vencimientos', nota: 'Lotes con existencias · próximos 30 días', vacio: !series.vencimientos.some(d => d.caducidad || d.preferente), clave: 'vencimiento', nombre: 'Caducidad', color: '#b45309' },
    { titulo: 'Consumos registrados', nota: unidad ? `Salidas en ${unidad} · últimos 30 días` : 'Últimos 30 días', vacio: !series.historico.some(d => d.consumo), clave: 'consumo', nombre: `Consumo (${unidad})`, color: '#0369a1' },
    { titulo: 'Pérdidas económicas', nota: `Mermas y retiradas valoradas · últimos 30 días${series.perdidasSinCoste ? ` · ${series.perdidasSinCoste} sin coste` : ''}`, vacio: !series.perdidasValoradas, clave: 'perdidas', nombre: 'Pérdida (€)', color: '#be123c' },
  ];
  return <section className="space-y-4" aria-labelledby="panel-graficos">
    <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 id="panel-graficos" className="text-xl font-semibold">Evolución del inventario</h2><p className="text-sm text-muted-foreground">Existencias y movimientos registrados, sin estimaciones de costes ausentes.</p></div>
      {!!unidades.length && <label className="flex items-center gap-2 text-sm">Unidad para stock y consumo<select className="rounded-xl border bg-background px-3 py-2" value={unidad} onChange={e => setSeleccion(e.target.value)}>{unidades.map(u => <option key={u}>{u}</option>)}</select></label>}
    </div>
    <div className="grid gap-4 lg:grid-cols-2">{items.map(item => <article key={item.clave} className="min-w-0 rounded-2xl border bg-card p-4 sm:p-5">
      <h3 className="font-semibold">{item.titulo}</h3><p className="mb-3 text-xs text-muted-foreground">{item.nota}</p>
      {item.vacio ? <p className="grid h-48 place-items-center rounded-xl bg-muted/40 p-3 text-center text-sm text-muted-foreground">No hay datos registrados para esta serie.</p> : <div className="h-56 w-full" role="img" aria-label={`${item.titulo}. ${item.nota}`}>
        <ResponsiveContainer width="100%" height="100%">
          {item.clave === 'stock' ? <AreaChart data={series.historico} margin={{ left: 0, right: 12, top: 8 }}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" /><XAxis dataKey="fecha" tickFormatter={etiqueta} minTickGap={24} fontSize={11} /><YAxis width={48} fontSize={11} /><Tooltip labelFormatter={etiqueta} formatter={(v: number) => formato.format(v)} /><Area dataKey="stock" name={item.nombre} stroke={item.color} fill={item.color} fillOpacity={0.15} strokeWidth={2} isAnimationActive={false} /></AreaChart> :
          <BarChart data={item.clave === 'vencimiento' ? series.vencimientos : series.historico} margin={{ left: 0, right: 12, top: 8 }}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" /><XAxis dataKey="fecha" tickFormatter={etiqueta} minTickGap={24} fontSize={11} /><YAxis width={48} fontSize={11} allowDecimals={item.clave !== 'vencimiento'} /><Tooltip labelFormatter={etiqueta} formatter={(v: number) => formato.format(v)} />{item.clave === 'vencimiento' && <Legend wrapperStyle={{ fontSize: 12 }} />}<Bar dataKey={item.clave === 'vencimiento' ? 'caducidad' : item.clave} name={item.nombre} fill={item.color} radius={[4,4,0,0]} isAnimationActive={false} />{item.clave === 'vencimiento' && <Bar dataKey="preferente" name="Consumo preferente" fill="#0369a1" radius={[4,4,0,0]} isAnimationActive={false} />}</BarChart>}
        </ResponsiveContainer>
      </div>}
    </article>)}</div>
  </section>;
}
