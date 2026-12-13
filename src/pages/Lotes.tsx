import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Archive, Box, Download, History, Plus, Search, SlidersHorizontal, Tag } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { LoteFicha } from '@/components/LoteFicha';
import { ConfirmacionDialog, type SolicitudConfirmacion } from '@/components/ConfirmacionDialog';
import { AyudaContextual } from '@/components/AyudaContextual';
import type { ModoLote } from '@/components/LoteFicha';
import { exportToCSV } from '@/lib/services/csvExport';
import { ESTADO_SANITARIO_LABEL, estadoLote, loteService } from '@/lib/services/loteService';
import { loteUtilizable } from '@/services/stockService';
import { SEMAFORO_PUNTO, obtenerConfigSemaforo } from '@/lib/semaforoCaducidades';
import type { ConfigSemaforo } from '@/lib/semaforoCaducidades';
import { diasHasta } from '@/lib/fechasLote';
import { useToast } from '@/components/ui/use-toast';
import { useFichaEnlazada } from '@/hooks/useFichaEnlazada';
import type { Lote } from '@/db/schema';

type Catalogo = Awaited<ReturnType<typeof loteService.catalogo>>;
const numero = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 9 });
const selector = 'h-10 w-full rounded-xl border border-input bg-background px-3 text-sm';
const fecha = (s: string) => s.slice(0, 10).split('-').reverse().join('/');
const normalizar = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const tipoFecha = (l: Lote) => l.tipoFecha === 'consumo_preferente' ? 'Consumo preferente' : 'Caducidad';
const textoCSV = (s: string) => /^\s*[=+@-]|^[\t\n\r]/.test(s) ? `'${s.replace(/\r\n?/g, '\n')}` : s.replace(/\r\n?/g, '\n');

