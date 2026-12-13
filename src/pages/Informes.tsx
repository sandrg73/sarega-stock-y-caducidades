import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, ArrowRightLeft, Boxes, CalendarClock, ClipboardList, Coins, Download,
  FileBarChart, FileSpreadsheet, FileText, Link2, Package, ShieldAlert, Table2, Truck, Undo2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useToast } from '@/components/ui/use-toast';
import {
  CATALOGO_INFORMES, catalogoInformes, generarInforme, fmtFecha, fmtFechaHora,
} from '@/lib/services/informeService';
import type { CatalogoInformes, FiltrosInforme, InformeGenerado, TipoInforme } from '@/lib/services/informeService';
import { exportarInformeCSV, exportarInformeExcel, exportarInformePDF } from '@/lib/services/informeExport';

const SELECT = 'h-10 w-full rounded-xl border border-input bg-background px-3 text-sm';

const ICONO_GRUPO: Record<string, typeof Package> = {
  Inventario: Boxes,
  Caducidades: CalendarClock,
  Movimientos: ArrowRightLeft,
  'Proveedores y calidad': ShieldAlert,
  Economía: Coins,
};

const ICONO_INFORME: Partial<Record<TipoInforme, typeof Package>> = {
  inventario_general: ClipboardList,
  inventario_establecimiento: ClipboardList,
  inventario_almacen: Boxes,
  stock_lotes: Package,
  caducados: AlertTriangle,
  proximos_caducar: CalendarClock,
  consumo_preferente: AlertTriangle,
  entradas_salidas: ArrowRightLeft,
  historico_movimientos: FileText,
  proveedores: Truck,
  alergenos: ShieldAlert,
  trazabilidad: Link2,
  retirada: Undo2,
  valoracion: Coins,
  perdidas: Coins,
  incidencias: AlertTriangle,
  nutricion: ShieldAlert,
  recetas: ShieldAlert,
};

const NECESITA_LOTE: TipoInforme[] = ['retirada'];
const NECESITA_PERIODO: TipoInforme[] = ['entradas_salidas', 'historico_movimientos', 'perdidas', 'incidencias'];
const USA_DIAS: TipoInforme[] = ['proximos_caducar'];

