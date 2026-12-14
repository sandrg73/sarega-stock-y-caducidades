import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, Building2, ChefHat, Download, FileText, Link2, Package, Search, ShieldAlert, Truck, User, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { exportToCSV } from '@/lib/services/csvExport';
import { trazabilidadService } from '@/lib/services/trazabilidadService';
import type { AlcanceRetirada, CadenaLote, InformeTrazabilidad, NodoTrazabilidad, ResultadoBusqueda } from '@/lib/services/trazabilidadService';
import { etiquetaMovimiento, fechaMovimiento } from '@/lib/services/movimientoService';
import { useToast } from '@/components/ui/use-toast';

const numero = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 9 });
const moneda = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
const fechaHora = (iso: string) => new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const fechaCorta = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' });
const textoCSV = (s: string) => (/^\s*[=+@-]|^[\t\n\r]/.test(s) ? `'${s.replace(/\r\n?/g, '\n')}` : s.replace(/\r\n?/g, '\n'));

const ICONO_NODO: Record<NodoTrazabilidad['tipo'], typeof Package> = {
  proveedor: Truck,
  documento: FileText,
  recepcion: Package,
  materiaPrima: Package,
  lote: Package,
  movimiento: ArrowRight,
  elaboracion: ChefHat,
  productoTerminado: Package,
  destino: Users,
  pedidoVenta: FileText,
  albaranVenta: Truck,
  facturaVenta: FileText,
};

const COLOR_NODO: Record<NodoTrazabilidad['tipo'], string> = {
  proveedor: 'bg-sky-100 text-sky-900',
  documento: 'bg-amber-100 text-amber-900',
  recepcion: 'bg-emerald-100 text-emerald-900',
  materiaPrima: 'bg-teal-100 text-teal-900',
  lote: 'bg-violet-100 text-violet-900',
  movimiento: 'bg-muted text-muted-foreground',
  elaboracion: 'bg-orange-100 text-orange-900',
  productoTerminado: 'bg-pink-100 text-pink-900',
  destino: 'bg-emerald-100 text-emerald-900',
  pedidoVenta: 'bg-blue-100 text-blue-900',
  albaranVenta: 'bg-indigo-100 text-indigo-900',
  facturaVenta: 'bg-emerald-100 text-emerald-900',
};

