import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, CalendarClock, CheckCircle2, ClipboardList, Play, Plus, ScanBarcode, Search, X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/components/ui/use-toast';
import { ConfirmacionDialog, type SolicitudConfirmacion } from '@/components/ConfirmacionDialog';
import { AyudaContextual } from '@/components/AyudaContextual';
import { ordenElaboracionService, etiquetaEstadoOrden, ordenarLotes } from '@/lib/services/ordenElaboracionService';
import type { OrdenElaboracion, ControlElaboracion, DisponibilidadOrden } from '@/lib/services/ordenElaboracionService';
import { LectorCodigo } from '@/components/LectorCodigo';
import { recetaService } from '@/lib/services/recetaService';
import type { Receta } from '@/lib/services/recetaService';
import { ambitoInventario } from '@/lib/services/empresaHelper';
import { loteService } from '@/lib/services/loteService';
import { loteUtilizable, motivoNoUtilizable } from '@/services/stockService';
import { loteDesdeFecha } from '@/lib/fechasLote';
import type { Lote } from '@/db/schema';

const SELECT = 'h-10 w-full rounded-xl border border-input bg-background px-3 text-sm';
const numero = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 });
const normalizar = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const fechaHora = (iso?: string) => iso ? new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
const fechaCorta = (iso?: string) => iso ? iso.split('-').reverse().join('/') : '—';
const etiquetaFechaLote = (lote: Lote) => lote.tipoFecha === 'consumo_preferente' ? 'Consumo preferente' : 'Caducidad';

const colorEstado: Record<OrdenElaboracion['estado'], string> = {
  planificada: 'bg-sky-100 text-sky-800',
  en_curso: 'bg-amber-100 text-amber-800',
  completada: 'bg-emerald-100 text-emerald-800',
  cancelada: 'bg-red-100 text-red-800',
};

