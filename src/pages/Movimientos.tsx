import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { FormEvent } from 'react';
import { ArrowRightLeft, ChefHat, Download, Plus, Search, ShoppingBag, Tag, TrendingDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { exportToCSV } from '@/lib/services/csvExport';
import { DEFINICIONES_MOVIMIENTO, DEFINICION_POR_SUBTIPO, etiquetaMovimiento, fechaMovimiento, movimientoService } from '@/lib/services/movimientoService';
import type { CatalogoMovimientos } from '@/lib/services/movimientoService';
import { stockService } from '@/services/stockService';
import type { Elaboracion, ProductoTerminado } from '@/db/schema';
import type { SubtipoMovimiento } from '@/db/schema';
import { useToast } from '@/components/ui/use-toast';

const numero = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 9 });
const moneda = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
const selector = 'h-10 w-full rounded-xl border border-input bg-background px-3 text-sm';
const normalizar = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const textoCSV = (s: string) => /^\s*[=+@-]|^[\t\n\r]/.test(s) ? `'${s.replace(/\r\n?/g, '\n')}` : s.replace(/\r\n?/g, '\n');
const fechaHora = (iso: string) => new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const COLOR_SUBTIPO: Record<string, string> = {
  consumo: 'bg-sky-100 text-sky-900',
  venta: 'bg-emerald-100 text-emerald-900',
  traslado: 'bg-violet-100 text-violet-900',
  devolucion_proveedor: 'bg-amber-100 text-amber-900',
  rotura: 'bg-red-100 text-red-900',
  merma: 'bg-red-100 text-red-900',
  retirada: 'bg-red-100 text-red-900',
  destruccion: 'bg-stone-200 text-stone-900',
  caducado: 'bg-red-100 text-red-900',
  ajuste: 'bg-muted text-muted-foreground',
  entrada: 'bg-emerald-100 text-emerald-900',
};

