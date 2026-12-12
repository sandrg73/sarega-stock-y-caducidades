import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { EstadoSanitarioLote, Establecimiento, Lote, Movimiento } from '@/db/schema';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ESTADO_SANITARIO_LABEL, loteService } from '@/lib/services/loteService';
import { DEFINICIONES_MOVIMIENTO, etiquetaMovimiento } from '@/lib/services/movimientoService';
import type { SubtipoMovimiento } from '@/db/schema';
import { crearUbicacion } from '@/lib/services/organizacionService';
import { diasHasta, hoyCalendario } from '@/lib/fechasLote';
import { motivoNoUtilizable } from '@/services/stockService';
import { DocumentosRelacionados } from '@/components/DocumentosRelacionados';

type Catalogo = Awaited<ReturnType<typeof loteService.catalogo>>;
export type ModoLote = 'alta' | 'ficha' | 'movimiento';
const selector = 'h-10 w-full rounded-xl border border-input bg-background px-3 text-sm';
const formato = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 9 });

export function LoteFicha({ modo, lote, catalogo, onCerrar, onGuardar, onUbicacionCreada }: { modo: ModoLote; lote?: Lote; catalogo: Catalogo; onCerrar: () => void; onGuardar: (mensaje: string) => void; onUbicacionCreada: (sede: Establecimiento) => void }) {
  const productos = catalogo.materias.filter(m => m.activa && !m.deletedAt);
  const establecimientos = catalogo.establecimientos.filter(e => e.activo && !e.deletedAt);
  const proveedores = catalogo.proveedores.filter(p => p.activo && !p.deletedAt);
  const [productoId, setProductoId] = useState('');
  const producto = productos.find(m => m.id === productoId);
  const [proveedorId, setProveedorId] = useState('');
  const [establecimientoId, setEstablecimientoId] = useState(establecimientos.length === 1 ? establecimientos[0].id : '');
  const [numeroLote, setNumeroLote] = useState(lote?.numeroLote ?? '');
  const [fechaEntrada, setFechaEntrada] = useState(hoyCalendario());
  const [vencimiento, setVencimiento] = useState('');
  const [tipoFecha, setTipoFecha] = useState<NonNullable<Lote['tipoFecha']>>('caducidad');
  const [ubicacion, setUbicacion] = useState(lote?.ubicacion ?? '');
  const [almacenId, setAlmacenId] = useState(lote?.almacenId ?? '');
  const [zonaId, setZonaId] = useState(lote?.zonaId ?? '');
  const sede = establecimientos.find(e => e.id === (lote?.establecimientoId ?? establecimientoId));
  const almacenes = sede?.almacenes ?? [];
  const almacen = almacenes.find(a => a.id === almacenId);
  const [temperatura, setTemperatura] = useState(lote?.temperatura?.toString() ?? '');
  const [observaciones, setObservaciones] = useState(lote?.observaciones ?? '');
  const [coste, setCoste] = useState('');
  const [cantidad, setCantidad] = useState('');
  const [estado, setEstado] = useState<'disponible' | 'reservado'>('disponible');
  const [accion, setAccion] = useState<'salida' | 'merma' | 'ajuste'>('salida');
  const [subtipoMov, setSubtipoMov] = useState<SubtipoMovimiento>('consumo');
  const [destinoMov, setDestinoMov] = useState('');
  const [fechaMov, setFechaMov] = useState(() => { const d = new Date(); const pad = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; });
  const [estrategia, setEstrategia] = useState<'FEFO' | 'FIFO' | 'lote'>('FEFO');
  const [estadoSanitario, setEstadoSanitario] = useState<EstadoSanitarioLote>(lote?.estadoSanitario ?? 'apto');
  const [motivoSanitario, setMotivoSanitario] = useState('');
  const [fechaApertura, setFechaApertura] = useState(lote?.fechaApertura ?? '');
  const [fechaLimiteApertura, setFechaLimiteApertura] = useState(lote?.fechaLimiteTrasApertura ?? '');
  const [evaluarPreferente, setEvaluarPreferente] = useState(false);
  const [resultadoEvaluacion, setResultadoEvaluacion] = useState<'autorizado' | 'no_autorizado'>('autorizado');
  const [motivoEvaluacion, setMotivoEvaluacion] = useState('');
  const [responsableEvaluacion, setResponsableEvaluacion] = useState('');
  const [motivo, setMotivo] = useState('');
  const [responsable, setResponsable] = useState('');
  const [historial, setHistorial] = useState<Movimiento[]>();
  const [errorHistorial, setErrorHistorial] = useState(false);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [editorUbicacion, setEditorUbicacion] = useState<'almacen' | 'zona'>();
  const [nombreUbicacion, setNombreUbicacion] = useState('');
  const [errorUbicacion, setErrorUbicacion] = useState('');
  const [creandoUbicacion, setCreandoUbicacion] = useState(false);
  const [avisoUbicacion, setAvisoUbicacion] = useState('');

  function abrirUbicacion(tipo: 'almacen' | 'zona') {
    setNombreUbicacion(''); setErrorUbicacion(''); setAvisoUbicacion(''); setEditorUbicacion(tipo);
  }

  async function guardarUbicacion() {
    if (!sede || !editorUbicacion || creandoUbicacion || !nombreUbicacion.trim() || (editorUbicacion === 'zona' && !almacen)) return;
    setCreandoUbicacion(true); setErrorUbicacion('');
    try {
      const resultado = await crearUbicacion(sede, nombreUbicacion, editorUbicacion === 'zona' ? almacen?.id : undefined);
      onUbicacionCreada(resultado.sede);
      if (editorUbicacion === 'almacen') { setAlmacenId(resultado.id); setZonaId(''); }
      else setZonaId(resultado.id);
      setAvisoUbicacion(`${editorUbicacion === 'almacen' ? 'Almacén creado y seleccionado' : 'Zona creada y seleccionada'}. Guarda el lote para asignarle esta ubicación.`);
      setEditorUbicacion(undefined);
    } catch (e) { setErrorUbicacion(e instanceof Error ? e.message : 'No se pudo crear la ubicación.'); }
    finally { setCreandoUbicacion(false); }
  }

  useEffect(() => {
    if (modo !== 'ficha' || !lote) return;
    let vigente = true;
    loteService.historial(lote.id).then(datos => { if (vigente) setHistorial(datos); }).catch(() => { if (vigente) setErrorHistorial(true); });
    return () => { vigente = false; };
  }, [lote, modo]);

  async function guardar(e: FormEvent) {
    e.preventDefault();
    if (guardando || editorUbicacion) return;
    setGuardando(true); setError('');
    try {
      const campos = { numeroLote, almacenId: almacenId || undefined, zonaId: zonaId || undefined, ubicacion: ubicacion.trim(), observaciones: observaciones.trim(), temperatura: temperatura === '' ? undefined : Number(temperatura) };
      if (modo === 'alta') {
        if (!producto || !proveedorId) throw new Error('Selecciona el producto y el proveedor.');
        await loteService.create({ ...campos, establecimientoId, materiaPrimaId: producto.id, proveedorId, unidad: producto.unidad, fechaEntrada,
          fechaCaducidad: vencimiento, tipoFecha, cantidad: Number(cantidad), costeUnitario: coste === '' ? undefined : Number(coste), estado, usuarioId: responsable.trim(),
          fechaApertura: fechaApertura || undefined, fechaLimiteTrasApertura: fechaLimiteApertura || undefined });
        onGuardar('Lote y entrada registrados');
      } else if (lote && modo === 'ficha') {
        const sanitarioCambia = estadoSanitario !== (lote.estadoSanitario ?? 'apto');
        if (sanitarioCambia && !motivoSanitario.trim()) throw new Error('Indica el motivo del cambio de estado sanitario.');
        if (evaluarPreferente && (!motivoEvaluacion.trim() || !responsableEvaluacion.trim())) throw new Error('Indica el motivo y el responsable de la evaluación de consumo preferente.');
        await loteService.update(lote.id, { ...campos, fechaApertura: fechaApertura || undefined, fechaLimiteTrasApertura: fechaLimiteApertura || undefined, estadoSanitario, motivoEstadoSanitario: sanitarioCambia ? motivoSanitario.trim() : undefined, responsable: responsable.trim() || undefined,
          evaluacionConsumoPreferente: evaluarPreferente ? { resultado: resultadoEvaluacion, motivo: motivoEvaluacion.trim(), responsable: responsableEvaluacion.trim() } : undefined });
        onGuardar('Ficha de lote actualizada');
      } else if (lote) {
        await loteService.movimiento(lote, accion, Number(cantidad), motivo, responsable, estrategia, { subtipo: subtipoMov, destino: destinoMov.trim() || undefined, fecha: fechaMov ? new Date(fechaMov).toISOString() : undefined });
        onGuardar('Movimiento registrado. El stock se ha actualizado.');
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo guardar la operación.'); }
    finally { setGuardando(false); }
  }

  const total = (tipo: Movimiento['tipo']) => formato.format((historial ?? []).filter(m => m.tipo === tipo && m.cantidad < 0).reduce((s,m) => s - m.cantidad, 0));
  return <DialogContent className="max-h-[92dvh] w-[calc(100%-1rem)] max-w-3xl overflow-y-auto rounded-2xl p-4 sm:p-6">
    <DialogHeader>
      <DialogTitle>{modo === 'alta' ? 'Nuevo lote' : modo === 'movimiento' ? 'Registrar movimiento' : 'Ficha del lote'}</DialogTitle>
      <DialogDescription>{modo === 'alta' ? 'El alta crea un movimiento de entrada y un identificador interno único.' : `${lote?.numeroLote} · ${catalogo.materias.find(m => m.id === lote?.materiaPrimaId)?.nombre ?? 'Producto no disponible'}`}</DialogDescription>
    </DialogHeader>
    <form onSubmit={guardar} className="space-y-4">
      {modo === 'alta' && <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm font-medium">Producto<select className={selector} required value={productoId} onChange={e => { const p = productos.find(m => m.id === e.target.value); setProductoId(e.target.value); setProveedorId(proveedores.some(pr => pr.id === p?.proveedorPreferidoId) ? p?.proveedorPreferidoId ?? '' : ''); setTipoFecha(p?.tipoFecha ?? 'caducidad'); }}><option value="">Seleccionar producto</option>{productos.map(m => <option value={m.id} key={m.id}>{m.nombre}</option>)}</select></label>
        <label className="space-y-1 text-sm font-medium">Proveedor<select className={selector} required value={proveedorId} onChange={e => setProveedorId(e.target.value)}><option value="">Seleccionar proveedor</option>{proveedores.map(p => <option value={p.id} key={p.id}>{p.nombre}</option>)}</select></label>
        <label className="space-y-1 text-sm font-medium">Establecimiento<select className={selector} required disabled={!!editorUbicacion} value={establecimientoId} onChange={e => { setEstablecimientoId(e.target.value); setAlmacenId(''); setZonaId(''); setAvisoUbicacion(''); }}><option value="">Seleccionar establecimiento</option>{establecimientos.map(p => <option value={p.id} key={p.id}>{p.nombre}</option>)}</select></label>
        <label className="space-y-1 text-sm font-medium">Cantidad inicial {producto && `(${producto.unidad})`}<Input className="rounded-xl" type="number" step="any" min="0" required value={cantidad} onChange={e => setCantidad(e.target.value)} /></label>
        <label className="space-y-1 text-sm font-medium">Fecha de entrada<Input className="rounded-xl" type="date" required value={fechaEntrada} onChange={e => setFechaEntrada(e.target.value)} /></label>
        <label className="space-y-1 text-sm font-medium">Tipo de vencimiento<select className={selector} value={tipoFecha} onChange={e => setTipoFecha(e.target.value === 'consumo_preferente' ? 'consumo_preferente' : 'caducidad')}><option value="caducidad">Caducidad</option><option value="consumo_preferente">Consumo preferente</option></select></label>
        <label className="space-y-1 text-sm font-medium">Fecha de vencimiento<Input className="rounded-xl" type="date" required min={fechaEntrada} value={vencimiento} onChange={e => setVencimiento(e.target.value)} /></label>
        <label className="space-y-1 text-sm font-medium">Fecha de apertura (si ya está abierto)<Input className="rounded-xl" type="date" min={fechaEntrada} max={vencimiento || undefined} value={fechaApertura} onChange={e => setFechaApertura(e.target.value)} /></label>
        <label className="space-y-1 text-sm font-medium">Límite de utilización tras apertura<Input className="rounded-xl" type="date" min={fechaApertura || fechaEntrada} max={vencimiento || undefined} value={fechaLimiteApertura} onChange={e => setFechaLimiteApertura(e.target.value)} /></label>
        <label className="space-y-1 text-sm font-medium">Estado inicial<select className={selector} value={estado} onChange={e => setEstado(e.target.value === 'reservado' ? 'reservado' : 'disponible')}><option value="disponible">Disponible</option><option value="reservado">Bloqueado</option></select></label>
        <label className="space-y-1 text-sm font-medium">Coste unitario (€)<Input className="rounded-xl" type="number" min="0" step="any" value={coste} onChange={e => setCoste(e.target.value)} /></label>
        <label className="space-y-1 text-sm font-medium">Responsable<Input className="rounded-xl" required value={responsable} onChange={e => setResponsable(e.target.value)} /></label>
      </div>}
      {modo !== 'movimiento' && <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm font-medium">Número de lote del proveedor<Input className="rounded-xl" required value={numeroLote} onChange={e => setNumeroLote(e.target.value)} /></label>
        <label className="space-y-1 text-sm font-medium">Temperatura (°C)<Input className="rounded-xl" type="number" step="any" value={temperatura} onChange={e => setTemperatura(e.target.value)} /></label>
        {modo === 'ficha' && <>
          <label className="space-y-1 text-sm font-medium">Estado sanitario<select className={selector} value={estadoSanitario} onChange={e => setEstadoSanitario(e.target.value as EstadoSanitarioLote)}>{(Object.keys(ESTADO_SANITARIO_LABEL) as EstadoSanitarioLote[]).map(k => <option key={k} value={k}>{ESTADO_SANITARIO_LABEL[k]}</option>)}</select></label>
          {estadoSanitario !== (lote?.estadoSanitario ?? 'apto') && <label className="space-y-1 text-sm font-medium">Motivo del cambio sanitario<Input className="rounded-xl" required value={motivoSanitario} onChange={e => setMotivoSanitario(e.target.value)} placeholder="Ej.: envase deteriorado en revisión" /></label>}
          <label className="space-y-1 text-sm font-medium">Responsable del cambio<Input className="rounded-xl" value={responsable} onChange={e => setResponsable(e.target.value)} placeholder="Nombre de quien registra el cambio" /></label>
          <label className="space-y-1 text-sm font-medium">Fecha de apertura del envase<Input className="rounded-xl" type="date" min={lote?.fechaEntrada} max={lote?.fechaCaducidad} value={fechaApertura} onChange={e => setFechaApertura(e.target.value)} /></label>
          <label className="space-y-1 text-sm font-medium">Límite de utilización tras apertura<Input className="rounded-xl" type="date" min={fechaApertura || lote?.fechaEntrada} max={lote?.fechaCaducidad} value={fechaLimiteApertura} onChange={e => setFechaLimiteApertura(e.target.value)} /></label>
          {fechaLimiteApertura && <p className="text-sm text-muted-foreground sm:col-span-2">Días restantes tras apertura: {diasHasta(fechaLimiteApertura) < 0 ? `superado hace ${Math.abs(diasHasta(fechaLimiteApertura))} días (bloqueado)` : `${diasHasta(fechaLimiteApertura)} días`}</p>}
        </>}
        <fieldset className="grid gap-3 rounded-xl border bg-muted/25 p-3 sm:col-span-2 sm:grid-cols-2">
          <legend className="px-1 text-sm font-semibold">Ubicación {sede && `· ${sede.nombre}`}</legend>
          <label className="space-y-1 text-sm font-medium">Almacén<select className={selector} value={almacenId} disabled={!sede || (!almacenes.length && !almacenId) || !!editorUbicacion} onChange={e => { setAlmacenId(e.target.value); setZonaId(''); setAvisoUbicacion(''); }}>
            <option value="">{!sede ? 'Selecciona un establecimiento' : almacenes.length || almacenId ? 'Sin almacén asignado' : 'No hay almacenes configurados'}</option>
            {almacenId && !almacen && <option value={almacenId} disabled>Almacén no disponible</option>}
            {almacenes.map(a => <option key={a.id} value={a.id}>{a.nombre}</option>)}
          </select></label>
          <label className="space-y-1 text-sm font-medium">Zona<select className={selector} value={zonaId} disabled={!almacen?.zonas.length && !zonaId || !!editorUbicacion} onChange={e => { setZonaId(e.target.value); setAvisoUbicacion(''); }}>
            <option value="">{!almacen ? 'Selecciona un almacén' : almacen.zonas.length ? 'Sin zona asignada' : 'No hay zonas configuradas'}</option>
            {zonaId && !almacen?.zonas.some(z => z.id === zonaId) && <option value={zonaId} disabled>Zona no disponible</option>}
            {almacen?.zonas.map(z => <option key={z.id} value={z.id}>{z.nombre}</option>)}
          </select></label>
          {sede && !editorUbicacion && <div className="flex flex-wrap gap-2 sm:col-span-2">
            {!almacenes.length && <p className="w-full text-sm text-muted-foreground">Este establecimiento aún no tiene almacenes. Crea uno para poder asignarle una zona.</p>}
            <Button type="button" size="sm" variant="outline" className="rounded-xl" disabled={guardando} onClick={() => abrirUbicacion('almacen')}>Crear almacén</Button>
            {almacen && <Button type="button" size="sm" variant="outline" className="rounded-xl" disabled={guardando} onClick={() => abrirUbicacion('zona')}>Crear zona</Button>}
          </div>}
          {editorUbicacion && <div className="space-y-2 rounded-xl border bg-background p-3 sm:col-span-2">
            <label className="grid gap-1 text-sm font-medium">{editorUbicacion === 'almacen' ? 'Nombre del almacén' : 'Nombre de la zona'}
              <Input autoFocus className="rounded-xl" value={nombreUbicacion} disabled={creandoUbicacion} onChange={e => setNombreUbicacion(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); void guardarUbicacion(); } }} />
            </label>
            {errorUbicacion && <p role="alert" className="text-sm text-destructive">{errorUbicacion}</p>}
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" className="rounded-xl" disabled={creandoUbicacion || !nombreUbicacion.trim()} onClick={() => void guardarUbicacion()}>{creandoUbicacion ? 'Creando…' : editorUbicacion === 'almacen' ? 'Guardar almacén' : 'Guardar zona'}</Button>
              <Button type="button" size="sm" variant="ghost" className="rounded-xl" disabled={creandoUbicacion} onClick={() => setEditorUbicacion(undefined)}>Cancelar creación</Button>
            </div>
          </div>}
          {avisoUbicacion && <p role="status" className="text-sm text-primary sm:col-span-2">{avisoUbicacion}</p>}
          <label className="space-y-1 text-sm font-medium sm:col-span-2">Detalle de ubicación (opcional)<Input className="rounded-xl" value={ubicacion} onChange={e => setUbicacion(e.target.value)} placeholder="Ej.: estante superior" /></label>
        </fieldset>
        <label className="space-y-1 text-sm font-medium sm:col-span-2">Observaciones<Textarea className="rounded-xl" value={observaciones} onChange={e => setObservaciones(e.target.value)} /></label>
      </div>}
      {modo === 'movimiento' && <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm font-medium">Tipo de movimiento<select className={selector} value={subtipoMov} onChange={e => { const s = e.target.value as SubtipoMovimiento; setSubtipoMov(s); setAccion(s === 'consumo' || s === 'venta' ? 'salida' : s === 'ajuste' ? 'ajuste' : 'merma'); if (s !== 'consumo' && s !== 'venta') setEstrategia('lote'); setDestinoMov(DEFINICIONES_MOVIMIENTO.find(d => d.subtipo === s)?.destinoSugerido ?? ''); }}>{DEFINICIONES_MOVIMIENTO.filter(d => d.subtipo !== 'traslado').map(d => <option key={d.subtipo} value={d.subtipo}>{d.etiqueta}{d.esPerdida ? ' · pérdida' : ''}</option>)}</select></label>
        {accion === 'salida' && <label className="space-y-1 text-sm font-medium">Selección del lote<select className={selector} value={estrategia} onChange={e => setEstrategia(e.target.value as typeof estrategia)}><option value="FEFO">FEFO · primero en vencer</option><option value="FIFO">FIFO · primero en entrar</option><option value="lote">Solo este lote</option></select></label>}
        <label className="space-y-1 text-sm font-medium">{accion === 'ajuste' ? 'Nueva existencia total' : 'Cantidad a descontar'} ({lote?.unidad})<Input className="rounded-xl" type="number" min="0" step="any" required value={cantidad} onChange={e => setCantidad(e.target.value)} /></label>
        <label className="space-y-1 text-sm font-medium">Fecha y hora<Input className="rounded-xl" type="datetime-local" required value={fechaMov} onChange={e => setFechaMov(e.target.value)} /></label>
        <label className="space-y-1 text-sm font-medium">Responsable<Input className="rounded-xl" required value={responsable} onChange={e => setResponsable(e.target.value)} /></label>
        <label className="space-y-1 text-sm font-medium">Destino<Input className="rounded-xl" value={destinoMov} onChange={e => setDestinoMov(e.target.value)} placeholder="Ej.: cliente, proveedor, gestor de residuos…" /></label>
        <label className="space-y-1 text-sm font-medium sm:col-span-2">Motivo<Textarea className="rounded-xl" required value={motivo} onChange={e => setMotivo(e.target.value)} /></label>
        {DEFINICIONES_MOVIMIENTO.find(d => d.subtipo === subtipoMov)?.esPerdida && <p role="status" className="rounded-xl bg-red-50 p-3 text-sm text-red-900 sm:col-span-2">Este movimiento se contabiliza como <strong>pérdida económica</strong> y se valorará al coste unitario del lote{lote?.costeUnitario !== undefined ? ` (${new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(lote.costeUnitario)}/unidad)` : ''}.</p>}
        <p className="text-sm text-muted-foreground sm:col-span-2">{accion === 'salida' && estrategia !== 'lote' ? 'Se usan solo lotes aptos del mismo producto y establecimiento. Si no alcanza el stock, no se registra ningún consumo.' : `Existencia registrada de este lote: ${formato.format(lote?.cantidadActual ?? 0)} ${lote?.unidad ?? ''}.`}</p>
        {accion !== 'ajuste' && cantidad && Number(cantidad) > (lote?.cantidadActual ?? 0) && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive sm:col-span-2">La cantidad supera la existencia registrada ({formato.format(lote?.cantidadActual ?? 0)} {lote?.unidad}). No se permiten existencias negativas.</p>}
      </div>}
      {modo === 'ficha' && lote && lote.tipoFecha === 'consumo_preferente' && diasHasta(lote.fechaCaducidad) < 0 && <section className="space-y-3 rounded-xl border border-yellow-300 bg-yellow-50 p-3">
        <h3 className="font-semibold text-yellow-900">Consumo preferente superado</h3>
        <p className="text-sm text-yellow-800">La fecha de consumo preferente ({lote.fechaCaducidad.split('-').reverse().join('/')}) ya se superó. El lote no es utilizable hasta registrar una evaluación documentada que autorice su utilización.</p>
        {lote.evaluacionConsumoPreferente && <p className="text-sm text-yellow-800">Última evaluación: {lote.evaluacionConsumoPreferente.resultado === 'autorizado' ? 'autorizado' : 'no autorizado'} · {lote.evaluacionConsumoPreferente.fecha.split('-').reverse().join('/')} · {lote.evaluacionConsumoPreferente.responsable} — {lote.evaluacionConsumoPreferente.motivo}</p>}
        <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={evaluarPreferente} onChange={e => setEvaluarPreferente(e.target.checked)} /> Registrar nueva evaluación documentada</label>
        {evaluarPreferente && <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm font-medium">Resultado<select className={selector} value={resultadoEvaluacion} onChange={e => setResultadoEvaluacion(e.target.value === 'no_autorizado' ? 'no_autorizado' : 'autorizado')}><option value="autorizado">Autorizar utilización</option><option value="no_autorizado">No autorizar (bloquear)</option></select></label>
          <label className="space-y-1 text-sm font-medium">Responsable de la evaluación<Input className="rounded-xl" required value={responsableEvaluacion} onChange={e => setResponsableEvaluacion(e.target.value)} placeholder="Nombre de quien evalúa" /></label>
          <label className="space-y-1 text-sm font-medium sm:col-span-2">Motivo de la evaluación<Textarea className="rounded-xl" required value={motivoEvaluacion} onChange={e => setMotivoEvaluacion(e.target.value)} placeholder="Ej.: envase íntegro, conservación correcta, sin alteraciones organolépticas" /></label>
        </div>}
      </section>}
      {modo === 'ficha' && lote && motivoNoUtilizable(lote) && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{motivoNoUtilizable(lote)}</p>}
      {modo === 'ficha' && lote && <section className="space-y-3 rounded-xl border bg-muted/30 p-3">
        <p className="break-all text-xs text-muted-foreground">Identificador interno: {lote.id}</p>
        <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">{[['Inicial', formato.format(lote.cantidadInicial)], ['Existencia física', formato.format(lote.cantidadActual)], ['Consumo registrado', formato.format(lote.cantidadConsumida ?? (historial?.length ? Number(total('salida').replace(/\./g, '').replace(',', '.')) : 0))], ['Retirada registrada', formato.format(lote.cantidadRetirada ?? (historial?.length ? Number(total('merma').replace(/\./g, '').replace(',', '.')) : 0))]].map(([label, valor]) => <div key={label}><p className="text-muted-foreground">{label}</p><p className="font-semibold">{valor} {lote.unidad}</p></div>)}</div>
        <h3 className="font-semibold">Historial de movimientos</h3>
        {errorHistorial ? <p role="alert" className="text-sm text-destructive">No se pudo cargar el historial.</p> : !historial ? <p className="text-sm">Cargando…</p> : !historial.length ? <p className="text-sm text-muted-foreground">No hay movimientos registrados para este lote. Las cantidades históricas no se deducen.</p> : <ul className="divide-y rounded-xl border bg-background">{historial.map(m => <li className="px-3 py-2 text-sm" key={m.id}><div className="flex flex-wrap justify-between gap-2"><strong>{etiquetaMovimiento(m)} · {m.cantidad > 0 ? '+' : ''}{formato.format(m.cantidad)} {m.unidad}</strong><time className="text-muted-foreground">{new Date(m.fecha ?? m.createdAt).toLocaleString('es-ES')}</time></div><p className="break-words text-muted-foreground">{m.motivo}{(m.responsable ?? m.usuarioId) && ` · ${m.responsable ?? m.usuarioId}`}{m.destino && ` · Destino: ${m.destino}`} · {formato.format(m.cantidadAnterior)} → {formato.format(m.cantidadPosterior)}</p></li>)}</ul>}
      </section>}
      {modo === 'ficha' && lote && <section className="space-y-3 rounded-xl border bg-muted/30 p-3">
        <h3 className="font-semibold">Documentos del lote</h3>
        <DocumentosRelacionados tipo="lote" id={lote.id} preseleccion={{ loteIds: [lote.id], materiaPrimaIds: [lote.materiaPrimaId], proveedorIds: [lote.proveedorId], establecimientoId: lote.establecimientoId, entradaId: lote.entradaId, documentoId: lote.documentoEntradaId }} />
      </section>}
      {error && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      <DialogFooter className="gap-2"><Button type="button" variant="outline" className="rounded-xl" onClick={onCerrar} disabled={guardando || creandoUbicacion}>Cerrar</Button><Button className="rounded-xl" type="submit" disabled={guardando || !!editorUbicacion}>{guardando ? 'Guardando…' : modo === 'movimiento' ? 'Registrar movimiento' : 'Guardar lote'}</Button></DialogFooter>
    </form>
  </DialogContent>;
}