export default function Lotes() {
  const [catalogo, setCatalogo] = useState<Catalogo>();
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [establecimiento, setEstablecimiento] = useState('');
  const [estado, setEstado] = useState('');
  const [orden, setOrden] = useState('vencimiento');
  const [dialogo, setDialogo] = useState<{ modo: ModoLote; lote?: Lote }>();
  const [confirmacion, setConfirmacion] = useState<SolicitudConfirmacion | null>(null);
  const [loteAArchivar, setLoteAArchivar] = useState<Lote | null>(null);
  const [configSemaforo, setConfigSemaforo] = useState<ConfigSemaforo>();
  const { toast } = useToast();
  const navigate = useNavigate();
  const cargar = useCallback(async () => {
    setCargando(true); setError('');
    try {
      const cat = await loteService.catalogo();
      setCatalogo(cat);
      const empresaId = cat.lotes[0]?.empresaId ?? cat.materias[0]?.empresaId;
      if (empresaId) setConfigSemaforo(await obtenerConfigSemaforo(empresaId));
    }
    catch (e) { setError(e instanceof Error ? e.message : 'No se pudieron cargar los lotes.'); }
    finally { setCargando(false); }
  }, []);
  useEffect(() => { void cargar(); }, [cargar]);
  const enlace = useFichaEnlazada('lote', catalogo?.lotes ?? [], !cargando && !error);
  const vista = dialogo ?? (enlace.registro && { modo: 'ficha' as const, lote: enlace.registro });
  const cerrarFicha = () => { setDialogo(undefined); enlace.cerrar(); };

  const filas = useMemo(() => {
    if (!catalogo) return [];
    const materias = new Map(catalogo.materias.map(m => [m.id, m.nombre]));
    const proveedores = new Map(catalogo.proveedores.map(p => [p.id, p.nombre]));
    const establecimientos = new Map(catalogo.establecimientos.map(e => [e.id, e.nombre]));
    return catalogo.lotes.map(lote => ({ lote, producto: materias.get(lote.materiaPrimaId) ?? 'Producto no disponible', proveedor: proveedores.get(lote.proveedorId ?? '') ?? 'Sin proveedor', centro: establecimientos.get(lote.establecimientoId) ?? 'Sin establecimiento', estado: estadoLote(lote, configSemaforo), disponible: loteUtilizable(lote) ? lote.cantidadActual : 0 }));
  }, [catalogo, configSemaforo]);
  const filtro = normalizar(busqueda.trim());
  const visibles = filas.filter(f => (!establecimiento || f.lote.establecimientoId === establecimiento) && (!estado || f.estado.texto === estado) && normalizar([f.lote.numeroLote, f.lote.id, f.producto, f.proveedor, f.centro, f.lote.ubicacionVisible].join(' ')).includes(filtro))
    .sort((a,b) => orden === 'producto' ? a.producto.localeCompare(b.producto, 'es') : orden === 'entrada' ? b.lote.fechaEntrada.localeCompare(a.lote.fechaEntrada) : a.lote.fechaCaducidad.localeCompare(b.lote.fechaCaducidad));
  const estados = [...new Set(filas.map(f => f.estado.texto))].sort((a,b) => a.localeCompare(b,'es'));

  function archivar(lote: Lote) {
    setLoteAArchivar(lote);
    setConfirmacion({
      titulo: 'Archivar lote',
      descripcion: `¿Archivar el lote ${lote.numeroLote}? Sus movimientos se conservarán.`,
      textoConfirmar: 'Archivar',
      destructivo: true,
    });
  }
  async function ejecutarArchivar(lote: Lote) {
    try { await loteService.delete(lote.id); toast({ title: 'Lote archivado' }); await cargar(); }
    catch (e) { toast({ title: 'No se pudo archivar', description: e instanceof Error ? e.message : undefined, variant: 'destructive' }); }
  }
  function exportar() {
    exportToCSV(visibles.map(f => ({ Identificador: f.lote.id, Lote: textoCSV(f.lote.numeroLote), Producto: textoCSV(f.producto), Proveedor: textoCSV(f.proveedor), Establecimiento: textoCSV(f.centro), Ubicación: textoCSV(f.lote.ubicacionVisible), Entrada: f.lote.fechaEntrada, Vencimiento: f.lote.fechaCaducidad, 'Tipo de fecha': tipoFecha(f.lote), Apertura: f.lote.fechaApertura ?? '', 'Límite tras apertura': f.lote.fechaLimiteTrasApertura ?? '', 'Días restantes': diasHasta(f.lote.fechaCaducidad), 'Días tras apertura': f.lote.fechaLimiteTrasApertura ? diasHasta(f.lote.fechaLimiteTrasApertura) : '', Inicial: f.lote.cantidadInicial, Existencia: f.lote.cantidadActual, Disponible: f.disponible, Consumida: f.lote.cantidadConsumida ?? 0, Retirada: f.lote.cantidadRetirada ?? 0, Unidad: textoCSV(f.lote.unidad), 'Estado sanitario': ESTADO_SANITARIO_LABEL[f.lote.estadoSanitario ?? 'apto'], Semáforo: f.estado.nivel, Estado: f.estado.texto, 'Evaluación consumo preferente': f.lote.evaluacionConsumoPreferente ? `${f.lote.evaluacionConsumoPreferente.resultado} · ${f.lote.evaluacionConsumoPreferente.responsable} · ${f.lote.evaluacionConsumoPreferente.motivo}` : '', Observaciones: textoCSV(f.lote.observaciones ?? '') })), 'lotes');
  }

  return <div className="space-y-5">
    <header className="flex flex-col gap-4 rounded-2xl border bg-card p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
      <div className="flex items-start gap-3"><span className="rounded-xl bg-primary/10 p-2.5 text-primary"><Box className="size-6" aria-hidden="true" /></span><div><h1 className="flex items-center gap-1.5 text-2xl font-bold tracking-tight">Lotes y caducidades<AyudaContextual texto="Existencias por lote con semáforo de vencimiento. Solo los lotes aptos y no bloqueados cuentan como disponibles para consumo. Desde la ficha puedes registrar movimientos e imprimir la etiqueta QR." /></h1><p className="mt-1 text-sm text-muted-foreground">Existencias por lote, vencimientos y movimientos de almacén.</p></div></div>
      <div className="flex flex-wrap gap-2"><Button variant="outline" className="rounded-xl" onClick={exportar} disabled={cargando || !!error || !visibles.length}><Download className="mr-2 size-4" />Exportar CSV</Button><Button className="rounded-xl" onClick={() => setDialogo({ modo: 'alta' })} disabled={cargando || !!error}><Plus className="mr-2 size-4" />Nuevo lote</Button></div>
    </header>
    {!cargando && !error && <div className="grid grid-cols-3 gap-2 sm:gap-4">{[['Lotes registrados', filas.length], ['Aptos para consumo', filas.filter(f => f.disponible > 0).length], ['Con existencias no aptas', filas.filter(f => f.lote.cantidadActual > 0 && !f.disponible).length]].map(([label, total]) => <div key={label} className="rounded-2xl border bg-card p-3 sm:p-4"><p className="text-xs font-medium text-muted-foreground sm:text-sm">{label}</p><p className="mt-1 text-2xl font-bold tabular-nums">{total}</p></div>)}</div>}
    <Card className="overflow-hidden rounded-2xl"><CardContent className="p-0">
      <div className="grid gap-3 border-b p-4 sm:grid-cols-2 xl:grid-cols-[2fr_1fr_1fr_1fr]">
        <div className="relative"><Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" /><Input className="rounded-xl pl-9" aria-label="Buscar lotes" placeholder="Buscar lote, producto o ubicación…" value={busqueda} onChange={e => setBusqueda(e.target.value)} /></div>
        <select className={selector} aria-label="Filtrar por establecimiento" value={establecimiento} onChange={e => setEstablecimiento(e.target.value)}><option value="">Todos los establecimientos</option>{catalogo?.establecimientos.map(e => <option value={e.id} key={e.id}>{e.nombre}</option>)}</select>
        <select className={selector} aria-label="Filtrar por estado" value={estado} onChange={e => setEstado(e.target.value)}><option value="">Todos los estados</option>{estados.map(e => <option key={e}>{e}</option>)}</select>
        <select className={selector} aria-label="Ordenar lotes" value={orden} onChange={e => setOrden(e.target.value)}><option value="vencimiento">Por vencimiento</option><option value="entrada">Entradas recientes</option><option value="producto">Por producto</option></select>
      </div>
      {cargando ? <p role="status" className="p-6 text-sm text-muted-foreground">Cargando lotes…</p> : error ? <div role="alert" className="space-y-2 p-6"><p className="text-sm text-destructive">{error}</p><Button variant="outline" onClick={cargar}>Reintentar</Button></div> : !visibles.length ? <div className="space-y-2 p-10 text-center"><p className="font-medium">{filas.length ? 'No hay lotes que coincidan con los filtros.' : 'Todavía no hay lotes registrados.'}</p>{filas.length > 0 && <Button variant="outline" onClick={() => { setBusqueda(''); setEstablecimiento(''); setEstado(''); }}>Limpiar filtros</Button>}</div> : <Table>
        <TableHeader className="bg-muted/40"><TableRow>{['Lote / Producto', 'Proveedor / Ubicación', 'Fechas', 'Existencias', 'Estado', 'Acciones'].map(t => <TableHead key={t} className="whitespace-nowrap">{t}</TableHead>)}</TableRow></TableHeader>
        <TableBody>{visibles.map(f => <TableRow key={f.lote.id}>
          <TableCell className="min-w-36"><button type="button" className="text-left font-semibold hover:text-primary hover:underline" onClick={() => setDialogo({ modo: 'ficha', lote: f.lote })}>{f.lote.numeroLote}</button><p className="text-xs text-muted-foreground">{f.producto}</p></TableCell>
          <TableCell className="min-w-36"><p>{f.proveedor}</p><p className="text-xs text-muted-foreground">{f.centro}{f.lote.ubicacionVisible && ` · ${f.lote.ubicacionVisible}`}</p></TableCell>
          <TableCell className="whitespace-nowrap"><p>{fecha(f.lote.fechaCaducidad)} <span className="text-xs text-muted-foreground">{tipoFecha(f.lote)}</span></p><p className="text-xs text-muted-foreground">Entrada: {fecha(f.lote.fechaEntrada)}</p>{f.lote.fechaApertura && <p className="text-xs text-muted-foreground">Apertura: {fecha(f.lote.fechaApertura)}{f.lote.fechaLimiteTrasApertura && ` · Límite: ${fecha(f.lote.fechaLimiteTrasApertura)}`}</p>}</TableCell>
          <TableCell className="whitespace-nowrap tabular-nums"><p className="font-semibold">{numero.format(f.disponible)} {f.lote.unidad} disponibles</p><p className="text-xs text-muted-foreground">{numero.format(f.lote.cantidadActual)} en almacén · {numero.format(f.lote.cantidadInicial)} iniciales · {numero.format(f.lote.cantidadConsumida ?? 0)} consumidas · {numero.format(f.lote.cantidadRetirada ?? 0)} retiradas</p></TableCell>
          <TableCell><span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${f.estado.color}`}><span className={`h-2 w-2 rounded-full ${SEMAFORO_PUNTO[f.estado.nivel]}`} aria-hidden="true" />{f.estado.texto}</span><p className="mt-1 text-xs text-muted-foreground">Sanitario: {ESTADO_SANITARIO_LABEL[f.lote.estadoSanitario ?? 'apto']}</p></TableCell>
          <TableCell><div className="flex gap-1"><Button variant="ghost" size="icon" aria-label={`Ficha e historial del lote ${f.lote.numeroLote}`} onClick={() => setDialogo({ modo: 'ficha', lote: f.lote })}><History className="size-4" /></Button><Button variant="ghost" size="icon" aria-label={`Registrar movimiento del lote ${f.lote.numeroLote}`} onClick={() => setDialogo({ modo: 'movimiento', lote: f.lote })}><SlidersHorizontal className="size-4" /></Button><Button variant="ghost" size="icon" aria-label={`Imprimir etiqueta del lote ${f.lote.numeroLote}`} onClick={() => navigate(`/etiquetas?item=${encodeURIComponent(f.lote.id)}`)}><Tag className="size-4" /></Button>{f.lote.cantidadActual === 0 && <Button variant="ghost" size="icon" aria-label={`Archivar lote ${f.lote.numeroLote}`} onClick={() => void archivar(f.lote)}><Archive className="size-4" /></Button>}</div></TableCell>
        </TableRow>)}</TableBody>
      </Table>}
      {!cargando && !error && <p className="border-t px-4 py-3 text-xs text-muted-foreground">{visibles.length} de {filas.length} lotes</p>}
    </CardContent></Card>
    {enlace.noEncontrado && <p role="status" className="rounded-xl border bg-card p-4 text-sm">El lote enlazado no está disponible en este catálogo.</p>}
    <Dialog open={!!vista} onOpenChange={open => { if (!open) cerrarFicha(); }}>
      {vista && catalogo && <LoteFicha key={`${vista.modo}-${vista.lote?.id ?? 'nuevo'}`} {...vista} catalogo={catalogo} onCerrar={cerrarFicha}
        onUbicacionCreada={sede => setCatalogo(actual => actual && { ...actual, establecimientos: actual.establecimientos.map(s => s.id === sede.id && s.empresaId === sede.empresaId ? sede : s) })}
        onGuardar={mensaje => { toast({ title: mensaje }); cerrarFicha(); void cargar(); }} />}
    </Dialog>
    <ConfirmacionDialog
      solicitud={confirmacion}
      onCancelar={() => { setConfirmacion(null); setLoteAArchivar(null); }}
      onConfirmar={() => {
        const lote = loteAArchivar;
        setConfirmacion(null);
        setLoteAArchivar(null);
        if (lote) void ejecutarArchivar(lote);
      }}
    />
  </div>;
}