function ahoraLocal(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function Movimientos() {
  const [catalogo, setCatalogo] = useState<CatalogoMovimientos>();
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [tipoFiltro, setTipoFiltro] = useState('');
  const [establecimientoFiltro, setEstablecimientoFiltro] = useState('');
  const [soloPerdidas, setSoloPerdidas] = useState(false);
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [dialogo, setDialogo] = useState(false);
  const [dialogoElaboracion, setDialogoElaboracion] = useState(false);
  const [dialogoVenta, setDialogoVenta] = useState(false);
  const [elaboraciones, setElaboraciones] = useState<Elaboracion[]>([]);
  const [productosTerminados, setProductosTerminados] = useState<ProductoTerminado[]>([]);
  const { toast } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const cargar = useCallback(async () => {
    setCargando(true); setError('');
    try {
      const [cat, elabs, prods] = await Promise.all([
        movimientoService.catalogo(),
        stockService.listarElaboraciones().catch(() => [] as Elaboracion[]),
        stockService.listarProductosTerminados().catch(() => [] as ProductoTerminado[]),
      ]);
      setCatalogo(cat); setElaboraciones(elabs); setProductosTerminados(prods);
    }
    catch (e) { setError(e instanceof Error ? e.message : 'No se pudieron cargar los movimientos.'); }
    finally { setCargando(false); }
  }, []);
  useEffect(() => { void cargar(); }, [cargar]);

  // Filtro inicial desde el buscador global / lector de códigos (?producto=<id>):
  // muestra los movimientos del producto terminado indicado.
  useEffect(() => {
    const id = searchParams.get('producto');
    if (!id) return;
    const prod = productosTerminados.find(p => p.id === id);
    if (prod) setBusqueda(`${prod.nombre} ${prod.numeroLote}`);
  }, [searchParams, productosTerminados]);

  const visibles = useMemo(() => {
    if (!catalogo) return [];
    const filtro = normalizar(busqueda.trim());
    return catalogo.movimientos.filter(m => {
      if (establecimientoFiltro && m.establecimientoId !== establecimientoFiltro) return false;
      if (tipoFiltro && (m.subtipo ?? (m.tipo === 'salida' ? 'consumo' : m.tipo === 'transferencia' ? 'traslado' : m.tipo === 'devolucion' ? 'devolucion_proveedor' : m.tipo)) !== tipoFiltro) return false;
      if (soloPerdidas && !m.esPerdida) return false;
      const dia = fechaMovimiento(m).slice(0, 10);
      if (desde && dia < desde) return false;
      if (hasta && dia > hasta) return false;
      return normalizar([m.producto, m.numeroLote, m.motivo ?? '', m.responsableTexto, m.destinoTexto, m.referencia ?? ''].join(' ')).includes(filtro);
    });
  }, [catalogo, busqueda, tipoFiltro, establecimientoFiltro, soloPerdidas, desde, hasta]);

  const perdidasVisibles = useMemo(() => visibles.filter(m => m.esPerdida).reduce((s, m) => s + (m.valor ?? 0), 0), [visibles]);

  function exportar() {
    exportToCSV(visibles.map(m => ({
      Fecha: fechaMovimiento(m).slice(0, 10),
      Hora: fechaMovimiento(m).slice(11, 19),
      Tipo: textoCSV(etiquetaMovimiento(m)),
      Producto: textoCSV(m.producto),
      Lote: textoCSV(m.numeroLote),
      Establecimiento: textoCSV(m.establecimiento),
      Cantidad: m.cantidad,
      Unidad: textoCSV(m.unidad),
      'Existencia anterior': m.cantidadAnterior,
      'Existencia posterior': m.cantidadPosterior,
      Motivo: textoCSV(m.motivo ?? ''),
      Responsable: textoCSV(m.responsableTexto),
      Destino: textoCSV(m.destinoTexto),
      Referencia: textoCSV(m.referencia ?? ''),
      'Coste unitario (€)': m.costeUnitario ?? '',
      'Valor (€)': m.valor ?? '',
      'Es pérdida': m.esPerdida ? 'Sí' : 'No',
    })), 'movimientos');
  }

  return <div className="space-y-5">
    <header className="flex flex-col gap-4 rounded-2xl border bg-card p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
      <div className="flex items-start gap-3">
        <span className="rounded-xl bg-primary/10 p-2.5 text-primary"><ArrowRightLeft className="size-6" aria-hidden="true" /></span>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Salidas y movimientos de almacén</h1>
          <p className="mt-1 text-sm text-muted-foreground">Consumos, ventas, traslados, devoluciones, roturas, mermas, retiradas, destrucciones, caducados y ajustes. El stock se actualiza automáticamente.</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" className="rounded-xl" onClick={exportar} disabled={cargando || !!error || !visibles.length}><Download className="mr-2 size-4" />Exportar CSV</Button>
        <Button variant="outline" className="rounded-xl" onClick={() => setDialogoElaboracion(true)} disabled={cargando || !!error}><ChefHat className="mr-2 size-4" />Elaboración</Button>
        <Button variant="outline" className="rounded-xl" onClick={() => setDialogoVenta(true)} disabled={cargando || !!error}><ShoppingBag className="mr-2 size-4" />Venta producto</Button>
        <Button className="rounded-xl" onClick={() => setDialogo(true)} disabled={cargando || !!error}><Plus className="mr-2 size-4" />Registrar movimiento</Button>
      </div>
    </header>

    {!cargando && !error && catalogo && <div className="grid grid-cols-2 gap-2 sm:gap-4 xl:grid-cols-4">
      <div className="rounded-2xl border bg-card p-3 sm:p-4">
        <p className="text-xs font-medium text-muted-foreground sm:text-sm">Movimientos registrados</p>
        <p className="mt-1 text-2xl font-bold tabular-nums">{catalogo.movimientos.length}</p>
      </div>
      <div className="rounded-2xl border border-red-200 bg-red-50 p-3 sm:p-4">
        <p className="flex items-center gap-1.5 text-xs font-medium text-red-800 sm:text-sm"><TrendingDown className="size-4" aria-hidden="true" />Pérdidas económicas</p>
        <p className="mt-1 text-2xl font-bold tabular-nums text-red-900">{moneda.format(catalogo.perdidas.total)}</p>
        <p className="text-xs text-red-700">{catalogo.perdidas.movimientosPerdida} movimientos · caducidades, mermas, roturas y retiradas</p>
      </div>
      <div className="rounded-2xl border bg-card p-3 sm:p-4">
        <p className="text-xs font-medium text-muted-foreground sm:text-sm">Pérdidas en la vista actual</p>
        <p className="mt-1 text-2xl font-bold tabular-nums">{moneda.format(perdidasVisibles)}</p>
        <p className="text-xs text-muted-foreground">Según los filtros aplicados</p>
      </div>
      <div className="rounded-2xl border bg-card p-3 sm:p-4">
        <p className="text-xs font-medium text-muted-foreground sm:text-sm">Sin coste registrado</p>
        <p className="mt-1 text-2xl font-bold tabular-nums">{catalogo.perdidas.sinCoste}</p>
        <p className="text-xs text-muted-foreground">Pérdidas no valoradas (sin coste unitario)</p>
      </div>
    </div>}

    {!cargando && !error && catalogo && catalogo.perdidas.porCategoria.length > 0 && <Card className="rounded-2xl">
      <CardContent className="p-4 sm:p-5">
        <h2 className="font-semibold">Desglose de pérdidas por categoría</h2>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {catalogo.perdidas.porCategoria.map(c => <div key={c.subtipo} className="rounded-xl border bg-muted/25 p-3">
            <p className="text-sm font-medium">{c.etiqueta}</p>
            <p className="mt-1 text-lg font-bold tabular-nums text-red-900">{moneda.format(c.valor)}</p>
            <p className="text-xs text-muted-foreground">{numero.format(c.cantidad)} · {c.movimientos} movimiento{c.movimientos === 1 ? '' : 's'}{c.sinCoste > 0 && ` · ${c.sinCoste} sin coste`}</p>
          </div>)}
        </div>
      </CardContent>
    </Card>}

    <Card className="overflow-hidden rounded-2xl"><CardContent className="p-0">
      <div className="grid gap-3 border-b p-4 sm:grid-cols-2 xl:grid-cols-[2fr_1fr_1fr_1fr]">
        <div className="relative"><Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" /><Input className="rounded-xl pl-9" aria-label="Buscar movimientos" placeholder="Buscar producto, lote, motivo, responsable…" value={busqueda} onChange={e => setBusqueda(e.target.value)} /></div>
        <select className={selector} aria-label="Filtrar por tipo" value={tipoFiltro} onChange={e => setTipoFiltro(e.target.value)}>
          <option value="">Todos los tipos</option>
          {DEFINICIONES_MOVIMIENTO.map(d => <option key={d.subtipo} value={d.subtipo}>{d.etiqueta}</option>)}
          <option value="entrada">Entrada</option>
        </select>
        <select className={selector} aria-label="Filtrar por establecimiento" value={establecimientoFiltro} onChange={e => setEstablecimientoFiltro(e.target.value)}>
          <option value="">Todos los establecimientos</option>
          {catalogo?.establecimientos.map(e => <option value={e.id} key={e.id}>{e.nombre}</option>)}
        </select>
        <div className="grid grid-cols-2 gap-2">
          <Input className="rounded-xl" type="date" aria-label="Desde" value={desde} onChange={e => setDesde(e.target.value)} />
          <Input className="rounded-xl" type="date" aria-label="Hasta" value={hasta} onChange={e => setHasta(e.target.value)} />
        </div>
        <label className="flex items-center gap-2 text-sm font-medium sm:col-span-2 xl:col-span-4">
          <input type="checkbox" checked={soloPerdidas} onChange={e => setSoloPerdidas(e.target.checked)} className="size-4" />
          Mostrar solo pérdidas económicas (caducidades, mermas, roturas y retiradas)
        </label>
      </div>
      {cargando ? <p role="status" className="p-6 text-sm text-muted-foreground">Cargando movimientos…</p>
        : error ? <div role="alert" className="space-y-2 p-6"><p className="text-sm text-destructive">{error}</p><Button variant="outline" onClick={cargar}>Reintentar</Button></div>
        : !visibles.length ? <div className="space-y-2 p-10 text-center"><p className="font-medium">{catalogo?.movimientos.length ? 'No hay movimientos que coincidan con los filtros.' : 'Todavía no hay movimientos registrados.'}</p>{!!catalogo?.movimientos.length && <Button variant="outline" onClick={() => { setBusqueda(''); setTipoFiltro(''); setEstablecimientoFiltro(''); setSoloPerdidas(false); setDesde(''); setHasta(''); }}>Limpiar filtros</Button>}</div>
        : <Table>
          <TableHeader className="bg-muted/40"><TableRow>{['Fecha y hora', 'Tipo', 'Producto / Lote', 'Cantidad', 'Motivo · Responsable · Destino', 'Valor'].map(t => <TableHead key={t} className="whitespace-nowrap">{t}</TableHead>)}</TableRow></TableHeader>
          <TableBody>{visibles.map(m => <TableRow key={m.id}>
            <TableCell className="whitespace-nowrap text-sm">{fechaHora(fechaMovimiento(m))}</TableCell>
            <TableCell><span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${COLOR_SUBTIPO[m.subtipo ?? m.tipo] ?? 'bg-muted text-muted-foreground'}`}>{etiquetaMovimiento(m)}</span>{m.esPerdida && <p className="mt-1 text-xs font-medium text-red-700">Pérdida</p>}</TableCell>
            <TableCell className="min-w-36"><p className="font-semibold">{m.producto}</p><p className="text-xs text-muted-foreground">Lote {m.numeroLote} · {m.establecimiento}</p></TableCell>
            <TableCell className="whitespace-nowrap tabular-nums"><p className="font-semibold">{m.cantidad > 0 ? '+' : ''}{numero.format(m.cantidad)} {m.unidad}</p><p className="text-xs text-muted-foreground">{numero.format(m.cantidadAnterior)} → {numero.format(m.cantidadPosterior)}</p></TableCell>
            <TableCell className="min-w-48 text-sm"><p className="break-words">{m.motivo ?? '—'}</p><p className="text-xs text-muted-foreground">{m.responsableTexto && `Responsable: ${m.responsableTexto}`}{m.destinoTexto && ` · Destino: ${m.destinoTexto}`}{m.referencia && ` · Ref.: ${m.referencia}`}</p></TableCell>
            <TableCell className="whitespace-nowrap tabular-nums text-sm">{m.valor === undefined ? <span className="text-muted-foreground">Sin coste</span> : <span className={m.esPerdida ? 'font-semibold text-red-900' : ''}>{moneda.format(m.valor)}</span>}</TableCell>
          </TableRow>)}</TableBody>
        </Table>}
      {!cargando && !error && <p className="border-t px-4 py-3 text-xs text-muted-foreground">{visibles.length} de {catalogo?.movimientos.length ?? 0} movimientos</p>}
    </CardContent></Card>

    <Dialog open={dialogo} onOpenChange={setDialogo}>
      {dialogo && catalogo && <FormularioMovimiento catalogo={catalogo} onCerrar={() => setDialogo(false)} onGuardado={async mensaje => { toast({ title: mensaje }); setDialogo(false); await cargar(); }} />}
    </Dialog>

    <Dialog open={dialogoElaboracion} onOpenChange={setDialogoElaboracion}>
      {dialogoElaboracion && catalogo && <FormularioElaboracion catalogo={catalogo} onCerrar={() => setDialogoElaboracion(false)} onGuardado={async mensaje => { toast({ title: mensaje }); setDialogoElaboracion(false); await cargar(); }} />}
    </Dialog>

    <Dialog open={dialogoVenta} onOpenChange={setDialogoVenta}>
      {dialogoVenta && catalogo && <FormularioVentaProducto catalogo={catalogo} productos={productosTerminados} onCerrar={() => setDialogoVenta(false)} onGuardado={async mensaje => { toast({ title: mensaje }); setDialogoVenta(false); await cargar(); }} />}
    </Dialog>

    {!cargando && !error && (elaboraciones.length > 0 || productosTerminados.length > 0) && <Card className="rounded-2xl">
      <CardContent className="p-4 sm:p-5">
        <h2 className="font-semibold">Elaboraciones y productos terminados</h2>
        <p className="mt-1 text-xs text-muted-foreground">Cada elaboración consume lotes aptos y genera un producto terminado trazable hasta el cliente.</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {elaboraciones.map(el => {
            const prod = productosTerminados.find(p => p.id === el.productoTerminadoId);
            return <div key={el.id} className="rounded-xl border bg-muted/25 p-3">
              <p className="text-sm font-medium">{prod?.nombre ?? 'Producto terminado'} · Lote {el.numeroLoteProducto}</p>
              <p className="mt-1 text-xs text-muted-foreground">{fechaHora(el.fecha)} · {el.responsable} · {numero.format(el.cantidadProducida)} {el.unidadProducto}{prod ? ` · En stock: ${numero.format(prod.cantidadActual)} ${prod.unidad}` : ''}{prod?.cliente ? ` · Cliente: ${prod.cliente}` : ''}</p>
              <p className="mt-1 text-xs text-muted-foreground">Ingredientes: {el.ingredientes.length} lote(s){el.costeTotal !== undefined ? ` · Coste ${moneda.format(el.costeTotal)}` : ''}</p>
              {prod && <Button variant="outline" size="sm" className="mt-2 rounded-lg" onClick={() => navigate(`/etiquetas?item=${encodeURIComponent(prod.id)}`)}><Tag className="mr-1.5 size-3.5" />Etiqueta QR</Button>}
            </div>;
          })}
        </div>
      </CardContent>
    </Card>}
  </div>;
}

interface IngredienteForm { materiaPrimaId: string; cantidad: string; estrategia: 'FEFO' | 'FIFO' | 'lote'; loteId: string }

function FormularioElaboracion({ catalogo, onCerrar, onGuardado }: { catalogo: CatalogoMovimientos; onCerrar: () => void; onGuardado: (mensaje: string) => Promise<void> }) {
  const [establecimientoId, setEstablecimientoId] = useState(catalogo.establecimientos.length === 1 ? catalogo.establecimientos[0].id : '');
  const [nombreProducto, setNombreProducto] = useState('');
  const [numeroLoteProducto, setNumeroLoteProducto] = useState('');
  const [unidadProducto, setUnidadProducto] = useState('ud');
  const [cantidadProducida, setCantidadProducida] = useState('');
  const [fechaCaducidadProducto, setFechaCaducidadProducto] = useState('');
  const [responsable, setResponsable] = useState('');
  const [fecha, setFecha] = useState(ahoraLocal());
  const [observaciones, setObservaciones] = useState('');
  const [ingredientes, setIngredientes] = useState<IngredienteForm[]>([{ materiaPrimaId: '', cantidad: '', estrategia: 'FEFO', loteId: '' }]);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  const lotesPorMateria = (mpId: string) => catalogo.lotes.filter(l => l.materiaPrimaId === mpId && (!establecimientoId || l.establecimientoId === establecimientoId));

  async function guardar(e: FormEvent) {
    e.preventDefault();
    if (guardando) return;
    setGuardando(true); setError('');
    try {
      if (!establecimientoId) throw new Error('Selecciona el establecimiento.');
      await stockService.registrarElaboracionAmbito({
        establecimientoId, nombreProducto: nombreProducto.trim(), numeroLoteProducto: numeroLoteProducto.trim(),
        unidadProducto: unidadProducto.trim(), cantidadProducida: Number(cantidadProducida),
        fechaCaducidadProducto: fechaCaducidadProducto || undefined,
        ingredientes: ingredientes.map(i => ({ materiaPrimaId: i.materiaPrimaId, cantidad: Number(i.cantidad), estrategia: i.estrategia === 'lote' ? undefined : i.estrategia, loteId: i.estrategia === 'lote' ? i.loteId : undefined })),
        responsable: responsable.trim(), fecha: fecha ? new Date(fecha).toISOString() : undefined, observaciones: observaciones.trim() || undefined,
      });
      await onGuardado('Elaboración registrada. Se han descontado los ingredientes y creado el producto terminado.');
    } catch (err) { setError(err instanceof Error ? err.message : 'No se pudo registrar la elaboración.'); }
    finally { setGuardando(false); }
  }

  return <DialogContent className="max-h-[92dvh] w-[calc(100%-1rem)] max-w-2xl overflow-y-auto rounded-2xl p-4 sm:p-6">
    <form onSubmit={guardar} className="space-y-4">
      <DialogHeader><DialogTitle>Registrar elaboración</DialogTitle><DialogDescription>Consume materias primas de lotes aptos y crea el producto terminado con su lote.</DialogDescription></DialogHeader>
      {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm font-medium">Establecimiento<select required className={selector} value={establecimientoId} onChange={e => setEstablecimientoId(e.target.value)}><option value="">Selecciona…</option>{catalogo.establecimientos.map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select></label>
        <label className="space-y-1 text-sm font-medium">Responsable<Input required className="rounded-xl" value={responsable} onChange={e => setResponsable(e.target.value)} placeholder="Nombre del responsable" /></label>
        <label className="space-y-1 text-sm font-medium">Producto terminado<Input required className="rounded-xl" value={nombreProducto} onChange={e => setNombreProducto(e.target.value)} placeholder="Ej.: Salsa de tomate" /></label>
        <label className="space-y-1 text-sm font-medium">Lote del producto<Input required className="rounded-xl" value={numeroLoteProducto} onChange={e => setNumeroLoteProducto(e.target.value)} placeholder="Ej.: PT-2026-001" /></label>
        <label className="space-y-1 text-sm font-medium">Cantidad producida<Input required type="number" min="0" step="any" className="rounded-xl" value={cantidadProducida} onChange={e => setCantidadProducida(e.target.value)} /></label>
        <label className="space-y-1 text-sm font-medium">Unidad del producto<Input required className="rounded-xl" value={unidadProducto} onChange={e => setUnidadProducto(e.target.value)} /></label>
        <label className="space-y-1 text-sm font-medium">Fecha de elaboración<Input type="datetime-local" className="rounded-xl" value={fecha} onChange={e => setFecha(e.target.value)} /></label>
        <label className="space-y-1 text-sm font-medium">Caducidad del producto (opcional)<Input type="date" className="rounded-xl" value={fechaCaducidadProducto} onChange={e => setFechaCaducidadProducto(e.target.value)} /></label>
      </div>
      <div className="space-y-2">
        <p className="text-sm font-semibold">Ingredientes</p>
        {ingredientes.map((ing, idx) => (
          <div key={idx} className="grid gap-2 rounded-xl border p-3 sm:grid-cols-[2fr_1fr_1fr_auto]">
            <select required className={selector} aria-label="Ingrediente" value={ing.materiaPrimaId} onChange={e => setIngredientes(prev => prev.map((p, i) => i === idx ? { ...p, materiaPrimaId: e.target.value, loteId: '' } : p))}>
              <option value="">Selecciona materia prima…</option>
              {catalogo.materias.map(m => <option key={m.id} value={m.id}>{m.nombre} ({m.unidad})</option>)}
            </select>
            <Input required type="number" min="0" step="any" className="rounded-xl" aria-label="Cantidad" placeholder="Cantidad" value={ing.cantidad} onChange={e => setIngredientes(prev => prev.map((p, i) => i === idx ? { ...p, cantidad: e.target.value } : p))} />
            <select className={selector} aria-label="Estrategia" value={ing.estrategia} onChange={e => setIngredientes(prev => prev.map((p, i) => i === idx ? { ...p, estrategia: e.target.value as IngredienteForm['estrategia'] } : p))}>
              <option value="FEFO">FEFO</option><option value="FIFO">FIFO</option><option value="lote">Lote concreto</option>
            </select>
            <Button type="button" variant="outline" size="sm" className="rounded-lg" disabled={ingredientes.length === 1} onClick={() => setIngredientes(prev => prev.filter((_, i) => i !== idx))}>Quitar</Button>
            {ing.estrategia === 'lote' && (
              <select required className={`${selector} sm:col-span-4`} aria-label="Lote concreto" value={ing.loteId} onChange={e => setIngredientes(prev => prev.map((p, i) => i === idx ? { ...p, loteId: e.target.value } : p))}>
                <option value="">Selecciona lote…</option>
                {lotesPorMateria(ing.materiaPrimaId).map(l => <option key={l.id} value={l.id}>{l.numeroLote} · {numero.format(l.cantidadActual)} {l.unidad} · vence {l.fechaCaducidad}</option>)}
              </select>
            )}
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" className="rounded-lg" onClick={() => setIngredientes(prev => [...prev, { materiaPrimaId: '', cantidad: '', estrategia: 'FEFO', loteId: '' }])}><Plus className="mr-1 size-3.5" />Añadir ingrediente</Button>
      </div>
      <label className="block space-y-1 text-sm font-medium">Observaciones<Textarea className="rounded-xl" value={observaciones} onChange={e => setObservaciones(e.target.value)} rows={2} /></label>
      <DialogFooter><Button type="button" variant="outline" className="rounded-xl" onClick={onCerrar}>Cancelar</Button><Button type="submit" className="rounded-xl" disabled={guardando}>{guardando ? 'Guardando…' : 'Registrar elaboración'}</Button></DialogFooter>
    </form>
  </DialogContent>;
}

function FormularioVentaProducto({ catalogo, productos, onCerrar, onGuardado }: { catalogo: CatalogoMovimientos; productos: ProductoTerminado[]; onCerrar: () => void; onGuardado: (mensaje: string) => Promise<void> }) {
  const disponibles = productos.filter(p => p.estado !== 'retirado' && p.cantidadActual > 0);
  const [establecimientoId, setEstablecimientoId] = useState(catalogo.establecimientos.length === 1 ? catalogo.establecimientos[0].id : '');
  const [productoId, setProductoId] = useState('');
  const [cantidad, setCantidad] = useState('');
  const [cliente, setCliente] = useState('');
  const [responsable, setResponsable] = useState('');
  const [fecha, setFecha] = useState(ahoraLocal());
  const [referencia, setReferencia] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const producto = disponibles.find(p => p.id === productoId);

  async function guardar(e: FormEvent) {
    e.preventDefault();
    if (guardando) return;
    setGuardando(true); setError('');
    try {
      if (!establecimientoId || !productoId) throw new Error('Selecciona el establecimiento y el producto terminado.');
      await stockService.registrarVentaProductoAmbito({ establecimientoId, productoTerminadoId: productoId, cantidad: Number(cantidad), cliente: cliente.trim(), responsable: responsable.trim(), fecha: fecha ? new Date(fecha).toISOString() : undefined, referencia: referencia.trim() || undefined });
      await onGuardado('Venta registrada. El producto terminado se ha actualizado.');
    } catch (err) { setError(err instanceof Error ? err.message : 'No se pudo registrar la venta.'); }
    finally { setGuardando(false); }
  }

  return <DialogContent className="max-h-[92dvh] w-[calc(100%-1rem)] max-w-2xl overflow-y-auto rounded-2xl p-4 sm:p-6">
    <form onSubmit={guardar} className="space-y-4">
      <DialogHeader><DialogTitle>Vender producto terminado</DialogTitle><DialogDescription>Registra la salida a un cliente y enlaza la venta con la elaboración de origen.</DialogDescription></DialogHeader>
      {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      {!disponibles.length && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">No hay productos terminados disponibles. Registra primero una elaboración.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm font-medium">Establecimiento<select required className={selector} value={establecimientoId} onChange={e => setEstablecimientoId(e.target.value)}><option value="">Selecciona…</option>{catalogo.establecimientos.map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select></label>
        <label className="space-y-1 text-sm font-medium">Producto terminado<select required className={selector} value={productoId} onChange={e => setProductoId(e.target.value)}><option value="">Selecciona…</option>{disponibles.filter(p => !establecimientoId || p.establecimientoId === establecimientoId).map(p => <option key={p.id} value={p.id}>{p.nombre} · Lote {p.numeroLote} · {numero.format(p.cantidadActual)} {p.unidad}</option>)}</select></label>
        <label className="space-y-1 text-sm font-medium">Cantidad<Input required type="number" min="0" step="any" className="rounded-xl" value={cantidad} onChange={e => setCantidad(e.target.value)} placeholder={producto ? `Máx. ${producto.cantidadActual} ${producto.unidad}` : ''} /></label>
        <label className="space-y-1 text-sm font-medium">Cliente<Input required className="rounded-xl" value={cliente} onChange={e => setCliente(e.target.value)} placeholder="Nombre del cliente" /></label>
        <label className="space-y-1 text-sm font-medium">Responsable<Input required className="rounded-xl" value={responsable} onChange={e => setResponsable(e.target.value)} placeholder="Nombre del responsable" /></label>
        <label className="space-y-1 text-sm font-medium">Fecha y hora<Input type="datetime-local" className="rounded-xl" value={fecha} onChange={e => setFecha(e.target.value)} /></label>
        <label className="space-y-1 text-sm font-medium sm:col-span-2">Referencia (factura/albarán de venta)<Input className="rounded-xl" value={referencia} onChange={e => setReferencia(e.target.value)} /></label>
      </div>
      <DialogFooter><Button type="button" variant="outline" className="rounded-xl" onClick={onCerrar}>Cancelar</Button><Button type="submit" className="rounded-xl" disabled={guardando || !disponibles.length}>{guardando ? 'Guardando…' : 'Registrar venta'}</Button></DialogFooter>
    </form>
  </DialogContent>;
}

function FormularioMovimiento({ catalogo, onCerrar, onGuardado }: { catalogo: CatalogoMovimientos; onCerrar: () => void; onGuardado: (mensaje: string) => Promise<void> }) {
  const [subtipo, setSubtipo] = useState<SubtipoMovimiento>('consumo');
  const definicion = DEFINICION_POR_SUBTIPO[subtipo];
  const [establecimientoId, setEstablecimientoId] = useState(catalogo.establecimientos.length === 1 ? catalogo.establecimientos[0].id : '');
  const [productoId, setProductoId] = useState('');
  const [loteId, setLoteId] = useState('');
  const [estrategia, setEstrategia] = useState<'FEFO' | 'FIFO' | 'lote'>('FEFO');
  const [cantidad, setCantidad] = useState('');
  const [fecha, setFecha] = useState(ahoraLocal());
  const [motivo, setMotivo] = useState('');
  const [responsable, setResponsable] = useState('');
  const [destino, setDestino] = useState('');
  const [referencia, setReferencia] = useState('');
  const [destinoTrasladoId, setDestinoTrasladoId] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  const lotesDelEstablecimiento = catalogo.lotes.filter(l => !establecimientoId || l.establecimientoId === establecimientoId);
  const lotesDelProducto = lotesDelEstablecimiento.filter(l => !productoId || l.materiaPrimaId === productoId);
  const loteSeleccionado = catalogo.lotes.find(l => l.id === loteId);
  const productoSeleccionado = catalogo.materias.find(m => m.id === (loteSeleccionado?.materiaPrimaId ?? productoId));

  function cambiarSubtipo(nuevo: SubtipoMovimiento) {
    setSubtipo(nuevo);
    const def = DEFINICION_POR_SUBTIPO[nuevo];
    setDestino(def.destinoSugerido ?? '');
    if (def.porLote) setEstrategia('lote');
  }

  async function guardar(e: FormEvent) {
    e.preventDefault();
    if (guardando) return;
    setGuardando(true); setError('');
    try {
      const fechaISO = fecha ? new Date(fecha).toISOString() : undefined;
      const cantidadNum = Number(cantidad);
      if (subtipo === 'consumo' || subtipo === 'venta') {
        if (!productoId) throw new Error('Selecciona el producto.');
        await movimientoService.registrarSalida({
          establecimientoId, materiaPrimaId: productoId, unidad: productoSeleccionado?.unidad ?? '',
          cantidad: cantidadNum, motivo: motivo.trim(), responsable: responsable.trim(), destino: destino.trim() || undefined,
          referencia: referencia.trim() || undefined, fecha: fechaISO, subtipo,
          loteId: estrategia === 'lote' ? loteId : undefined, estrategia: estrategia === 'lote' ? undefined : estrategia,
        });
      } else if (subtipo === 'traslado') {
        if (!loteId) throw new Error('Selecciona el lote de origen.');
        if (!destinoTrasladoId) throw new Error('Selecciona el establecimiento destino.');
        await movimientoService.registrarTraslado({ establecimientoOrigenId: establecimientoId, establecimientoDestinoId: destinoTrasladoId, loteId, cantidad: cantidadNum, motivo: motivo.trim(), responsable: responsable.trim(), fecha: fechaISO });
      } else if (subtipo === 'ajuste') {
        if (!loteId) throw new Error('Selecciona el lote.');
        await movimientoService.registrarAjuste(loteId, establecimientoId, cantidadNum, motivo.trim(), responsable.trim(), fechaISO);
      } else {
        if (!loteId) throw new Error('Selecciona el lote.');
        await movimientoService.registrarBaja({
          establecimientoId, loteId, cantidad: cantidadNum, subtipo,
          motivo: motivo.trim(), responsable: responsable.trim(), destino: destino.trim() || undefined,
          referencia: referencia.trim() || undefined, fecha: fechaISO,
        });
      }
      await onGuardado('Movimiento registrado. El stock se ha actualizado.');
    } catch (err) { setError(err instanceof Error ? err.message : 'No se pudo registrar el movimiento.'); }
    finally { setGuardando(false); }
  }

  return <DialogContent className="max-h-[92dvh] w-[calc(100%-1rem)] max-w-2xl overflow-y-auto rounded-2xl p-4 sm:p-6">
    <DialogHeader>
      <DialogTitle>Registrar movimiento de almacén</DialogTitle>
      <DialogDescription>{definicion.descripcion} El stock se actualiza automáticamente al guardar.</DialogDescription>
    </DialogHeader>
    <form onSubmit={guardar} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm font-medium">Tipo de movimiento
          <select className={selector} value={subtipo} onChange={e => cambiarSubtipo(e.target.value as SubtipoMovimiento)}>
            {DEFINICIONES_MOVIMIENTO.map(d => <option key={d.subtipo} value={d.subtipo}>{d.etiqueta}{d.esPerdida ? ' · pérdida' : ''}</option>)}
          </select>
        </label>
        <label className="space-y-1 text-sm font-medium">Establecimiento
          <select className={selector} required value={establecimientoId} onChange={e => { setEstablecimientoId(e.target.value); setLoteId(''); }}>
            <option value="">Seleccionar establecimiento</option>
            {catalogo.establecimientos.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
          </select>
        </label>
        {(subtipo === 'consumo' || subtipo === 'venta') && <>
          <label className="space-y-1 text-sm font-medium">Producto
            <select className={selector} required value={productoId} onChange={e => { setProductoId(e.target.value); setLoteId(''); }}>
              <option value="">Seleccionar producto</option>
              {catalogo.materias.map(m => <option key={m.id} value={m.id}>{m.nombre} ({m.unidad})</option>)}
            </select>
          </label>
          <label className="space-y-1 text-sm font-medium">Selección del lote
            <select className={selector} value={estrategia} onChange={e => setEstrategia(e.target.value as typeof estrategia)}>
              <option value="FEFO">FEFO · primero en vencer</option>
              <option value="FIFO">FIFO · primero en entrar</option>
              <option value="lote">Lote concreto</option>
            </select>
          </label>
        </>}
        {(definicion.porLote || estrategia === 'lote') && <label className="space-y-1 text-sm font-medium">Lote
          <select className={selector} required value={loteId} onChange={e => setLoteId(e.target.value)}>
            <option value="">Seleccionar lote</option>
            {lotesDelProducto.filter(l => l.cantidadActual > 0).map(l => <option key={l.id} value={l.id}>{l.numeroLote} · {catalogo.materias.find(m => m.id === l.materiaPrimaId)?.nombre ?? ''} · {numero.format(l.cantidadActual)} {l.unidad}</option>)}
          </select>
        </label>}
        {subtipo === 'traslado' && <label className="space-y-1 text-sm font-medium">Establecimiento destino
          <select className={selector} required value={destinoTrasladoId} onChange={e => setDestinoTrasladoId(e.target.value)}>
            <option value="">Seleccionar destino</option>
            {catalogo.establecimientos.filter(s => s.id !== establecimientoId).map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
          </select>
        </label>}
        <label className="space-y-1 text-sm font-medium">{subtipo === 'ajuste' ? 'Nueva existencia total' : 'Cantidad'} {productoSeleccionado && `(${productoSeleccionado.unidad})`}
          <Input className="rounded-xl" type="number" min="0" step="any" required value={cantidad} onChange={e => setCantidad(e.target.value)} />
        </label>
        <label className="space-y-1 text-sm font-medium">Fecha y hora
          <Input className="rounded-xl" type="datetime-local" required value={fecha} onChange={e => setFecha(e.target.value)} />
        </label>
        <label className="space-y-1 text-sm font-medium">Responsable
          <Input className="rounded-xl" required value={responsable} onChange={e => setResponsable(e.target.value)} placeholder="Nombre de quien registra el movimiento" />
        </label>
        {subtipo !== 'traslado' && <label className="space-y-1 text-sm font-medium">Destino
          <Input className="rounded-xl" value={destino} onChange={e => setDestino(e.target.value)} placeholder={definicion.destinoSugerido ?? 'Ej.: cocina, cliente, proveedor, gestor de residuos…'} />
        </label>}
        <label className="space-y-1 text-sm font-medium">Referencia (opcional)
          <Input className="rounded-xl" value={referencia} onChange={e => setReferencia(e.target.value)} placeholder="Nº de factura, albarán o parte de trabajo" />
        </label>
        <label className="space-y-1 text-sm font-medium sm:col-span-2">Motivo
          <Textarea className="rounded-xl" required value={motivo} onChange={e => setMotivo(e.target.value)} placeholder="Describe el motivo del movimiento" />
        </label>
      </div>
      {definicion.esPerdida && <p role="status" className="rounded-xl bg-red-50 p-3 text-sm text-red-900">Este movimiento se contabiliza como <strong>pérdida económica</strong> y se valorará al coste unitario del lote.</p>}
      {loteSeleccionado && <p className="text-sm text-muted-foreground">Existencia actual del lote: {numero.format(loteSeleccionado.cantidadActual)} {loteSeleccionado.unidad}{loteSeleccionado.costeUnitario !== undefined && ` · Coste unitario: ${moneda.format(loteSeleccionado.costeUnitario)}`}</p>}
      {error && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      <DialogFooter className="gap-2">
        <Button type="button" variant="outline" className="rounded-xl" onClick={onCerrar} disabled={guardando}>Cancelar</Button>
        <Button className="rounded-xl" type="submit" disabled={guardando}>{guardando ? 'Guardando…' : 'Registrar movimiento'}</Button>
      </DialogFooter>
    </form>
  </DialogContent>;
}