export default function Ordenes() {
  const [ordenes, setOrdenes] = useState<OrdenElaboracion[]>([]);
  const [recetas, setRecetas] = useState<Receta[]>([]);
  const [establecimientos, setEstablecimientos] = useState<{ id: string; nombre: string }[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [filtroEstado, setFiltroEstado] = useState('');
  const [seleccionadaId, setSeleccionadaId] = useState('');
  const [creando, setCreando] = useState(false);
  const [ejecutando, setEjecutando] = useState<OrdenElaboracion | null>(null);
  const [disponibilidad, setDisponibilidad] = useState<DisponibilidadOrden[]>([]);
  const [confirmacion, setConfirmacion] = useState<SolicitudConfirmacion | null>(null);
  const [accionConfirmacion, setAccionConfirmacion] = useState<((texto: string) => Promise<void>) | null>(null);
  const { toast } = useToast();
  const [searchParams] = useSearchParams();

  const cargar = useCallback(async () => {
    setCargando(true); setError('');
    try {
      const [o, r, ambito] = await Promise.all([
        ordenElaboracionService.listarOrdenes(),
        recetaService.listarRecetas(),
        ambitoInventario(),
      ]);
      setOrdenes(o); setRecetas(r);
      setEstablecimientos(ambito.establecimientos ?? []);
      if (o.length && !o.some(x => x.id === seleccionadaId)) setSeleccionadaId(o[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar las órdenes de elaboración.');
    } finally { setCargando(false); }
  }, [seleccionadaId]);

  useEffect(() => { void cargar(); }, [cargar]);

  // Selección inicial desde el buscador global (?orden=<id>).
  useEffect(() => {
    const id = searchParams.get('orden');
    if (id && ordenes.some(o => o.id === id)) setSeleccionadaId(id);
  }, [searchParams, ordenes]);

  const visibles = useMemo(() => {
    const filtro = normalizar(busqueda.trim());
    return ordenes.filter(o =>
      (!filtroEstado || o.estado === filtroEstado) &&
      normalizar([o.codigo, o.recetaCodigo, o.recetaNombre, o.responsable, o.loteProductoTerminado ?? ''].join(' ')).includes(filtro));
  }, [ordenes, busqueda, filtroEstado]);

  const seleccionada = ordenes.find(o => o.id === seleccionadaId);

  // Aviso de disponibilidad de stock al planificar (reserva blanda entre órdenes).
  useEffect(() => {
    if (!seleccionada || (seleccionada.estado !== 'planificada' && seleccionada.estado !== 'en_curso')) {
      setDisponibilidad([]);
      return;
    }
    let vigente = true;
    void (async () => {
      try {
        const disp = await ordenElaboracionService.disponibilidadParaOrden(
          seleccionada.establecimientoId, seleccionada.ingredientesPrevistos, seleccionada.id,
        );
        if (vigente) setDisponibilidad(disp);
      } catch { if (vigente) setDisponibilidad([]); }
    })();
    return () => { vigente = false; };
  }, [seleccionada]);

  function pedirConfirmacion(solicitud: SolicitudConfirmacion, accion: (texto: string) => Promise<void>) {
    setConfirmacion(solicitud);
    setAccionConfirmacion(() => accion);
  }

  async function iniciar(orden: OrdenElaboracion) {
    pedirConfirmacion({
      titulo: `Iniciar la orden ${orden.codigo}`,
      descripcion: `La orden pasará a «En curso». Receta ${orden.recetaCodigo} v${orden.recetaVersion} · ${orden.recetaNombre}.`,
      textoConfirmar: 'Iniciar orden',
    }, async () => {
      try {
        await ordenElaboracionService.iniciarOrden(orden.id, orden.responsable);
        toast({ title: `Orden ${orden.codigo} en curso` });
        await cargar();
      } catch (err) {
        toast({ title: 'No se pudo iniciar la orden', description: err instanceof Error ? err.message : undefined, variant: 'destructive' });
      }
    });
  }

  async function cancelar(orden: OrdenElaboracion) {
    pedirConfirmacion({
      titulo: `Cancelar la orden ${orden.codigo}`,
      descripcion: 'La orden quedará cancelada y no podrá ejecutarse. El motivo quedará registrado en la auditoría.',
      textoConfirmar: 'Cancelar orden',
      etiquetaCampo: 'Motivo de la cancelación',
      obligatorio: true,
      destructivo: true,
    }, async motivo => {
      try {
        await ordenElaboracionService.cancelarOrden(orden.id, motivo, orden.responsable);
        toast({ title: `Orden ${orden.codigo} cancelada` });
        await cargar();
      } catch (err) {
        toast({ title: 'No se pudo cancelar la orden', description: err instanceof Error ? err.message : undefined, variant: 'destructive' });
      }
    });
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-4 rounded-2xl border bg-card p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex items-start gap-3">
          <span className="rounded-xl bg-primary/10 p-2.5 text-primary"><ClipboardList className="size-6" aria-hidden="true" /></span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Órdenes de elaboración</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Órdenes de trabajo vinculadas a las recetas maestras y sus versiones. Al ejecutarlas se descuentan las cantidades reales de los lotes aptos (FEFO/FIFO) y el producto terminado entra en inventario.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <AyudaContextual titulo="Órdenes de elaboración" ruta="/ayuda" ancla="ordenes">
            <p>Planifica una orden desde una receta maestra (cantidad prevista, fecha y responsable). Al ejecutarla registra la cantidad realmente elaborada, las mermas, las incidencias y los controles. El lote del producto terminado se genera automáticamente desde la fecha real de elaboración (DDMMAA).</p>
            <p className="mt-2">El consumo puede ser automático (FEFO/FIFO) o manual: marca «Elegir los lotes manualmente» para escoger el lote de cada ingrediente viendo su cantidad disponible y su fecha de caducidad o consumo preferente. Los lotes caducados, rechazados o bloqueados nunca se utilizan. La fecha de caducidad del producto solo se fija con justificación y fuente documentadas.</p>
          </AyudaContextual>
          <Button className="rounded-xl" onClick={() => setCreando(true)} disabled={!recetas.length}>
            <Plus className="mr-2 size-4" />Nueva orden
          </Button>
        </div>
      </header>

      {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}

      <Card className="overflow-hidden rounded-2xl">
        <CardContent className="p-0">
          <div className="grid gap-3 border-b p-4 sm:grid-cols-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" aria-hidden="true" />
              <Input className="rounded-xl pl-9" aria-label="Buscar órdenes" placeholder="Buscar por código, receta, responsable o lote…" value={busqueda} onChange={e => setBusqueda(e.target.value)} />
            </div>
            <select className={SELECT} aria-label="Filtrar por estado" value={filtroEstado} onChange={e => setFiltroEstado(e.target.value)}>
              <option value="">Todos los estados</option>
              <option value="planificada">Planificadas</option>
              <option value="en_curso">En curso</option>
              <option value="completada">Completadas</option>
              <option value="cancelada">Canceladas</option>
            </select>
          </div>

          {cargando ? <p role="status" className="p-6 text-sm text-muted-foreground">Cargando órdenes…</p>
            : !visibles.length ? (
              <p className="p-10 text-center font-medium">
                {ordenes.length ? 'Ninguna orden coincide con los filtros.' : 'Todavía no hay órdenes de elaboración. Crea la primera desde una receta maestra.'}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Orden</TableHead>
                      <TableHead>Receta</TableHead>
                      <TableHead>Estado</TableHead>
                      <TableHead>Fecha prevista</TableHead>
                      <TableHead>Responsable</TableHead>
                      <TableHead className="text-right">Prevista</TableHead>
                      <TableHead className="text-right">Real</TableHead>
                      <TableHead>Lote producto</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visibles.map(o => (
                      <TableRow key={o.id} className={o.id === seleccionadaId ? 'bg-primary/5' : ''}>
                        <TableCell>
                          <button type="button" className="font-semibold text-primary hover:underline" onClick={() => setSeleccionadaId(o.id)}>{o.codigo}</button>
                        </TableCell>
                        <TableCell>{o.recetaCodigo} v{o.recetaVersion} · {o.recetaNombre}</TableCell>
                        <TableCell><Badge className={`${colorEstado[o.estado]} border-0`}>{etiquetaEstadoOrden(o.estado)}</Badge></TableCell>
                        <TableCell>{fechaHora(o.fechaPrevista)}</TableCell>
                        <TableCell>{o.responsable}</TableCell>
                        <TableCell className="text-right tabular-nums">{numero.format(o.cantidadPrevista)} {o.unidadPrevista}</TableCell>
                        <TableCell className="text-right tabular-nums">{o.cantidadReal !== undefined ? `${numero.format(o.cantidadReal)} ${o.unidadReal ?? o.unidadPrevista}` : '—'}</TableCell>
                        <TableCell>{o.loteProductoTerminado ?? '—'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
        </CardContent>
      </Card>

      {seleccionada && (
        <Card className="rounded-2xl">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle className="flex items-center gap-2">
                  Orden {seleccionada.codigo}
                  <Badge className={`${colorEstado[seleccionada.estado]} border-0`}>{etiquetaEstadoOrden(seleccionada.estado)}</Badge>
                </CardTitle>
                <CardDescription>
                  {seleccionada.recetaCodigo} v{seleccionada.recetaVersion} (rev. {seleccionada.recetaFechaRevision}) · {seleccionada.recetaNombre} · Estrategia {seleccionada.estrategia}
                </CardDescription>
              </div>
              <div className="flex flex-wrap gap-2">
                {seleccionada.estado === 'planificada' && (
                  <Button variant="outline" className="rounded-xl" onClick={() => void iniciar(seleccionada)}>
                    <Play className="mr-2 size-4" />Iniciar
                  </Button>
                )}
                {(seleccionada.estado === 'planificada' || seleccionada.estado === 'en_curso') && (
                  <>
                    <Button className="rounded-xl" onClick={() => setEjecutando(seleccionada)}>
                      <CheckCircle2 className="mr-2 size-4" />Ejecutar orden
                    </Button>
                    <Button variant="outline" className="rounded-xl text-red-700" onClick={() => void cancelar(seleccionada)}>
                      <X className="mr-2 size-4" />Cancelar
                    </Button>
                  </>
                )}
                {seleccionada.estado === 'completada' && (
                  <Button variant="outline" className="rounded-xl" asChild>
                    <Link to={`/trazabilidad?lote=${encodeURIComponent(seleccionada.loteProductoTerminado ?? '')}`}>Ver trazabilidad</Link>
                  </Button>
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 text-sm sm:grid-cols-3">
              <p><span className="font-medium text-muted-foreground">Fecha prevista:</span> {fechaHora(seleccionada.fechaPrevista)}</p>
              <p><span className="font-medium text-muted-foreground">Fecha real:</span> {fechaHora(seleccionada.fechaReal)}</p>
              <p><span className="font-medium text-muted-foreground">Responsable:</span> {seleccionada.responsable}</p>
              <p><span className="font-medium text-muted-foreground">Cantidad prevista:</span> {numero.format(seleccionada.cantidadPrevista)} {seleccionada.unidadPrevista}</p>
              <p><span className="font-medium text-muted-foreground">Cantidad real:</span> {seleccionada.cantidadReal !== undefined ? `${numero.format(seleccionada.cantidadReal)} ${seleccionada.unidadReal ?? seleccionada.unidadPrevista}` : '—'}</p>
              <p><span className="font-medium text-muted-foreground">Lote producto:</span> {seleccionada.loteProductoTerminado ?? '—'}</p>
              {seleccionada.condicionesConservacion && <p className="sm:col-span-3"><span className="font-medium text-muted-foreground">Conservación:</span> {seleccionada.condicionesConservacion}</p>}
              {seleccionada.fechaCaducidadProducto && (
                <p className="sm:col-span-3">
                  <span className="font-medium text-muted-foreground">{seleccionada.tipoFechaProducto === 'consumo_preferente' ? 'Consumo preferente' : 'Caducidad'}:</span>{' '}
                  {seleccionada.fechaCaducidadProducto.split('-').reverse().join('/')}
                  {seleccionada.justificacionVidaUtil ? ` — ${seleccionada.justificacionVidaUtil}` : ''}
                </p>
              )}
              {seleccionada.motivoCancelacion && <p className="sm:col-span-3 text-red-700"><span className="font-medium">Motivo de cancelación:</span> {seleccionada.motivoCancelacion}</p>}
              {seleccionada.origenMenuId && (
                <p className="sm:col-span-3">
                  <span className="font-medium text-muted-foreground">Origen:</span>{' '}
                  Menú «{seleccionada.origenMenuNombre}» · {seleccionada.origenMenuFecha?.split('-').reverse().join('/')} · {seleccionada.origenMenuComida}
                </p>
              )}
            </div>

            {disponibilidad.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm font-semibold">Disponibilidad de stock apto (aviso de planificación)</p>
                <ul className="space-y-1 text-sm">
                  {disponibilidad.map(d => (
                    <li key={d.materiaPrimaId} className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-1.5 ${d.suficiente ? '' : 'border-amber-300 bg-amber-50 text-amber-950'}`}>
                      <span>{d.nombre}: necesita {numero.format(d.cantidadNecesaria)} {d.unidad}</span>
                      <span className="tabular-nums">
                        {d.suficiente
                          ? `Libre ${numero.format(d.cantidadLibre)} ${d.unidad} (apto ${numero.format(d.cantidadApta)}${d.cantidadReservadaOtrasOrdenes > 0 ? `, reservado por otras órdenes ${numero.format(d.cantidadReservadaOtrasOrdenes)}` : ''})`
                          : `Faltan ${numero.format(d.faltante)} ${d.unidad} (libre ${numero.format(d.cantidadLibre)} de ${numero.format(d.cantidadApta)} aptos)`}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-muted-foreground">
                  La reserva es orientativa: dos órdenes planificadas pueden comprometer el mismo stock. La comprobación definitiva se hace al ejecutar la orden.
                </p>
              </div>
            )}

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="space-y-2">
                <p className="text-sm font-semibold">Ingredientes previstos</p>
                <ul className="space-y-1 text-sm">
                  {seleccionada.ingredientesPrevistos.map((ing, i) => (
                    <li key={`${ing.materiaPrimaId}-${i}`} className="flex justify-between rounded-lg border px-3 py-1.5">
                      <span>{ing.nombre}</span>
                      <span className="tabular-nums">{numero.format(ing.cantidad)} {ing.unidad}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="space-y-2">
                <p className="text-sm font-semibold">Lotes reales consumidos</p>
                {seleccionada.consumosReales?.length ? (
                  <ul className="space-y-1 text-sm">
                    {seleccionada.consumosReales.map((c, i) => (
                      <li key={`${c.loteId}-${i}`} className="flex justify-between rounded-lg border px-3 py-1.5">
                        <span>{c.nombre} · Lote {c.numeroLote}</span>
                        <span className="tabular-nums">{numero.format(c.cantidad)} {c.unidad}</span>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-sm text-muted-foreground">Sin consumos registrados todavía.</p>}
              </div>
            </div>

            {seleccionada.mermasReales && (
              <p className="text-sm"><span className="font-medium">Mermas reales:</span> {numero.format(seleccionada.mermasReales.cantidad)} {seleccionada.mermasReales.unidad}{seleccionada.mermasReales.descripcion ? ` — ${seleccionada.mermasReales.descripcion}` : ''}</p>
            )}
            {seleccionada.incidencias && (
              <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span><span className="font-medium">Incidencias:</span> {seleccionada.incidencias}</span>
              </p>
            )}
            {seleccionada.controles?.length ? (
              <div className="space-y-2">
                <p className="text-sm font-semibold">Controles de elaboración</p>
                <ul className="space-y-1 text-sm">
                  {seleccionada.controles.map((c, i) => (
                    <li key={i} className="rounded-lg border px-3 py-1.5">
                      <span className="font-medium">{c.nombre}:</span> {c.valor}{c.unidad ? ` ${c.unidad}` : ''}
                      {c.conforme !== undefined ? ` · ${c.conforme ? 'Conforme' : 'No conforme'}` : ''}
                      {c.observaciones ? ` · ${c.observaciones}` : ''}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {seleccionada.observaciones && <p className="text-sm text-muted-foreground">{seleccionada.observaciones}</p>}
          </CardContent>
        </Card>
      )}

      {creando && (
        <FormularioNuevaOrden
          recetas={recetas}
          establecimientos={establecimientos}
          onCerrar={() => setCreando(false)}
          onGuardado={async mensaje => {
            toast({ title: mensaje });
            setCreando(false);
            await cargar();
          }}
        />
      )}

      {ejecutando && (
        <FormularioEjecutarOrden
          orden={ejecutando}
          onCerrar={() => setEjecutando(null)}
          onGuardado={async mensaje => {
            toast({ title: mensaje });
            setEjecutando(null);
            await cargar();
          }}
        />
      )}

      <ConfirmacionDialog
        solicitud={confirmacion}
        onCancelar={() => { setConfirmacion(null); setAccionConfirmacion(null); }}
        onConfirmar={async texto => {
          const accion = accionConfirmacion;
          setConfirmacion(null); setAccionConfirmacion(null);
          if (accion) await accion(texto);
        }}
      />
    </div>
  );
}

/* ------------------------------ Nueva orden ------------------------------ */

function FormularioNuevaOrden({ recetas, establecimientos, onCerrar, onGuardado }: {
  recetas: Receta[];
  establecimientos: { id: string; nombre: string }[];
  onCerrar: () => void;
  onGuardado: (mensaje: string) => Promise<void>;
}) {
  const [establecimientoId, setEstablecimientoId] = useState(establecimientos.length === 1 ? establecimientos[0].id : '');
  const [recetaId, setRecetaId] = useState(recetas[0]?.id ?? '');
  const [fechaPrevista, setFechaPrevista] = useState(() => {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  });
  const [responsable, setResponsable] = useState('');
  const [cantidadPrevista, setCantidadPrevista] = useState('');
  const [modoCantidad, setModoCantidad] = useState<'peso' | 'unidades'>('peso');
  const [unidadesPrevistas, setUnidadesPrevistas] = useState('');
  const [estrategia, setEstrategia] = useState<'FEFO' | 'FIFO'>('FEFO');
  const [conservacion, setConservacion] = useState('');
  const [observaciones, setObservaciones] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  const recetaElegida = recetas.find(r => r.id === recetaId);

  useEffect(() => {
    if (recetaElegida?.pesoFinal !== undefined && !cantidadPrevista && modoCantidad === 'peso') {
      setCantidadPrevista(String(recetaElegida.pesoFinal));
    }
    if (recetaElegida?.pesoUnidad !== undefined && !unidadesPrevistas && modoCantidad === 'unidades') {
      setUnidadesPrevistas('1');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recetaId, modoCantidad]);

  async function guardar(e: FormEvent) {
    e.preventDefault();
    if (guardando) return;
    setGuardando(true); setError('');
    try {
      const cantidad = modoCantidad === 'unidades'
        ? Number(unidadesPrevistas.replace(',', '.')) * (recetaElegida?.pesoUnidad ?? 1)
        : Number(cantidadPrevista.replace(',', '.'));
      if (!Number.isFinite(cantidad) || cantidad <= 0) {
        throw new Error(modoCantidad === 'unidades'
          ? 'Indica un número de unidades válido (mayor que cero).'
          : 'Indica una cantidad prevista válida (mayor que cero).');
      }
      const orden = await ordenElaboracionService.crearOrden({
        establecimientoId,
        recetaId,
        fechaPrevista: fechaPrevista ? new Date(fechaPrevista).toISOString() : '',
        responsable: responsable.trim(),
        cantidadPrevista: cantidad,
        estrategia,
        condicionesConservacion: conservacion.trim() || undefined,
        observaciones: observaciones.trim() || undefined,
      });
      await onGuardado(`Orden ${orden.codigo} planificada desde ${orden.recetaCodigo} v${orden.recetaVersion}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear la orden de elaboración.');
    } finally { setGuardando(false); }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open) onCerrar(); }}>
      <DialogContent className="max-h-[92dvh] w-[calc(100%-1rem)] max-w-2xl overflow-y-auto rounded-2xl p-4 sm:p-6">
        <form onSubmit={guardar} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Nueva orden de elaboración</DialogTitle>
            <DialogDescription>
              Se escala la receta maestra a la cantidad prevista y se guarda la copia inmutable de la versión utilizada. El descuento de lotes se produce al ejecutar la orden.
            </DialogDescription>
          </DialogHeader>
          {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-sm font-medium">Establecimiento
              <select required className={SELECT} value={establecimientoId} onChange={e => setEstablecimientoId(e.target.value)}>
                <option value="">Selecciona…</option>
                {establecimientos.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
              </select>
            </label>
            <label className="space-y-1 text-sm font-medium">Receta maestra
              <select required className={SELECT} value={recetaId} onChange={e => setRecetaId(e.target.value)}>
                <option value="">Selecciona…</option>
                {recetas.map(r => <option key={r.id} value={r.id}>{r.codigo} · {r.nombre} (v{r.version})</option>)}
              </select>
            </label>
            <label className="space-y-1 text-sm font-medium">Fecha y hora previstas
              <Input required type="datetime-local" className="rounded-xl" value={fechaPrevista} onChange={e => setFechaPrevista(e.target.value)} />
            </label>
            <label className="space-y-1 text-sm font-medium">Responsable
              <Input required className="rounded-xl" value={responsable} onChange={e => setResponsable(e.target.value)} placeholder="Nombre del responsable" />
            </label>
            <label className="space-y-1 text-sm font-medium">Cantidad prevista</label>
            <div className="grid gap-2 sm:grid-cols-3">
              <label className="flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium">
                <input type="radio" name="modo-cantidad" checked={modoCantidad === 'peso'} onChange={() => setModoCantidad('peso')} /> Por peso
              </label>
              {recetaElegida?.pesoUnidad ? (
                <label className="flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium">
                  <input type="radio" name="modo-cantidad" checked={modoCantidad === 'unidades'} onChange={() => setModoCantidad('unidades')} /> Por unidades
                </label>
              ) : null}
            </div>
            {modoCantidad === 'peso' ? (
              <label className="space-y-1 text-sm font-medium">Cantidad prevista ({recetaElegida?.unidadFinal ?? 'g'})<Input required type="number" min="0" step="any" className="rounded-xl" value={cantidadPrevista} onChange={e => setCantidadPrevista(e.target.value)} /></label>
            ) : (
              <label className="space-y-1 text-sm font-medium">Número de unidades (1 unidad = {recetaElegida?.pesoUnidad ?? 0} {recetaElegida?.unidadFinal ?? 'g'})<Input required type="number" min="0" step="any" className="rounded-xl" value={unidadesPrevistas} onChange={e => setUnidadesPrevistas(e.target.value)} /></label>
            )}
            <label className="space-y-1 text-sm font-medium">Estrategia de consumo
              <select className={SELECT} value={estrategia} onChange={e => setEstrategia(e.target.value as 'FEFO' | 'FIFO')}>
                <option value="FEFO">FEFO (primero en caducar)</option>
                <option value="FIFO">FIFO (primero en entrar)</option>
              </select>
            </label>
            <label className="space-y-1 text-sm font-medium sm:col-span-2">Condiciones de conservación
              <Input className="rounded-xl" value={conservacion} onChange={e => setConservacion(e.target.value)} placeholder={recetaElegida?.condicionesConservacion ?? 'Ej.: refrigerado entre 0 y 4 °C'} />
            </label>
            <label className="space-y-1 text-sm font-medium sm:col-span-2">Observaciones
              <Textarea className="rounded-xl" value={observaciones} onChange={e => setObservaciones(e.target.value)} rows={2} />
            </label>
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" className="rounded-xl" onClick={onCerrar} disabled={guardando}>Cancelar</Button>
            <Button type="submit" className="rounded-xl" disabled={guardando}>{guardando ? 'Guardando…' : 'Planificar orden'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------ Ejecutar orden ------------------------------ */

interface ConsumoForm { loteId: string; cantidad: string }
interface ControlForm { nombre: string; valor: string; unidad: string; conforme: string; observaciones: string }

function FormularioEjecutarOrden({ orden, onCerrar, onGuardado }: {
  orden: OrdenElaboracion;
  onCerrar: () => void;
  onGuardado: (mensaje: string) => Promise<void>;
}) {
  const [cantidadReal, setCantidadReal] = useState(String(orden.cantidadPrevista));
  const [fechaReal, setFechaReal] = useState(() => {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  });
  const [mermaCantidad, setMermaCantidad] = useState('');
  const [mermaDescripcion, setMermaDescripcion] = useState('');
  const [incidencias, setIncidencias] = useState('');
  const [fechaCaducidad, setFechaCaducidad] = useState('');
  const [tipoFecha, setTipoFecha] = useState<'caducidad' | 'consumo_preferente'>('caducidad');
  const [justificacion, setJustificacion] = useState('');
  const [fuenteVidaUtil, setFuenteVidaUtil] = useState('');
  const [conservacion, setConservacion] = useState(orden.condicionesConservacion ?? '');
  const [consumos, setConsumos] = useState<ConsumoForm[]>([]);
  const [modoManual, setModoManual] = useState(false);
  const [seleccionLotes, setSeleccionLotes] = useState<Record<string, string>>({});
  const [controles, setControles] = useState<ControlForm[]>([{ nombre: '', valor: '', unidad: '', conforme: '', observaciones: '' }]);
  const [lotesPorMateria, setLotesPorMateria] = useState<Map<string, Lote[]>>(new Map());
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [lectorAbierto, setLectorAbierto] = useState(false);
  const [mensajeEscaneo, setMensajeEscaneo] = useState('');

  useEffect(() => {
    void (async () => {
      try {
        const { lotes } = await loteService.catalogo();
        const mapa = new Map<string, Lote[]>();
        for (const ing of orden.ingredientesPrevistos) {
          mapa.set(ing.materiaPrimaId, lotes.filter(l => l.materiaPrimaId === ing.materiaPrimaId && l.establecimientoId === orden.establecimientoId));
        }
        setLotesPorMateria(mapa);
        // Precarga: propone el reparto automático (FEFO/FIFO) como selección
        // inicial, para que el usuario solo tenga que cambiar lo que quiera.
        const propuesta: Record<string, string> = {};
        const consumido = new Map<string, number>();
        for (const ing of orden.ingredientesPrevistos) {
          const aptos = ordenarLotes((mapa.get(ing.materiaPrimaId) ?? []).filter(loteUtilizable), orden.estrategia);
          let restante = ing.cantidad;
          for (const lote of aptos) {
            if (restante <= 0) break;
            const disponible = lote.cantidadActual - (consumido.get(lote.id) ?? 0);
            if (disponible <= 0) continue;
            const cantidad = Math.min(restante, disponible);
            consumido.set(lote.id, (consumido.get(lote.id) ?? 0) + cantidad);
            restante = Number((restante - cantidad).toFixed(9));
            if (!propuesta[ing.materiaPrimaId]) propuesta[ing.materiaPrimaId] = lote.id;
          }
        }
        setSeleccionLotes(propuesta);
      } catch { /* se muestra el error al guardar */ }
    })();
  }, [orden]);

  // Escaneo en flujo: al leer un lote de la orden se añade (o se suma) como
  // consumo real con la cantidad prevista del ingrediente si aún no se indicó.
  function alEscanearLote(resultado: { tipo: string; id: string; titulo: string }) {
    setLectorAbierto(false);
    if (resultado.tipo !== 'lote') {
      setMensajeEscaneo(`El código «${resultado.titulo}» no es un lote de materia prima: no se ha añadido ningún consumo.`);
      return;
    }
    let encontrado: Lote | undefined;
    for (const lista of lotesPorMateria.values()) {
      const hallado = lista.find(l => l.id === resultado.id);
      if (hallado) { encontrado = hallado; break; }
    }
    if (!encontrado) {
      setMensajeEscaneo(`El lote «${resultado.titulo}» no pertenece a los ingredientes de esta orden o a este establecimiento: no se ha añadido.`);
      return;
    }
    const ingrediente = orden.ingredientesPrevistos.find(i => i.materiaPrimaId === encontrado!.materiaPrimaId);
    if (modoManual) {
      setSeleccionLotes(prev => ({ ...prev, [encontrado!.materiaPrimaId]: encontrado!.id }));
      setMensajeEscaneo(`Lote ${encontrado.numeroLote} seleccionado para ${ingrediente?.nombre ?? 'el ingrediente'}.`);
      return;
    }
    setConsumos(prev => {
      const existente = prev.findIndex(c => c.loteId === encontrado!.id);
      if (existente >= 0) {
        return prev.map((c, i) => i === existente
          ? { ...c, cantidad: String(Number(c.cantidad.replace(',', '.') || 0) + (ingrediente?.cantidad ?? 0)) }
          : c);
      }
      return [...prev, { loteId: encontrado!.id, cantidad: ingrediente ? String(ingrediente.cantidad) : '' }];
    });
    setMensajeEscaneo(`Lote ${encontrado.numeroLote} añadido como consumo real${ingrediente ? ` con la cantidad prevista (${ingrediente.cantidad} ${ingrediente.unidad})` : ''}. Ajusta la cantidad si procede.`);
  }

  async function guardar(e: FormEvent) {
    e.preventDefault();
    if (guardando) return;
    setGuardando(true); setError('');
    try {
      const consumosDatos = modoManual
        ? orden.ingredientesPrevistos.flatMap(ing => {
            const loteId = seleccionLotes[ing.materiaPrimaId];
            return loteId ? [{ loteId, cantidad: ing.cantidad }] : [];
          })
        : consumos
          .filter(c => c.loteId && c.cantidad.trim())
          .map(c => ({ loteId: c.loteId, cantidad: Number(c.cantidad.replace(',', '.')) }));
      const controlesDatos: ControlElaboracion[] = controles
        .filter(c => c.nombre.trim() || c.valor.trim())
        .map(c => ({
          nombre: c.nombre.trim() || 'Control',
          valor: c.valor.trim(),
          unidad: c.unidad.trim() || undefined,
          conforme: c.conforme === 'si' ? true : c.conforme === 'no' ? false : undefined,
          observaciones: c.observaciones.trim() || undefined,
          responsable: orden.responsable,
        }));
      const { orden: completada } = await ordenElaboracionService.ejecutarOrden(orden.id, {
        cantidadReal: Number(cantidadReal.replace(',', '.')),
        consumos: consumosDatos.length ? consumosDatos : undefined,
        mermasReales: mermaCantidad.trim()
          ? { cantidad: Number(mermaCantidad.replace(',', '.')), unidad: orden.unidadPrevista, descripcion: mermaDescripcion.trim() || undefined }
          : undefined,
        incidencias: incidencias.trim() || undefined,
        controles: controlesDatos.length ? controlesDatos : undefined,
        loteProductoTerminado: loteDesdeFecha(fechaReal ? new Date(fechaReal).toISOString() : undefined),
        fechaCaducidadProducto: fechaCaducidad || undefined,
        tipoFechaProducto: fechaCaducidad ? tipoFecha : undefined,
        justificacionVidaUtil: justificacion.trim() || undefined,
        fuenteVidaUtil: fuenteVidaUtil.trim() || undefined,
        condicionesConservacion: conservacion.trim() || undefined,
        fechaReal: fechaReal ? new Date(fechaReal).toISOString() : undefined,
      });
      await onGuardado(`Orden ${completada.codigo} ejecutada. Lote ${completada.loteProductoTerminado} incorporado al inventario.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo ejecutar la orden.');
    } finally { setGuardando(false); }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open) onCerrar(); }}>
      <DialogContent className="max-h-[92dvh] w-[calc(100%-1rem)] max-w-3xl overflow-y-auto rounded-2xl p-4 sm:p-6">
        <form onSubmit={guardar} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Ejecutar orden {orden.codigo}</DialogTitle>
            <DialogDescription>
              {orden.recetaCodigo} v{orden.recetaVersion} · {orden.recetaNombre}. Se descontarán las cantidades reales de los lotes aptos ({orden.estrategia}) y el producto terminado entrará en inventario con su foto nutricional, de coste y de alérgenos.
            </DialogDescription>
          </DialogHeader>
          {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-sm font-medium">Cantidad realmente elaborada ({orden.unidadPrevista})
              <Input required type="number" min="0" step="any" className="rounded-xl" value={cantidadReal} onChange={e => setCantidadReal(e.target.value)} />
            </label>
            <label className="space-y-1 text-sm font-medium">Lote del producto terminado
              <Input readOnly className="rounded-xl bg-muted/60" value={loteDesdeFecha(fechaReal ? new Date(fechaReal).toISOString() : undefined)} />
            </label>
            <label className="space-y-1 text-sm font-medium">Fecha y hora reales
              <Input type="datetime-local" className="rounded-xl" value={fechaReal} onChange={e => setFechaReal(e.target.value)} />
            </label>
            <label className="space-y-1 text-sm font-medium">Condiciones de conservación
              <Input className="rounded-xl" value={conservacion} onChange={e => setConservacion(e.target.value)} />
            </label>
          </div>

          <div className="space-y-2 rounded-xl border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold">Lotes de las materias primas</p>
              <Button type="button" variant="outline" size="sm" className="rounded-lg" onClick={() => { setMensajeEscaneo(''); setLectorAbierto(true); }}>
                <ScanBarcode className="mr-1.5 size-4" />Escanear lote
              </Button>
            </div>
            <label className="flex cursor-pointer items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 size-4 accent-primary"
                checked={modoManual}
                onChange={e => setModoManual(e.target.checked)}
              />
              <span>
                <span className="font-medium">Elegir los lotes manualmente</span>
                <span className="block text-xs text-muted-foreground">
                  Si lo dejas desmarcado, se descuentan las cantidades previstas con la estrategia {orden.estrategia} (automático).
                  Si lo marcas, elige el lote de cada ingrediente: se descontará la cantidad prevista de ese lote.
                  Los lotes caducados, rechazados o bloqueados aparecen deshabilitados con el motivo.
                </span>
              </span>
            </label>
            {mensajeEscaneo && <p role="status" className="rounded-lg bg-muted/60 px-3 py-2 text-xs">{mensajeEscaneo}</p>}
            {modoManual ? (
              <div className="space-y-2">
                {orden.ingredientesPrevistos.map(ing => {
                  const lotesIng = ordenarLotes(lotesPorMateria.get(ing.materiaPrimaId) ?? [], orden.estrategia);
                  const seleccionado = lotesIng.find(l => l.id === seleccionLotes[ing.materiaPrimaId]);
                  return (
                    <div key={ing.materiaPrimaId} className="grid min-w-0 gap-1.5 rounded-lg border p-2 sm:grid-cols-[minmax(0,180px)_minmax(0,1fr)] sm:items-center">
                      <p className="text-sm">
                        <span className="font-medium">{ing.nombre}</span>
                        <span className="block text-xs text-muted-foreground">Necesita {numero.format(ing.cantidad)} {ing.unidad}</span>
                      </p>
                      <div className="min-w-0">
                        <select
                          className={SELECT}
                          aria-label={`Lote de ${ing.nombre}`}
                          value={seleccionLotes[ing.materiaPrimaId] ?? ''}
                          onChange={e => setSeleccionLotes(prev => ({ ...prev, [ing.materiaPrimaId]: e.target.value }))}
                        >
                          <option value="">Selecciona lote…</option>
                          {lotesIng.map(l => {
                            const utilizable = loteUtilizable(l);
                            const motivo = utilizable ? null : motivoNoUtilizable(l);
                            return (
                              <option key={l.id} value={l.id} disabled={!utilizable}>
                                Lote {l.numeroLote} · {numero.format(l.cantidadActual)} {l.unidad} disp. · {etiquetaFechaLote(l)} {fechaCorta(l.fechaCaducidad)}{motivo ? ` · ${motivo}` : ''}
                              </option>
                            );
                          })}
                        </select>
                        {seleccionado && (
                          <p className="mt-1 text-xs text-muted-foreground">
                            Disponible: {numero.format(seleccionado.cantidadActual)} {seleccionado.unidad} · {etiquetaFechaLote(seleccionado)}: {fechaCorta(seleccionado.fechaCaducidad)}
                            {seleccionado.fechaLimiteTrasApertura ? ` · Límite tras apertura: ${fechaCorta(seleccionado.fechaLimiteTrasApertura)}` : ''}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
                <p className="text-xs text-muted-foreground">
                  Si un ingrediente necesita más de lo que tiene el lote elegido, el resto se completa automáticamente con la estrategia {orden.estrategia}.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">
                  Modo automático ({orden.estrategia}): se descuentan las cantidades previstas de los lotes aptos.
                  También puedes escanear el QR de un lote para añadirlo como consumo real con la cantidad prevista del ingrediente.
                </p>
                {consumos.map((c, idx) => (
                  <div key={idx} className="grid gap-2 sm:grid-cols-[1fr_140px_auto]">
                    <select className={SELECT} aria-label={`Lote del consumo ${idx + 1}`} value={c.loteId} onChange={e => setConsumos(prev => prev.map((p, i) => i === idx ? { ...p, loteId: e.target.value } : p))}>
                      <option value="">Selecciona lote…</option>
                      {orden.ingredientesPrevistos.flatMap(ing =>
                        (lotesPorMateria.get(ing.materiaPrimaId) ?? []).map(l => (
                          <option key={l.id} value={l.id}>{ing.nombre} · Lote {l.numeroLote} · {numero.format(l.cantidadActual)} {l.unidad} · {etiquetaFechaLote(l)} {fechaCorta(l.fechaCaducidad)}</option>
                        )),
                      )}
                    </select>
                    <Input type="number" min="0" step="any" className="rounded-xl" aria-label={`Cantidad real del consumo ${idx + 1}`} placeholder="Cantidad real" value={c.cantidad} onChange={e => setConsumos(prev => prev.map((p, i) => i === idx ? { ...p, cantidad: e.target.value } : p))} />
                    <Button type="button" variant="outline" size="sm" className="rounded-lg" onClick={() => setConsumos(prev => prev.filter((_, i) => i !== idx))}><X className="size-3.5" /></Button>
                  </div>
                ))}
                <Button type="button" variant="outline" size="sm" className="rounded-lg" onClick={() => setConsumos(prev => [...prev, { loteId: '', cantidad: '' }])}>
                  <Plus className="mr-1 size-3.5" />Añadir consumo real
                </Button>
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-sm font-medium">Mermas reales ({orden.unidadPrevista})
              <Input type="number" min="0" step="any" className="rounded-xl" value={mermaCantidad} onChange={e => setMermaCantidad(e.target.value)} placeholder="0 si no hay mermas" />
            </label>
            <label className="space-y-1 text-sm font-medium">Descripción de las mermas
              <Input className="rounded-xl" value={mermaDescripcion} onChange={e => setMermaDescripcion(e.target.value)} placeholder="Ej.: recortes y evaporación" />
            </label>
            <label className="space-y-1 text-sm font-medium sm:col-span-2">Incidencias
              <Textarea className="rounded-xl" value={incidencias} onChange={e => setIncidencias(e.target.value)} rows={2} placeholder="Incidencias durante la elaboración, si las hay…" />
            </label>
          </div>

          <div className="space-y-2 rounded-xl border p-3">
            <p className="flex items-center gap-2 text-sm font-semibold"><CalendarClock className="size-4 text-primary" aria-hidden="true" />Fecha del producto terminado</p>
            <p className="text-xs text-muted-foreground">
              No se asigna automáticamente ninguna vida útil. La fecha solo se fija si aportas la justificación y la fuente documentadas.
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="space-y-1 text-xs font-medium">Fecha de caducidad o consumo preferente
                <Input type="date" className="rounded-xl" value={fechaCaducidad} onChange={e => setFechaCaducidad(e.target.value)} />
              </label>
              <label className="space-y-1 text-xs font-medium">Tipo de fecha
                <select className={SELECT} value={tipoFecha} onChange={e => setTipoFecha(e.target.value as 'caducidad' | 'consumo_preferente')}>
                  <option value="caducidad">Caducidad</option>
                  <option value="consumo_preferente">Consumo preferente</option>
                </select>
              </label>
              <label className="space-y-1 text-xs font-medium">Justificación documentada
                <Input className="rounded-xl" value={justificacion} onChange={e => setJustificacion(e.target.value)} placeholder="Ej.: estudio de vida útil interno" />
              </label>
              <label className="space-y-1 text-xs font-medium">Fuente del criterio
                <Input className="rounded-xl" value={fuenteVidaUtil} onChange={e => setFuenteVidaUtil(e.target.value)} placeholder="Documento / informe que lo respalda" />
              </label>
            </div>
          </div>

          <div className="space-y-2 rounded-xl border p-3">
            <p className="text-sm font-semibold">Controles de elaboración</p>
            {controles.map((c, idx) => (
              <div key={idx} className="grid gap-2 sm:grid-cols-[1fr_120px_90px_130px]">
                <Input className="rounded-xl" aria-label={`Nombre del control ${idx + 1}`} placeholder="Ej.: temperatura del horno" value={c.nombre} onChange={e => setControles(prev => prev.map((p, i) => i === idx ? { ...p, nombre: e.target.value } : p))} />
                <Input className="rounded-xl" aria-label={`Valor del control ${idx + 1}`} placeholder="Valor" value={c.valor} onChange={e => setControles(prev => prev.map((p, i) => i === idx ? { ...p, valor: e.target.value } : p))} />
                <Input className="rounded-xl" aria-label={`Unidad del control ${idx + 1}`} placeholder="Unidad" value={c.unidad} onChange={e => setControles(prev => prev.map((p, i) => i === idx ? { ...p, unidad: e.target.value } : p))} />
                <select className={SELECT} aria-label={`Conformidad del control ${idx + 1}`} value={c.conforme} onChange={e => setControles(prev => prev.map((p, i) => i === idx ? { ...p, conforme: e.target.value } : p))}>
                  <option value="">Sin valorar</option>
                  <option value="si">Conforme</option>
                  <option value="no">No conforme</option>
                </select>
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" className="rounded-lg" onClick={() => setControles(prev => [...prev, { nombre: '', valor: '', unidad: '', conforme: '', observaciones: '' }])}>
              <Plus className="mr-1 size-3.5" />Añadir control
            </Button>
          </div>

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" className="rounded-xl" onClick={onCerrar} disabled={guardando}>Cancelar</Button>
            <Button type="submit" className="rounded-xl" disabled={guardando}>{guardando ? 'Ejecutando…' : 'Ejecutar orden'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>

      <Dialog open={lectorAbierto} onOpenChange={setLectorAbierto}>
        <DialogContent className="max-h-[92dvh] w-[calc(100%-1rem)] max-w-lg overflow-y-auto rounded-2xl p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle>Escanear lote para la orden {orden.codigo}</DialogTitle>
            <DialogDescription>
              Lee el QR de un lote de materia prima con la cámara, usa el escáner USB o escribe su código. Si el lote pertenece a los ingredientes de esta orden, se añadirá como consumo real.
            </DialogDescription>
          </DialogHeader>
          {lectorAbierto && <LectorCodigo onEncontrado={alEscanearLote} />}
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}