export default function Trazabilidad() {
  const [resultados, setResultados] = useState<ResultadoBusqueda[]>([]);
  const [busqueda, setBusqueda] = useState('');
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [cadena, setCadena] = useState<CadenaLote>();
  const [informe, setInforme] = useState<InformeTrazabilidad>();
  const [simulacion, setSimulacion] = useState<AlcanceRetirada>();
  const [loteSimulacion, setLoteSimulacion] = useState('');
  const [retiradaAbierta, setRetiradaAbierta] = useState(false);
  const [motivoRetirada, setMotivoRetirada] = useState('');
  const [responsableRetirada, setResponsableRetirada] = useState('');
  const [ejecutandoRetirada, setEjecutandoRetirada] = useState(false);
  const [errorRetirada, setErrorRetirada] = useState('');
  const { toast } = useToast();

  const cargar = useCallback(async (termino: string) => {
    setCargando(true); setError('');
    try {
      const [res, inf] = await Promise.all([trazabilidadService.buscar(termino), trazabilidadService.informe()]);
      setResultados(res); setInforme(inf);
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo cargar la trazabilidad.'); }
    finally { setCargando(false); }
  }, []);
  useEffect(() => { void cargar(''); }, [cargar]);

  const buscar = useCallback(async () => { await cargar(busqueda); }, [cargar, busqueda]);

  const verCadena = useCallback(async (loteId: string) => {
    try { setCadena(await trazabilidadService.cadenaDeLote(loteId)); }
    catch (e) { toast({ title: 'No se pudo abrir la cadena', description: e instanceof Error ? e.message : 'Error inesperado.', variant: 'destructive' }); }
  }, [toast]);

  const simular = useCallback(async () => {
    if (!loteSimulacion) return;
    try { setSimulacion(await trazabilidadService.simularRetirada(loteSimulacion)); }
    catch (e) { toast({ title: 'No se pudo simular la retirada', description: e instanceof Error ? e.message : 'Error inesperado.', variant: 'destructive' }); }
  }, [loteSimulacion, toast]);

  const ejecutarRetirada = useCallback(async () => {
    if (!simulacion || ejecutandoRetirada) return;
    setEjecutandoRetirada(true); setErrorRetirada('');
    try {
      const resultado = await trazabilidadService.ejecutarRetirada(simulacion.loteOrigen.id, {
        motivo: motivoRetirada, responsable: responsableRetirada,
      });
      toast({
        title: 'Retirada ejecutada',
        description: `${resultado.lotesRetirados.length} lote(s) retirado(s), ${resultado.productosRetirados.length} producto(s) retirado(s). Queda registrado en movimientos y auditoría.`,
      });
      setRetiradaAbierta(false);
      setMotivoRetirada(''); setResponsableRetirada('');
      setSimulacion(await trazabilidadService.simularRetirada(simulacion.loteOrigen.id));
      await cargar(busqueda);
    } catch (e) {
      setErrorRetirada(e instanceof Error ? e.message : 'No se pudo ejecutar la retirada.');
    } finally { setEjecutandoRetirada(false); }
  }, [simulacion, ejecutandoRetirada, motivoRetirada, responsableRetirada, toast, cargar, busqueda]);

  const exportarInforme = useCallback(() => {
    if (!informe) return;
    const filas: string[][] = [
      ['Informe de trazabilidad sanitaria', '', '', '', '', '', ''],
      ['Generado', informe.generadoEn, '', '', '', '', ''],
      ['', '', '', '', '', '', ''],
      ['Cobertura de la cadena', '', '', '', '', '', ''],
      ['Lotes totales', String(informe.totalLotes), '', '', '', '', ''],
      ['Con proveedor', String(informe.conProveedor), '', '', '', '', ''],
      ['Con documento (factura/albarán)', String(informe.conDocumento), '', '', '', '', ''],
      ['Con recepción', String(informe.conRecepcion), '', '', '', '', ''],
      ['Con movimientos', String(informe.conMovimientos), '', '', '', '', ''],
      ['En elaboraciones', String(informe.enElaboraciones), '', '', '', '', ''],
      ['Con destino a cliente', String(informe.vendidos), '', '', '', '', ''],
      ['', '', '', '', '', '', ''],
      ['Registros huérfanos o relaciones rotas', '', '', '', '', '', ''],
      ['Lote', 'Problema', '', '', '', '', ''],
      ...informe.huerfanos.map(h => [h.lote, h.problema, '', '', '', '', '']),
      ['', '', '', '', '', '', ''],
      ['Por proveedor', 'Lotes', 'Unidades en stock', '', '', '', ''],
      ...informe.porProveedor.map(p => [p.proveedor, String(p.lotes), String(p.unidades), '', '', '', '']),
      ['', '', '', '', '', '', ''],
      ['Por establecimiento', 'Lotes', 'Unidades en stock', '', '', '', ''],
      ...informe.porEstablecimiento.map(p => [p.establecimiento, String(p.lotes), String(p.unidades), '', '', '', '']),
      ['', '', '', '', '', '', ''],
      ['Por destino', 'Cantidad', 'Unidad', '', '', '', ''],
      ...informe.porDestino.map(p => [p.destino, String(p.cantidad), p.unidad, '', '', '', '']),
    ];
    exportToCSV(filas.map(f => f.map(textoCSV)), 'informe-trazabilidad.csv');
    toast({ title: 'Informe exportado', description: 'Se ha descargado el informe de trazabilidad en CSV.' });
  }, [informe, toast]);

  const exportarCadena = useCallback(() => {
    if (!cadena) return;
    const filas: string[][] = [
      ['Cadena de trazabilidad del lote', cadena.lote.numeroLote, '', '', '', ''],
      ['Producto', cadena.materiaPrima?.nombre ?? '', '', '', '', ''],
      ['Proveedor', cadena.proveedor?.nombre ?? '', '', '', '', ''],
      ['Documento', cadena.documento ? `${cadena.documento.tipo} ${cadena.documento.numero}` : '', '', '', '', ''],
      ['Recepción', cadena.recepcion ? `${cadena.recepcion.loteInterno} · Lote fabricante ${cadena.recepcion.numeroLoteFabricante}` : '', '', '', '', ''],
      ['Establecimiento', cadena.establecimiento?.nombre ?? '', '', '', '', ''],
      ['', '', '', '', '', ''],
      ['Eslabón', 'Título', 'Detalle', 'Fecha', 'Cantidad', 'Unidad'],
      ...cadena.nodos.map(n => [n.tipo, n.titulo, n.detalle, n.fecha ?? '', n.cantidad !== undefined ? String(n.cantidad) : '', n.unidad ?? '']),
      ['', '', '', '', '', ''],
      ['Movimientos', 'Fecha', 'Tipo', 'Cantidad', 'Motivo', 'Destino'],
      ...cadena.movimientos.map(m => [cadena.lote.numeroLote, fechaMovimiento(m), etiquetaMovimiento(m), String(m.cantidad), m.motivo ?? '', m.destino ?? '']),
    ];
    exportToCSV(filas.map(f => f.map(textoCSV)), `trazabilidad-lote-${cadena.lote.numeroLote}.csv`);
    toast({ title: 'Cadena exportada', description: 'Se ha descargado la cadena de trazabilidad del lote.' });
  }, [cadena, toast]);

  const cobertura = useMemo(() => {
    if (!informe || informe.totalLotes === 0) return null;
    const pct = (n: number) => Math.round((n / informe.totalLotes) * 100);
    return [
      { etiqueta: 'Con proveedor', valor: informe.conProveedor, pct: pct(informe.conProveedor) },
      { etiqueta: 'Con documento', valor: informe.conDocumento, pct: pct(informe.conDocumento) },
      { etiqueta: 'Con recepción', valor: informe.conRecepcion, pct: pct(informe.conRecepcion) },
      { etiqueta: 'Con movimientos', valor: informe.conMovimientos, pct: pct(informe.conMovimientos) },
      { etiqueta: 'En elaboraciones', valor: informe.enElaboraciones, pct: pct(informe.enElaboraciones) },
    ];
  }, [informe]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Trazabilidad sanitaria</h1>
          <p className="text-sm text-muted-foreground">Cadena completa: proveedor → factura/albarán → recepción → materia prima → lote → vencimiento → almacén → movimientos → elaboración/consumo → producto terminado → cliente o destino.</p>
        </div>
        <Button variant="outline" onClick={exportarInforme} disabled={!informe} className="rounded-xl">
          <Download className="mr-2 h-4 w-4" /> Informe de trazabilidad
        </Button>
      </div>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>}

      <Card className="rounded-2xl">
        <CardHeader><CardTitle className="flex items-center gap-2"><Search className="h-5 w-5" /> Buscador general de trazabilidad</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Input value={busqueda} onChange={e => setBusqueda(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void buscar(); }} placeholder="Lote, producto, proveedor, factura, albarán, fecha, cliente o establecimiento…" className="h-10 flex-1 rounded-xl" />
            <Button onClick={() => void buscar()} className="rounded-xl"><Search className="mr-2 h-4 w-4" /> Buscar</Button>
            <Button variant="outline" onClick={() => { setBusqueda(''); void cargar(''); }} className="rounded-xl">Ver todos</Button>
          </div>
          <p className="text-xs text-muted-foreground">La búsqueda recorre toda la cadena: número de lote (interno y de fabricante), producto, proveedor, documento, fechas de entrada y vencimiento, establecimiento, cliente/destino, producto terminado y documentos de venta (pedido, albarán y factura).</p>
          {cargando ? <p className="text-sm text-muted-foreground">Cargando trazabilidad…</p> : (
            <div className="overflow-x-auto rounded-xl border">
              <Table>
                <TableHeader><TableRow>
                  <TableHead>Lote</TableHead><TableHead>Producto</TableHead><TableHead>Proveedor</TableHead><TableHead>Documento</TableHead><TableHead>Establecimiento</TableHead><TableHead>Entrada</TableHead><TableHead>Vencimiento</TableHead><TableHead>Estado</TableHead><TableHead>Coincide por</TableHead><TableHead className="text-right">Acciones</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {resultados.map(r => (
                    <TableRow key={r.lote.id}>
                      <TableCell className="font-medium">{r.lote.numeroLote}</TableCell>
                      <TableCell>{r.producto}</TableCell>
                      <TableCell>{r.proveedor}</TableCell>
                      <TableCell>{r.documento}</TableCell>
                      <TableCell>{r.establecimiento}</TableCell>
                      <TableCell>{fechaCorta(r.fechaEntrada)}</TableCell>
                      <TableCell>{fechaCorta(r.fechaCaducidad)}</TableCell>
                      <TableCell><span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium">{r.estado}</span></TableCell>
                      <TableCell>{r.coincidencias.length ? r.coincidencias.join(', ') : '—'}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button size="sm" variant="outline" className="rounded-lg" onClick={() => void verCadena(r.lote.id)}><Link2 className="mr-1 h-3.5 w-3.5" /> Cadena</Button>
                          <Button size="sm" variant="outline" className="rounded-lg" onClick={() => { setLoteSimulacion(r.lote.id); void trazabilidadService.simularRetirada(r.lote.id).then(setSimulacion).catch(() => undefined); }}><ShieldAlert className="mr-1 h-3.5 w-3.5" /> Retirada</Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                  {!resultados.length && <TableRow><TableCell colSpan={10} className="py-8 text-center text-muted-foreground">Sin resultados para la búsqueda.</TableCell></TableRow>}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {cadena && (
        <Card className="rounded-2xl">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2"><Link2 className="h-5 w-5" /> Cadena del lote {cadena.lote.numeroLote}</CardTitle>
              <Button variant="outline" size="sm" className="rounded-xl" onClick={exportarCadena}><Download className="mr-2 h-4 w-4" /> Exportar cadena</Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl bg-muted/50 p-3"><p className="text-xs text-muted-foreground">Proveedor</p><p className="font-medium">{cadena.proveedor?.nombre ?? 'Sin proveedor'}</p></div>
              <div className="rounded-xl bg-muted/50 p-3"><p className="text-xs text-muted-foreground">Documento</p><p className="font-medium">{cadena.documento ? `${cadena.documento.tipo === 'factura' ? 'Factura' : 'Albarán'} ${cadena.documento.numero}` : 'Sin documento'}</p></div>
              <div className="rounded-xl bg-muted/50 p-3"><p className="text-xs text-muted-foreground">Recepción</p><p className="font-medium">{cadena.recepcion ? `${cadena.recepcion.loteInterno} · Fab. ${cadena.recepcion.numeroLoteFabricante}` : 'Sin recepción'}</p></div>
              <div className="rounded-xl bg-muted/50 p-3"><p className="text-xs text-muted-foreground">Establecimiento</p><p className="font-medium">{cadena.establecimiento?.nombre ?? 'Sin establecimiento'}</p></div>
            </div>

            {cadena.huerfanos.length > 0 && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div><p className="font-medium">Relaciones rotas detectadas</p><ul className="list-disc pl-5">{cadena.huerfanos.map((h, i) => <li key={i}>{h}</li>)}</ul></div>
              </div>
            )}

            <div className="space-y-2">
              {cadena.nodos.map((n, i) => {
                const Icono = ICONO_NODO[n.tipo];
                return (
                  <div key={`${n.tipo}-${n.id}-${i}`} className="flex items-start gap-3">
                    <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${COLOR_NODO[n.tipo]}`}><Icono className="h-4 w-4" /></div>
                    <div className="min-w-0 flex-1 rounded-xl border bg-background px-3 py-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-medium">{n.titulo}</p>
                        <p className="text-xs text-muted-foreground">{n.fecha ? fechaHora(n.fecha) : ''}{n.cantidad !== undefined ? ` · ${numero.format(n.cantidad)} ${n.unidad ?? ''}` : ''}{n.estado ? ` · ${n.estado}` : ''}</p>
                      </div>
                      {n.detalle && <p className="text-xs text-muted-foreground">{n.detalle}</p>}
                    </div>
                  </div>
                );
              })}
              {!cadena.nodos.length && <p className="text-sm text-muted-foreground">Este lote no tiene eslabones registrados.</p>}
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div>
                <h3 className="mb-2 text-sm font-semibold">Movimientos del lote ({cadena.movimientos.length})</h3>
                <div className="overflow-x-auto rounded-xl border">
                  <Table>
                    <TableHeader><TableRow><TableHead>Fecha</TableHead><TableHead>Tipo</TableHead><TableHead>Cantidad</TableHead><TableHead>Destino</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {cadena.movimientos.map(m => (
                        <TableRow key={m.id}><TableCell>{fechaHora(fechaMovimiento(m))}</TableCell><TableCell>{etiquetaMovimiento(m)}</TableCell><TableCell>{numero.format(m.cantidad)} {m.unidad}</TableCell><TableCell>{m.destino ?? '—'}</TableCell></TableRow>
                      ))}
                      {!cadena.movimientos.length && <TableRow><TableCell colSpan={4} className="py-6 text-center text-muted-foreground">Sin movimientos registrados.</TableCell></TableRow>}
                    </TableBody>
                  </Table>
                </div>
              </div>
              <div>
                <h3 className="mb-2 text-sm font-semibold">Documentos y destinos relacionados</h3>
                <div className="space-y-2 text-sm">
                  {cadena.documento && <p className="flex items-center gap-2 rounded-xl bg-muted/50 px-3 py-2"><FileText className="h-4 w-4" /> {cadena.documento.tipo === 'factura' ? 'Factura' : 'Albarán'} {cadena.documento.numero} · {fechaCorta(cadena.documento.fecha)}</p>}
                  {cadena.recepcion && <p className="flex items-center gap-2 rounded-xl bg-muted/50 px-3 py-2"><Package className="h-4 w-4" /> Recepción {cadena.recepcion.loteInterno} · Lote fabricante {cadena.recepcion.numeroLoteFabricante} · {cadena.recepcion.resultadoControl}</p>}
                  {cadena.destinos.map((d, i) => <p key={i} className="flex items-center gap-2 rounded-xl bg-muted/50 px-3 py-2"><Users className="h-4 w-4" /> {d.texto} · {numero.format(d.cantidad)} {d.unidad}{d.fecha ? ` · ${fechaHora(d.fecha)}` : ''}</p>)}
                  {!cadena.documento && !cadena.recepcion && !cadena.destinos.length && <p className="text-muted-foreground">Sin documentos ni destinos relacionados.</p>}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="rounded-2xl">
        <CardHeader><CardTitle className="flex items-center gap-2"><ShieldAlert className="h-5 w-5" /> Simulación de retirada de productos</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">Selecciona un lote para calcular, sin modificar ningún registro, todo lo que habría que retirar: lotes derivados por traslado, elaboraciones y productos terminados afectados, clientes alcanzados y stock en riesgo.</p>
          <div className="flex flex-wrap gap-2">
            <select value={loteSimulacion} onChange={e => setLoteSimulacion(e.target.value)} className="h-10 flex-1 rounded-xl border border-input bg-background px-3 text-sm">
              <option value="">Selecciona un lote…</option>
              {resultados.map(r => <option key={r.lote.id} value={r.lote.id}>{r.lote.numeroLote} · {r.producto} · {r.establecimiento}</option>)}
            </select>
            <Button onClick={() => void simular()} disabled={!loteSimulacion} className="rounded-xl"><ShieldAlert className="mr-2 h-4 w-4" /> Simular retirada</Button>
          </div>

          {simulacion && (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl bg-red-50 p-3 text-red-900"><p className="text-xs">Lotes afectados</p><p className="text-lg font-bold">{simulacion.lotesAfectados.length}</p></div>
                <div className="rounded-xl bg-red-50 p-3 text-red-900"><p className="text-xs">Elaboraciones</p><p className="text-lg font-bold">{simulacion.elaboraciones.length}</p></div>
                <div className="rounded-xl bg-red-50 p-3 text-red-900"><p className="text-xs">Productos terminados</p><p className="text-lg font-bold">{simulacion.productosTerminados.length}</p></div>
                <div className="rounded-xl bg-red-50 p-3 text-red-900"><p className="text-xs">Valor en riesgo</p><p className="text-lg font-bold">{moneda.format(simulacion.valorEnRiesgo)}</p></div>
              </div>
              {simulacion.sinCoste > 0 && <p className="text-xs text-muted-foreground">{simulacion.sinCoste} lote(s) afectado(s) sin coste unitario: no computan en el valor en riesgo.</p>}

              <div className="grid gap-4 lg:grid-cols-2">
                <div>
                  <h3 className="mb-2 text-sm font-semibold">Stock en riesgo por lote</h3>
                  <div className="overflow-x-auto rounded-xl border">
                    <Table>
                      <TableHeader><TableRow><TableHead>Lote</TableHead><TableHead>Producto</TableHead><TableHead>Cantidad</TableHead><TableHead>Establecimiento</TableHead></TableRow></TableHeader>
                      <TableBody>
                        {simulacion.stockEnRiesgo.map(s => <TableRow key={s.loteId}><TableCell className="font-medium">{s.numeroLote}</TableCell><TableCell>{s.producto}</TableCell><TableCell>{numero.format(s.cantidad)} {s.unidad}</TableCell><TableCell>{s.establecimiento}</TableCell></TableRow>)}
                        {!simulacion.stockEnRiesgo.length && <TableRow><TableCell colSpan={4} className="py-6 text-center text-muted-foreground">Sin stock en riesgo.</TableCell></TableRow>}
                      </TableBody>
                    </Table>
                  </div>
                </div>
                <div>
                  <h3 className="mb-2 text-sm font-semibold">Productos terminados en riesgo</h3>
                  <div className="overflow-x-auto rounded-xl border">
                    <Table>
                      <TableHeader><TableRow><TableHead>Producto</TableHead><TableHead>Lote</TableHead><TableHead>Cantidad</TableHead></TableRow></TableHeader>
                      <TableBody>
                        {simulacion.stockProductoTerminado.map(s => <TableRow key={s.productoId}><TableCell>{s.nombre}</TableCell><TableCell>{s.numeroLote}</TableCell><TableCell>{numero.format(s.cantidad)} {s.unidad}</TableCell></TableRow>)}
                        {!simulacion.stockProductoTerminado.length && <TableRow><TableCell colSpan={3} className="py-6 text-center text-muted-foreground">Sin productos terminados en stock.</TableCell></TableRow>}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              </div>

              <div>
                <h3 className="mb-2 text-sm font-semibold">Clientes / destinos alcanzados ({simulacion.clientes.length})</h3>
                <div className="flex flex-wrap gap-2">
                  {simulacion.clientes.map((c, i) => <span key={i} className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-xs font-medium text-emerald-900"><User className="h-3 w-3" /> {c.cliente} · {numero.format(c.cantidad)} {c.unidad}</span>)}
                  {!simulacion.clientes.length && <p className="text-sm text-muted-foreground">Ningún cliente o destino alcanzado.</p>}
                </div>
              </div>

              <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                <p className="font-medium">Procedimiento de retirada sugerido</p>
                <ol className="mt-1 list-decimal pl-5">
                  <li>Bloquear sanitariamente el lote {simulacion.loteOrigen.numeroLote} y sus derivados ({simulacion.lotesAfectados.length}).</li>
                  <li>Retirar de los almacenes el stock en riesgo ({simulacion.stockEnRiesgo.length} lotes) y los productos terminados ({simulacion.stockProductoTerminado.length}).</li>
                  <li>Notificar a los clientes/destinos alcanzados ({simulacion.clientes.length}) y registrar la retirada con motivo y responsable.</li>
                  <li>Documentar el cierre con el informe de trazabilidad exportado.</li>
                </ol>
              </div>

              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3">
                <p className="flex-1 text-sm text-red-900">
                  <span className="font-semibold">Ejecutar la retirada ahora:</span> bloquea los lotes afectados, retira el stock en riesgo y los productos terminados, y lo registra todo con motivo y responsable. Los clientes alcanzados deben notificarse fuera del sistema.
                </p>
                <Button
                  variant="destructive" className="rounded-xl"
                  disabled={!simulacion.stockEnRiesgo.length && !simulacion.stockProductoTerminado.length}
                  onClick={() => { setErrorRetirada(''); setRetiradaAbierta(true); }}
                >
                  <ShieldAlert className="mr-2 h-4 w-4" /> Ejecutar retirada
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={retiradaAbierta} onOpenChange={abierto => { if (!abierto && !ejecutandoRetirada) setRetiradaAbierta(false); }}>
        <DialogContent className="w-[calc(100%-1rem)] max-w-md rounded-2xl p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle>Ejecutar retirada del lote {simulacion?.loteOrigen.numeroLote}</DialogTitle>
            <DialogDescription>
              Se bloquearán sanitariamente los lotes afectados con stock, se retirará el stock en riesgo ({simulacion?.stockEnRiesgo.length ?? 0} lote(s)) y los productos terminados ({simulacion?.stockProductoTerminado.length ?? 0}). La acción queda registrada en movimientos y auditoría con el motivo y el responsable indicados.
            </DialogDescription>
          </DialogHeader>
          {errorRetirada && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{errorRetirada}</p>}
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="motivo-retirada">Motivo de la retirada</Label>
              <Input id="motivo-retirada" className="rounded-xl" value={motivoRetirada} onChange={e => setMotivoRetirada(e.target.value)} placeholder="Ej.: alerta alimentaria, contaminación detectada…" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="responsable-retirada">Responsable de la retirada</Label>
              <Input id="responsable-retirada" className="rounded-xl" value={responsableRetirada} onChange={e => setResponsableRetirada(e.target.value)} placeholder="Nombre de la persona responsable" />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" className="rounded-xl" disabled={ejecutandoRetirada} onClick={() => setRetiradaAbierta(false)}>Cancelar</Button>
            <Button
              type="button" variant="destructive" className="rounded-xl"
              disabled={ejecutandoRetirada || !motivoRetirada.trim() || !responsableRetirada.trim()}
              onClick={() => void ejecutarRetirada()}
            >
              {ejecutandoRetirada ? 'Ejecutando…' : 'Ejecutar retirada'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {informe && (
        <Card className="rounded-2xl">
          <CardHeader><CardTitle className="flex items-center gap-2"><Building2 className="h-5 w-5" /> Informe específico de trazabilidad</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl bg-muted/50 p-3"><p className="text-xs text-muted-foreground">Lotes totales</p><p className="text-lg font-bold">{informe.totalLotes}</p></div>
              <div className="rounded-xl bg-muted/50 p-3"><p className="text-xs text-muted-foreground">Con documento</p><p className="text-lg font-bold">{informe.conDocumento}</p></div>
              <div className="rounded-xl bg-muted/50 p-3"><p className="text-xs text-muted-foreground">En elaboraciones</p><p className="text-lg font-bold">{informe.enElaboraciones}</p></div>
              <div className="rounded-xl bg-muted/50 p-3"><p className="text-xs text-muted-foreground">Registros huérfanos</p><p className="text-lg font-bold">{informe.huerfanos.length}</p></div>
            </div>

            {cobertura && (
              <div className="space-y-2">
                {cobertura.map(c => (
                  <div key={c.etiqueta} className="flex items-center gap-3 text-sm">
                    <span className="w-44 shrink-0">{c.etiqueta}</span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${c.pct}%` }} /></div>
                    <span className="w-20 shrink-0 text-right text-muted-foreground">{c.valor} ({c.pct}%)</span>
                  </div>
                ))}
              </div>
            )}

            <div className="grid gap-4 lg:grid-cols-3">
              <div>
                <h3 className="mb-2 text-sm font-semibold">Por proveedor</h3>
                <div className="overflow-x-auto rounded-xl border">
                  <Table><TableHeader><TableRow><TableHead>Proveedor</TableHead><TableHead>Lotes</TableHead><TableHead>Stock</TableHead></TableRow></TableHeader>
                  <TableBody>{informe.porProveedor.map(p => <TableRow key={p.proveedor}><TableCell>{p.proveedor}</TableCell><TableCell>{p.lotes}</TableCell><TableCell>{numero.format(p.unidades)}</TableCell></TableRow>)}</TableBody></Table>
                </div>
              </div>
              <div>
                <h3 className="mb-2 text-sm font-semibold">Por establecimiento</h3>
                <div className="overflow-x-auto rounded-xl border">
                  <Table><TableHeader><TableRow><TableHead>Establecimiento</TableHead><TableHead>Lotes</TableHead><TableHead>Stock</TableHead></TableRow></TableHeader>
                  <TableBody>{informe.porEstablecimiento.map(p => <TableRow key={p.establecimiento}><TableCell>{p.establecimiento}</TableCell><TableCell>{p.lotes}</TableCell><TableCell>{numero.format(p.unidades)}</TableCell></TableRow>)}</TableBody></Table>
                </div>
              </div>
              <div>
                <h3 className="mb-2 text-sm font-semibold">Por destino</h3>
                <div className="overflow-x-auto rounded-xl border">
                  <Table><TableHeader><TableRow><TableHead>Destino</TableHead><TableHead>Cantidad</TableHead></TableRow></TableHeader>
                  <TableBody>{informe.porDestino.map(p => <TableRow key={`${p.destino}-${p.unidad}`}><TableCell>{p.destino}</TableCell><TableCell>{numero.format(p.cantidad)} {p.unidad}</TableCell></TableRow>)}</TableBody></Table>
                </div>
              </div>
            </div>

            {informe.huerfanos.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                <p className="font-medium">Registros huérfanos o relaciones rotas ({informe.huerfanos.length})</p>
                <ul className="mt-1 list-disc pl-5">{informe.huerfanos.map((h, i) => <li key={i}>Lote {h.lote}: {h.problema}</li>)}</ul>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