export default function Informes() {
  const [catalogo, setCatalogo] = useState<CatalogoInformes>();
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [tipo, setTipo] = useState<TipoInforme>('inventario_general');
  const [establecimientoId, setEstablecimientoId] = useState('');
  const [almacenId, setAlmacenId] = useState('');
  const [proveedorId, setProveedorId] = useState('');
  const [materiaPrimaId, setMateriaPrimaId] = useState('');
  const [loteId, setLoteId] = useState('');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [diasAnticipacion, setDiasAnticipacion] = useState('');
  const [soloConStock, setSoloConStock] = useState(false);
  const [generando, setGenerando] = useState(false);
  const [informe, setInforme] = useState<InformeGenerado>();
  const { toast } = useToast();

  const cargar = useCallback(async () => {
    setCargando(true); setError('');
    try { setCatalogo(await catalogoInformes()); }
    catch (e) { setError(e instanceof Error ? e.message : 'No se pudieron cargar los datos para los informes.'); }
    finally { setCargando(false); }
  }, []);
  useEffect(() => { void cargar(); }, [cargar]);

  const almacenesVisibles = useMemo(
    () => (catalogo?.almacenes ?? []).filter(a => !establecimientoId || a.establecimientoId === establecimientoId),
    [catalogo, establecimientoId],
  );

  const filtros = useCallback((): FiltrosInforme => ({
    establecimientoId: establecimientoId || undefined,
    almacenId: almacenId || undefined,
    proveedorId: proveedorId || undefined,
    materiaPrimaId: materiaPrimaId || undefined,
    loteId: loteId || undefined,
    desde: desde || undefined,
    hasta: hasta || undefined,
    diasAnticipacion: diasAnticipacion === '' ? undefined : Math.max(0, Number(diasAnticipacion) || 0),
    soloConStock: soloConStock || undefined,
  }), [establecimientoId, almacenId, proveedorId, materiaPrimaId, loteId, desde, hasta, diasAnticipacion, soloConStock]);

  const generar = useCallback(async () => {
    setGenerando(true); setError('');
    try {
      const generado = await generarInforme(tipo, filtros());
      setInforme(generado);
      toast({ title: 'Informe generado', description: `${generado.titulo} · ${generado.secciones.reduce((s, x) => s + x.filas.length, 0)} filas en ${generado.secciones.length} sección(es).` });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo generar el informe.');
    } finally { setGenerando(false); }
  }, [tipo, filtros, toast]);

  const descargar = useCallback(async (formato: 'pdf' | 'excel' | 'csv') => {
    if (!informe) return;
    try {
      if (formato === 'pdf') await exportarInformePDF(informe);
      else if (formato === 'excel') await exportarInformeExcel(informe);
      else exportarInformeCSV(informe);
      toast({ title: `Informe descargado en ${formato.toUpperCase()}`, description: informe.titulo });
    } catch (e) {
      toast({ title: 'No se pudo descargar el informe', description: e instanceof Error ? e.message : 'Error inesperado.', variant: 'destructive' });
    }
  }, [informe, toast]);

  const grupos = useMemo(() => {
    const mapa = new Map<string, typeof CATALOGO_INFORMES>();
    for (const item of CATALOGO_INFORMES) mapa.set(item.grupo, [...(mapa.get(item.grupo) ?? []), item]);
    return [...mapa.entries()];
  }, []);

  const totalFilas = informe?.secciones.reduce((s, x) => s + x.filas.length, 0) ?? 0;

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-4 rounded-2xl border bg-card p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex items-start gap-3">
          <span className="rounded-xl bg-primary/10 p-2.5 text-primary"><FileBarChart className="size-6" aria-hidden="true" /></span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Informes y exportaciones</h1>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              Genera informes profesionales en PDF, Excel y CSV listos para presentar en una inspección sanitaria.
              Los informes describen los registros existentes; no acreditan por sí mismos el cumplimiento legal. Incluye la valoración nutricional (módulo 21).
            </p>
          </div>
        </div>
        {catalogo && (
          <div className="rounded-xl bg-muted/60 px-4 py-3 text-sm">
            <p className="font-medium">{catalogo.empresa.nombre}</p>
            <p className="text-muted-foreground">{catalogo.establecimientos.length} establecimiento(s) en el ámbito</p>
          </div>
        )}
      </header>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive" role="alert">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {cargando ? (
        <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">Cargando datos…</CardContent></Card>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>1 · Elige el informe</CardTitle>
              <CardDescription>18 informes disponibles, agrupados por ámbito.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              {grupos.map(([grupo, items]) => {
                const IconoGrupo = ICONO_GRUPO[grupo] ?? FileText;
                return (
                  <div key={grupo}>
                    <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                      <IconoGrupo className="size-4 text-primary" aria-hidden="true" /> {grupo}
                    </h3>
                    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                      {items.map(item => {
                        const Icono = ICONO_INFORME[item.tipo] ?? FileText;
                        const activo = tipo === item.tipo;
                        return (
                          <button
                            key={item.tipo}
                            type="button"
                            onClick={() => { setTipo(item.tipo); setInforme(undefined); }}
                            aria-pressed={activo}
                            className={`rounded-xl border p-3 text-left transition-colors ${activo ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'hover:border-primary/40 hover:bg-muted/40'}`}
                          >
                            <span className="flex items-center gap-2 font-medium">
                              <Icono className={`size-4 ${activo ? 'text-primary' : 'text-muted-foreground'}`} aria-hidden="true" />
                              {item.titulo}
                            </span>
                            <span className="mt-1 block text-xs text-muted-foreground">{item.descripcion}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>2 · Filtros</CardTitle>
              <CardDescription>Los filtros se aplican al ámbito actual y quedan reflejados en el documento generado.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="inf-establecimiento">Establecimiento</Label>
                  <select id="inf-establecimiento" className={SELECT} value={establecimientoId} onChange={e => { setEstablecimientoId(e.target.value); setAlmacenId(''); }}>
                    <option value="">Todos los del ámbito</option>
                    {(catalogo?.establecimientos ?? []).map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="inf-almacen">Almacén</Label>
                  <select id="inf-almacen" className={SELECT} value={almacenId} onChange={e => setAlmacenId(e.target.value)}>
                    <option value="">Todos</option>
                    {almacenesVisibles.map(a => <option key={a.id} value={a.id}>{a.nombre} ({a.establecimiento})</option>)}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="inf-proveedor">Proveedor</Label>
                  <select id="inf-proveedor" className={SELECT} value={proveedorId} onChange={e => setProveedorId(e.target.value)}>
                    <option value="">Todos</option>
                    {(catalogo?.proveedores ?? []).map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="inf-producto">Producto</Label>
                  <select id="inf-producto" className={SELECT} value={materiaPrimaId} onChange={e => setMateriaPrimaId(e.target.value)}>
                    <option value="">Todos</option>
                    {(catalogo?.materiasPrimas ?? []).map(m => <option key={m.id} value={m.id}>{m.nombre}</option>)}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="inf-lote">Lote {NECESITA_LOTE.includes(tipo) ? '(obligatorio en Retirada)' : ''}</Label>
                  <select id="inf-lote" className={SELECT} value={loteId} onChange={e => setLoteId(e.target.value)}>
                    <option value="">Todos</option>
                    {(catalogo?.lotes ?? []).map(l => <option key={l.id} value={l.id}>{l.etiqueta}</option>)}
                  </select>
                </div>
                {USA_DIAS.includes(tipo) && (
                  <div className="space-y-1.5">
                    <Label htmlFor="inf-dias">Anticipación (días)</Label>
                    <Input id="inf-dias" type="number" min={0} placeholder={`Semáforo: ${catalogo?.configSemaforo.diasAmarillo ?? 7} días`} value={diasAnticipacion} onChange={e => setDiasAnticipacion(e.target.value)} />
                  </div>
                )}
                {NECESITA_PERIODO.includes(tipo) && (
                  <>
                    <div className="space-y-1.5">
                      <Label htmlFor="inf-desde">Desde</Label>
                      <Input id="inf-desde" type="date" value={desde} onChange={e => setDesde(e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="inf-hasta">Hasta</Label>
                      <Input id="inf-hasta" type="date" value={hasta} onChange={e => setHasta(e.target.value)} />
                    </div>
                  </>
                )}
                <label className="flex items-center gap-2 self-end pb-2 text-sm">
                  <input type="checkbox" className="size-4 rounded border-input" checked={soloConStock} onChange={e => setSoloConStock(e.target.checked)} />
                  Solo lotes con stock
                </label>
              </div>
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <Button onClick={() => void generar()} disabled={generando || (NECESITA_LOTE.includes(tipo) && !loteId)}>
                  <FileBarChart className="mr-2 size-4" aria-hidden="true" />
                  {generando ? 'Generando…' : 'Generar informe'}
                </Button>
                {NECESITA_LOTE.includes(tipo) && !loteId && (
                  <span className="text-sm text-muted-foreground">Selecciona un lote para generar el informe de retirada.</span>
                )}
              </div>
            </CardContent>
          </Card>

          {informe && (
            <Card>
              <CardHeader>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <CardTitle>3 · {informe.titulo}</CardTitle>
                    <CardDescription>
                      Emitido el {fmtFechaHora(informe.generadoEn)} · {informe.secciones.length} sección(es) · {totalFilas} filas
                      {informe.filtrosAplicados.length ? ` · Filtros: ${informe.filtrosAplicados.map(f => `${f.etiqueta}: ${f.valor}`).join(' · ')}` : ' · Sin filtros adicionales'}
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" onClick={() => void descargar('pdf')}><FileText className="mr-2 size-4" aria-hidden="true" /> PDF</Button>
                    <Button variant="outline" onClick={() => void descargar('excel')}><FileSpreadsheet className="mr-2 size-4" aria-hidden="true" /> Excel</Button>
                    <Button variant="outline" onClick={() => void descargar('csv')}><Table2 className="mr-2 size-4" aria-hidden="true" /> CSV</Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-6">
                <p className="text-sm text-muted-foreground">{informe.descripcion}</p>
                {informe.secciones.map((seccion, i) => (
                  <div key={`${seccion.titulo}-${i}`}>
                    <h3 className="mb-2 text-sm font-semibold">{seccion.titulo}</h3>
                    {seccion.filas.length === 0 ? (
                      <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">Sin registros con los filtros aplicados.</p>
                    ) : (
                      <div className="overflow-x-auto rounded-xl border">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              {seccion.columnas.slice(0, 8).map(c => <TableHead key={c.clave}>{c.titulo}</TableHead>)}
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {seccion.filas.slice(0, 25).map((fila, fi) => (
                              <TableRow key={fi}>
                                {seccion.columnas.slice(0, 8).map(c => (
                                  <TableCell key={c.clave} className="max-w-56 truncate" title={String(fila[c.clave] ?? '—')}>
                                    {c.formato === 'fecha' ? fmtFecha(String(fila[c.clave] ?? '')) : c.formato === 'fechaHora' ? fmtFechaHora(String(fila[c.clave] ?? '')) : String(fila[c.clave] ?? '—')}
                                  </TableCell>
                                ))}
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    )}
                    {seccion.filas.length > 25 && (
                      <p className="mt-1 text-xs text-muted-foreground">Vista previa limitada a 25 filas; la exportación incluye las {seccion.filas.length}.</p>
                    )}
                    {seccion.resumen && seccion.resumen.length > 0 && (
                      <dl className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                        {seccion.resumen.map(r => (
                          <div key={r.etiqueta} className="rounded-xl bg-muted/60 px-3 py-2">
                            <dt className="text-xs text-muted-foreground">{r.etiqueta}</dt>
                            <dd className="font-medium">{r.valor}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  </div>
                ))}
                <div className="rounded-xl border border-dashed p-4 text-xs text-muted-foreground">
                  <p className="flex items-start gap-2">
                    <Download className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    <span>
                      El PDF incluye logotipo e identificación de la empresa, fecha de emisión, filtros aplicados, numeración de páginas y espacio para la firma del responsable.
                      {informe.notas.map(n => ` ${n}`).join('')}
                    </span>
                  </p>
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
