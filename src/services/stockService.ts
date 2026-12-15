import { getDB } from '../db/connection';
import type { AuditLog, Elaboracion, EstadoSanitarioLote, IngredienteElaboracion, Lote, MateriaPrima, Movimiento, ProductoTerminado, SubtipoMovimiento } from '../db/schema';
import { diaCalendario, diasHasta, loteDesdeFecha } from '@/lib/fechasLote';
import { ambitoInventario } from '@/lib/services/empresaHelper';
import { mapaDesdeDeclaraciones, combinarMapas, agregarAlergenosReceta } from '@/lib/services/alergenoService';
import type { SnapshotAlergenos } from '@/lib/services/alergenoService';
import { GRUPOS_ALERGENOS } from '@/lib/alergenos';
import { ubicacionValida } from '@/lib/ubicacionLote';

export interface ConsumoRequest {
  empresaId: string; establecimientoId: string; materiaPrimaId: string; cantidad: number; unidad: string;
  motivo?: string; referencia?: string; usuarioId?: string; documentoId?: string; estrategia?: 'FIFO' | 'FEFO'; loteId?: string;
  subtipo?: 'consumo' | 'venta'; destino?: string; responsable?: string; fecha?: string;
  elaboracionId?: string; productoTerminadoId?: string;
}

export interface IngredienteRequest {
  materiaPrimaId: string; cantidad: number; estrategia?: 'FIFO' | 'FEFO'; loteId?: string;
  /** Cantidad real consumida de un lote concreto (módulo 25): si se indica, se descuenta exactamente esa cantidad de ese lote. */
  cantidadReal?: number;
}

export interface ElaboracionRequest {
  empresaId: string; establecimientoId: string;
  nombreProducto: string;
  /**
   * Lote del producto terminado. Si se omite, se genera automáticamente con
   * la fecha de elaboración en formato DDMMAA (15/12/2026 → «151226»).
   */
  numeroLoteProducto?: string;
  unidadProducto: string;
  cantidadProducida: number; fechaCaducidadProducto?: string;
  ingredientes: IngredienteRequest[];
  responsable: string; fecha?: string; observaciones?: string;
  /** Receta maestra de origen (módulo 22): se guarda copia inmutable de la fórmula aplicada. */
  recetaId?: string;
  recetaCodigo?: string;
  recetaVersion?: number;
  recetaFechaRevision?: string;
  recetaSnapshot?: unknown;
  /** Escandallo económico histórico (módulo 23): se conserva tal cual, sin recalcular. */
  escandalloSnapshot?: unknown;
  /**
   * Foto histórica de alérgenos (módulo 24): si la elaboración procede de una
   * receta, se conserva el detalle calculado en el momento de elaborar. Si no
   * se aporta, el servicio genera la foto desde las materias primas usadas.
   */
  alergenosSnapshot?: unknown;
  /** Foto histórica nutricional (módulo 25): se conserva tal cual, sin recalcular. */
  nutricionSnapshot?: unknown;
  /** Orden de elaboración (módulo 25) de origen. */
  ordenElaboracionId?: string;
  ordenCodigo?: string;
  /** Condiciones de conservación del producto terminado. */
  condicionesConservacion?: string;
  /** Tipo de fecha del producto terminado. */
  tipoFechaProducto?: 'caducidad' | 'consumo_preferente';
  /** Justificación documentada de la fecha (nunca se asigna vida útil sin criterio). */
  justificacionVidaUtil?: string;
  fuenteVidaUtil?: string;
}

export interface ElaboracionResult { elaboracion: Elaboracion; producto: ProductoTerminado; movimientos: Movimiento[] }

export interface VentaProductoRequest {
  empresaId: string; establecimientoId: string; productoTerminadoId: string;
  cantidad: number; cliente: string; responsable: string; fecha?: string; referencia?: string;
}

export interface BajaRequest {
  empresaId: string; establecimientoId: string; loteId: string; cantidad: number;
  subtipo: Exclude<SubtipoMovimiento, 'consumo' | 'venta' | 'traslado' | 'ajuste' | 'devolucion_proveedor'>;
  motivo: string; responsable: string; destino?: string; referencia?: string; fecha?: string;
}

export interface TrasladoRequest {
  empresaId: string; establecimientoOrigenId: string; establecimientoDestinoId: string; loteId: string;
  cantidad: number; motivo: string; responsable: string; fecha?: string;
}

export interface TrasladoResult { loteOrigen: Lote; loteDestino: Lote; movimientoOrigen: Movimiento; movimientoDestino: Movimiento }
export interface ConsumoResult { movimientos: Movimiento[]; lotesAfectados: Lote[]; cantidadConsumida: number; cantidadFaltante: number }
export interface EntradaRequest {
  empresaId: string; establecimientoId: string; materiaPrimaId: string; proveedorId?: string;
  numeroLote: string; fechaEntrada: string; fechaCaducidad: string; tipoFecha?: Lote['tipoFecha']; cantidad: number;
  unidad: string; almacenId?: string; zonaId?: string; ubicacion?: string; temperatura?: number; observaciones?: string; costeUnitario?: number;
  fechaApertura?: string; fechaLimiteTrasApertura?: string;
  documentoEntradaId?: string; entradaId?: string; loteOrigenId?: string;
  usuarioId?: string; motivo?: string; referencia?: string;
  estado?: 'disponible' | 'reservado' | 'caducado';
}
export interface EntradaResult { lote: Lote; movimiento: Movimiento }

/** Código interno único para QR/barras: SG-LT-… (lote) o SG-PT-… (producto terminado). */
export function generarCodigoInterno(tipo: 'LT' | 'PT'): string {
  const alfabeto = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  const sufijo = Array.from(bytes, b => alfabeto[b % alfabeto.length]).join('');
  return `SG-${tipo}-${sufijo}`;
}

const redondear = (n: number) => Number(n.toFixed(9));
function cantidadValida(n: number) { return Number.isFinite(n) && Math.abs(n) <= 1e6 && redondear(n) === n; }
/**
 * Un lote solo es utilizable si está apto y ninguna fecha límite se ha superado:
 * - Caducidad superada → bloqueo automático (nunca utilizable).
 * - Límite tras apertura superado → bloqueo automático.
 * - Consumo preferente superado → solo utilizable con evaluación documentada
 *   que lo autorice expresamente.
 */
export function loteUtilizable(lote: Lote) {
  if (lote.deletedAt || lote.cantidadActual <= 0) return false;
  if (!(lote.estado === 'disponible' || String(lote.estado) === 'alerta')) return false;
  if ((lote.estadoSanitario ?? 'apto') !== 'apto') return false;
  if (!Number.isFinite(diaCalendario(lote.fechaCaducidad))) return false;
  const dias = diasHasta(lote.fechaCaducidad);
  if (dias < 0) {
    if (lote.tipoFecha !== 'consumo_preferente') return false;
    if (lote.evaluacionConsumoPreferente?.resultado !== 'autorizado') return false;
  }
  if (lote.fechaLimiteTrasApertura && diasHasta(lote.fechaLimiteTrasApertura) < 0) return false;
  return true;
}

/** Motivo por el que un lote no es utilizable, o null si sí lo es. */
export function motivoNoUtilizable(lote: Lote): string | null {
  if (loteUtilizable(lote)) return null;
  if (lote.deletedAt) return 'El lote está archivado.';
  if (lote.cantidadActual <= 0) return 'El lote está agotado.';
  if ((lote.estadoSanitario ?? 'apto') === 'retirado') return 'El lote está retirado.';
  if ((lote.estadoSanitario ?? 'apto') === 'bloqueado') return 'El lote está bloqueado sanitariamente.';
  if (lote.estado !== 'disponible' && String(lote.estado) !== 'alerta') return 'El lote no está disponible.';
  if (!Number.isFinite(diaCalendario(lote.fechaCaducidad))) return 'La fecha de vencimiento no es válida.';
  if (diasHasta(lote.fechaCaducidad) < 0) {
    return lote.tipoFecha === 'consumo_preferente'
      ? 'El consumo preferente está superado: se requiere una evaluación documentada que autorice su utilización.'
      : 'El producto está caducado: su utilización está bloqueada automáticamente.';
  }
  if (lote.fechaLimiteTrasApertura && diasHasta(lote.fechaLimiteTrasApertura) < 0) return 'El límite de utilización tras la apertura está superado: su utilización está bloqueada automáticamente.';
  return 'El lote no es utilizable.';
}

function movimientoDe(lote: Lote, anterior: number, tipo: Movimiento['tipo'], datos: Pick<ConsumoRequest, 'motivo' | 'usuarioId' | 'referencia' | 'documentoId'> & { subtipo?: SubtipoMovimiento; destino?: string; responsable?: string; fecha?: string; establecimientoDestinoId?: string; loteDestinoId?: string; elaboracionId?: string; productoTerminadoId?: string }): Movimiento {
  const cantidad = redondear(lote.cantidadActual - anterior);
  return { id: crypto.randomUUID(), empresaId: lote.empresaId, establecimientoId: lote.establecimientoId, materiaPrimaId: lote.materiaPrimaId,
    loteId: lote.id, unidad: lote.unidad, tipo, cantidad, cantidadAnterior: anterior, cantidadPosterior: lote.cantidadActual,
    ...datos, costeUnitario: lote.costeUnitario, costeTotal: lote.costeUnitario === undefined ? undefined : Math.abs(cantidad) * lote.costeUnitario,
    createdAt: lote.updatedAt, updatedAt: lote.updatedAt };
}

/** Valida una fecha/hora ISO opcional de movimiento. */
function fechaMovimientoValida(fecha?: string): string | undefined {
  if (!fecha) return undefined;
  const d = new Date(fecha);
  if (Number.isNaN(d.getTime())) throw new Error('La fecha y hora del movimiento no son válidas.');
  return d.toISOString();
}

function auditoria(lote: Lote, movimiento: Movimiento): AuditLog {
  return { id: crypto.randomUUID(), empresaId: lote.empresaId, establecimientoId: lote.establecimientoId, entidad: 'lote', entidadId: lote.id,
    accion: movimiento.tipo === 'entrada' ? 'create' : 'update', usuarioId: movimiento.usuarioId, createdAt: movimiento.createdAt, updatedAt: movimiento.createdAt,
    cambios: { cantidadActual: { anterior: movimiento.cantidadAnterior, posterior: movimiento.cantidadPosterior }, motivo: { anterior: null, posterior: movimiento.motivo } } };
}

async function ambitoActual() {
  const { empresa, incluye } = await ambitoInventario();
  if (!empresa) throw new Error('Crea o selecciona una empresa en Empresas y establecimientos.');
  return { empresaId: empresa.id, incluye };
}

async function comprobarAmbito(empresaId: string, establecimientoId: string) {
  const { incluye } = await ambitoInventario();
  if (!incluye({ empresaId, establecimientoId })) throw new Error('El establecimiento no pertenece al ámbito de trabajo seleccionado.');
}

export class StockService {
  async registrarEntrada(r: EntradaRequest): Promise<EntradaResult> {
    if (!cantidadValida(r.cantidad) || r.cantidad <= 0) throw new Error('Introduce una cantidad positiva de hasta 1.000.000.');
    const entrada = diaCalendario(r.fechaEntrada), vencimiento = diaCalendario(r.fechaCaducidad);
    if (!r.numeroLote.trim() || !Number.isFinite(entrada) || !Number.isFinite(vencimiento) || vencimiento < entrada) throw new Error('Revisa el número de lote y las fechas de entrada y vencimiento.');
    const apertura = r.fechaApertura ? diaCalendario(r.fechaApertura) : undefined;
    const limiteApertura = r.fechaLimiteTrasApertura ? diaCalendario(r.fechaLimiteTrasApertura) : undefined;
    if (apertura !== undefined && (!Number.isFinite(apertura) || apertura < entrada)) throw new Error('La fecha de apertura no es válida o es anterior a la entrada.');
    if (limiteApertura !== undefined && (!Number.isFinite(limiteApertura) || (apertura !== undefined && limiteApertura < apertura) || limiteApertura > vencimiento)) throw new Error('La fecha límite tras apertura debe estar entre la apertura y el vencimiento.');
    if (r.costeUnitario !== undefined && (!Number.isFinite(r.costeUnitario) || r.costeUnitario < 0)) throw new Error('El coste unitario no puede ser negativo.');
    if (r.temperatura !== undefined && !Number.isFinite(r.temperatura)) throw new Error('La temperatura no es válida.');
    await comprobarAmbito(r.empresaId, r.establecimientoId);
    const db = await getDB();
    const tx = db.transaction(['materiasPrimas', 'establecimientos', 'proveedores', 'documentos', 'lotes', 'movimientos', 'auditLog'] as const, 'readwrite');
    const tarea = (async () => {
      const [producto, establecimiento, proveedor, documento] = await Promise.all([
        tx.objectStore('materiasPrimas').get(r.materiaPrimaId), tx.objectStore('establecimientos').get(r.establecimientoId),
        r.proveedorId ? tx.objectStore('proveedores').get(r.proveedorId) : undefined,
        r.documentoEntradaId ? tx.objectStore('documentos').get(r.documentoEntradaId) : undefined,
      ]);
      if (!producto || producto.empresaId !== r.empresaId || producto.deletedAt || !producto.activa || producto.unidad !== r.unidad) throw new Error('El producto o su unidad no son válidos para esta empresa.');
      if (!establecimiento || establecimiento.empresaId !== r.empresaId || establecimiento.deletedAt || !establecimiento.activo) throw new Error('Selecciona un establecimiento activo.');
      if (r.proveedorId && (!proveedor || proveedor.empresaId !== r.empresaId || proveedor.deletedAt || !proveedor.activo)) throw new Error('Selecciona un proveedor activo de esta empresa.');
      if (r.documentoEntradaId && (!documento || documento.deletedAt || documento.empresaId !== r.empresaId || documento.establecimientoId !== r.establecimientoId)) throw new Error('El documento de entrada no pertenece a este establecimiento.');
      if (!ubicacionValida(r, establecimiento.almacenes ?? [])) throw new Error('Selecciona un almacén y una zona válidos para este establecimiento.');
      const ahora = new Date().toISOString();
      const tipoFecha = r.tipoFecha ?? producto.tipoFecha ?? 'caducidad';
      const lote: Lote = { id: crypto.randomUUID(), empresaId: r.empresaId, establecimientoId: r.establecimientoId,
        materiaPrimaId: producto.id, proveedorId: proveedor?.id, numeroLote: r.numeroLote.trim(), codigoInterno: generarCodigoInterno('LT'), tipoFecha,
        fechaEntrada: r.fechaEntrada, fechaCaducidad: r.fechaCaducidad, cantidadInicial: r.cantidad, cantidadActual: r.cantidad,
        cantidadConsumida: 0, cantidadRetirada: 0,
        unidad: producto.unidad, almacenId: r.almacenId, zonaId: r.zonaId, ubicacion: r.ubicacion, temperatura: r.temperatura, observaciones: r.observaciones, costeUnitario: r.costeUnitario,
        fechaApertura: r.fechaApertura, fechaLimiteTrasApertura: r.fechaLimiteTrasApertura,
        documentoEntradaId: r.documentoEntradaId, entradaId: r.entradaId, loteOrigenId: r.loteOrigenId, estado: diasHasta(r.fechaCaducidad) < 0 && tipoFecha === 'caducidad' ? 'caducado' : r.estado ?? 'disponible', estadoSanitario: 'apto', createdAt: ahora, updatedAt: ahora };
      const movimiento = movimientoDe(lote, 0, 'entrada', { motivo: r.motivo || 'Alta de lote', referencia: r.referencia, usuarioId: r.usuarioId, documentoId: r.documentoEntradaId });
      await Promise.all([tx.objectStore('lotes').add(lote), tx.objectStore('movimientos').add(movimiento), tx.objectStore('auditLog').add(auditoria(lote, movimiento))]);
      return { lote, movimiento };
    })();
    const [resultado] = await Promise.all([tarea, tx.done]);
    return resultado;
  }

  async registrarConsumo(r: ConsumoRequest): Promise<ConsumoResult> {
    if (!cantidadValida(r.cantidad) || r.cantidad <= 0) throw new Error('Introduce una cantidad positiva de hasta 1.000.000.');
    await comprobarAmbito(r.empresaId, r.establecimientoId);
    const db = await getDB();
    const tx = db.transaction(['lotes', 'movimientos', 'auditLog', 'documentos', 'materiasPrimas'] as const, 'readwrite');
    const store = tx.objectStore('lotes');
    const tarea = (async () => {
      const [registros, documento, producto] = await Promise.all([
        r.loteId ? store.get(r.loteId).then(lote => [lote]) : store.index('by-materiaPrima').getAll(r.materiaPrimaId),
        r.documentoId ? tx.objectStore('documentos').get(r.documentoId) : undefined,
        tx.objectStore('materiasPrimas').get(r.materiaPrimaId),
      ]);
      if (!producto || producto.deletedAt || producto.empresaId !== r.empresaId || producto.unidad !== r.unidad) throw new Error('El producto o su unidad no son válidos para esta empresa.');
      if (r.documentoId && (!documento || documento.deletedAt || documento.empresaId !== r.empresaId || documento.establecimientoId !== r.establecimientoId)) throw new Error('El documento del consumo no pertenece a este establecimiento.');
      const lotes = registros.filter((l): l is Lote => !!l && l.empresaId === r.empresaId && l.establecimientoId === r.establecimientoId && l.materiaPrimaId === r.materiaPrimaId && l.unidad === r.unidad && loteUtilizable(l))
        .sort((a,b) => (r.estrategia === 'FIFO' ? 0 : diaCalendario(a.fechaCaducidad) - diaCalendario(b.fechaCaducidad)) || diaCalendario(a.fechaEntrada) - diaCalendario(b.fechaEntrada) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
      const total = redondear(lotes.reduce((s,l) => s + l.cantidadActual, 0));
      if (total < r.cantidad) throw new Error(`Stock apto insuficiente: ${total} ${r.unidad}. No se ha registrado ningún consumo.`);
      let restante = r.cantidad;
      const movimientos: Movimiento[] = [], lotesAfectados: Lote[] = [];
      const fechaMov = fechaMovimientoValida(r.fecha);
      for (const anterior of lotes) {
        if (restante <= 0) break;
        const cantidad = Math.min(restante, anterior.cantidadActual);
        const cantidadActual = redondear(anterior.cantidadActual - cantidad);
        const lote: Lote = { ...anterior, cantidadActual, cantidadConsumida: redondear((anterior.cantidadConsumida ?? 0) + cantidad), estado: cantidadActual === 0 ? 'consumido' : 'disponible', updatedAt: new Date().toISOString() };
        const mov = movimientoDe(lote, anterior.cantidadActual, 'salida', { motivo: r.motivo || (r.subtipo === 'venta' ? 'Venta' : 'Consumo'), usuarioId: r.usuarioId, referencia: r.referencia, documentoId: r.documentoId, subtipo: r.subtipo ?? 'consumo', destino: r.destino?.trim() || undefined, responsable: r.responsable?.trim() || r.usuarioId, fecha: fechaMov, elaboracionId: r.elaboracionId, productoTerminadoId: r.productoTerminadoId });
        await Promise.all([store.put(lote), tx.objectStore('movimientos').add(mov), tx.objectStore('auditLog').add(auditoria(lote, mov))]);
        restante = redondear(restante - cantidad);
        movimientos.push(mov); lotesAfectados.push(lote);
      }
      return { movimientos, lotesAfectados, cantidadConsumida: r.cantidad, cantidadFaltante: restante };
    })();
    const [resultado] = await Promise.all([tarea, tx.done]);
    return resultado;
  }

  private async cambiar(empresaId: string, establecimientoId: string, id: string, cantidad: number, motivo: string, tipo: 'merma' | 'ajuste', usuarioId?: string, extra?: { subtipo?: SubtipoMovimiento; destino?: string; responsable?: string; fecha?: string }): Promise<EntradaResult> {
    if (!motivo.trim() || !cantidadValida(cantidad) || cantidad < 0 || (tipo === 'merma' && cantidad === 0)) throw new Error('Introduce una cantidad válida y explica el motivo.');
    await comprobarAmbito(empresaId, establecimientoId);
    const db = await getDB();
    const tx = db.transaction(['lotes', 'movimientos', 'auditLog'] as const, 'readwrite');
    const store = tx.objectStore('lotes');
    const tarea = (async () => {
      const anterior = await store.get(id);
      if (!anterior || anterior.deletedAt || anterior.empresaId !== empresaId || anterior.establecimientoId !== establecimientoId) throw new Error('No se encontró el lote en este establecimiento.');
      const cantidadActual = tipo === 'merma' ? redondear(anterior.cantidadActual - cantidad) : cantidad;
      if (cantidadActual < 0) throw new Error('La retirada supera la cantidad registrada.');
      if (cantidadActual === anterior.cantidadActual) throw new Error('La cantidad no ha cambiado.');
      if (cantidadActual > anterior.cantidadActual && !loteUtilizable(anterior)) throw new Error('No se puede aumentar el stock de un lote bloqueado, vencido o agotado.');
      const delta = redondear(cantidadActual - anterior.cantidadActual);
      const lote: Lote = { ...anterior, cantidadActual, updatedAt: new Date().toISOString(),
        cantidadRetirada: tipo === 'merma' ? redondear((anterior.cantidadRetirada ?? 0) + cantidad) : anterior.cantidadRetirada,
        cantidadConsumida: tipo === 'ajuste' && delta < 0 ? redondear(Math.max(0, (anterior.cantidadConsumida ?? 0) + delta)) : anterior.cantidadConsumida,
        estado: cantidadActual === 0 ? tipo === 'merma' ? 'merma' : 'consumido' : anterior.estado };
      const movimiento = movimientoDe(lote, anterior.cantidadActual, tipo, { motivo: motivo.trim(), usuarioId, subtipo: extra?.subtipo ?? (tipo === 'merma' ? 'merma' : 'ajuste'), destino: extra?.destino?.trim() || undefined, responsable: extra?.responsable?.trim() || usuarioId, fecha: fechaMovimientoValida(extra?.fecha) });
      await Promise.all([store.put(lote), tx.objectStore('movimientos').add(movimiento), tx.objectStore('auditLog').add(auditoria(lote, movimiento))]);
      return { lote, movimiento };
    })();
    const [resultado] = await Promise.all([tarea, tx.done]);
    return resultado;
  }

  registrarMerma(empresaId: string, establecimientoId: string, id: string, cantidad: number, motivo: string, usuarioId?: string) {
    return this.cambiar(empresaId, establecimientoId, id, cantidad, motivo, 'merma', usuarioId);
  }
  registrarAjuste(empresaId: string, establecimientoId: string, id: string, cantidad: number, motivo: string, usuarioId?: string, extra?: { destino?: string; responsable?: string; fecha?: string }) {
    return this.cambiar(empresaId, establecimientoId, id, cantidad, motivo, 'ajuste', usuarioId, { subtipo: 'ajuste', ...extra });
  }

  /**
   * Baja de stock por rotura, merma, retirada, destrucción, caducidad o devolución
   * a proveedor. Descuenta del lote indicado y registra el movimiento con
   * fecha, responsable y destino. Nunca permite existencias negativas.
   */
  async registrarBaja(r: BajaRequest): Promise<EntradaResult> {
    if (!r.motivo.trim() || !r.responsable.trim()) throw new Error('Indica el motivo y el responsable de la baja.');
    if (!cantidadValida(r.cantidad) || r.cantidad <= 0) throw new Error('Introduce una cantidad positiva de hasta 1.000.000.');
    const fechaMov = fechaMovimientoValida(r.fecha);
    await comprobarAmbito(r.empresaId, r.establecimientoId);
    const db = await getDB();
    const tx = db.transaction(['lotes', 'movimientos', 'auditLog'] as const, 'readwrite');
    const store = tx.objectStore('lotes');
    const tarea = (async () => {
      const anterior = await store.get(r.loteId);
      if (!anterior || anterior.deletedAt || anterior.empresaId !== r.empresaId || anterior.establecimientoId !== r.establecimientoId) throw new Error('No se encontró el lote en este establecimiento.');
      if (r.cantidad > anterior.cantidadActual) throw new Error(`La cantidad supera la existencia registrada (${anterior.cantidadActual} ${anterior.unidad}). No se permiten existencias negativas.`);
      const cantidadActual = redondear(anterior.cantidadActual - r.cantidad);
      const esPerdida = r.subtipo === 'rotura' || r.subtipo === 'merma' || r.subtipo === 'retirada' || r.subtipo === 'caducado';
      const lote: Lote = { ...anterior, cantidadActual, updatedAt: new Date().toISOString(),
        cantidadRetirada: esPerdida ? redondear((anterior.cantidadRetirada ?? 0) + r.cantidad) : anterior.cantidadRetirada,
        estado: cantidadActual === 0 ? (r.subtipo === 'caducado' ? 'caducado' : r.subtipo === 'devolucion_proveedor' ? 'consumido' : 'merma') : anterior.estado };
      const tipo: Movimiento['tipo'] = r.subtipo === 'devolucion_proveedor' ? 'devolucion' : 'merma';
      const movimiento = movimientoDe(lote, anterior.cantidadActual, tipo, { motivo: r.motivo.trim(), usuarioId: r.responsable.trim(), referencia: r.referencia?.trim() || undefined, subtipo: r.subtipo, destino: r.destino?.trim() || undefined, responsable: r.responsable.trim(), fecha: fechaMov });
      await Promise.all([store.put(lote), tx.objectStore('movimientos').add(movimiento), tx.objectStore('auditLog').add(auditoria(lote, movimiento))]);
      return { lote, movimiento };
    })();
    const [resultado] = await Promise.all([tarea, tx.done]);
    return resultado;
  }

  /**
   * Traslado de existencias entre establecimientos de la misma empresa.
   * Descuenta del lote origen y crea un lote destino con la misma trazabilidad
   * (producto, lote de proveedor, vencimiento, coste), enlazados entre sí.
   */
  async registrarTraslado(r: TrasladoRequest): Promise<TrasladoResult> {
    if (!r.motivo.trim() || !r.responsable.trim()) throw new Error('Indica el motivo y el responsable del traslado.');
    if (!cantidadValida(r.cantidad) || r.cantidad <= 0) throw new Error('Introduce una cantidad positiva de hasta 1.000.000.');
    if (r.establecimientoOrigenId === r.establecimientoDestinoId) throw new Error('El establecimiento destino debe ser distinto del origen.');
    const fechaMov = fechaMovimientoValida(r.fecha);
    await comprobarAmbito(r.empresaId, r.establecimientoOrigenId);
    const db = await getDB();
    const tx = db.transaction(['lotes', 'movimientos', 'auditLog', 'establecimientos'] as const, 'readwrite');
    const store = tx.objectStore('lotes');
    const tarea = (async () => {
      const [anterior, destino] = await Promise.all([store.get(r.loteId), tx.objectStore('establecimientos').get(r.establecimientoDestinoId)]);
      if (!anterior || anterior.deletedAt || anterior.empresaId !== r.empresaId || anterior.establecimientoId !== r.establecimientoOrigenId) throw new Error('No se encontró el lote en el establecimiento origen.');
      if (!destino || destino.deletedAt || !destino.activo || destino.empresaId !== r.empresaId) throw new Error('Selecciona un establecimiento destino activo de esta empresa.');
      if (r.cantidad > anterior.cantidadActual) throw new Error(`La cantidad supera la existencia registrada (${anterior.cantidadActual} ${anterior.unidad}). No se permiten existencias negativas.`);
      const ahora = new Date().toISOString();
      const cantidadOrigen = redondear(anterior.cantidadActual - r.cantidad);
      const loteOrigen: Lote = { ...anterior, cantidadActual: cantidadOrigen, updatedAt: ahora, estado: cantidadOrigen === 0 ? 'consumido' : anterior.estado };
      const loteDestino: Lote = { id: crypto.randomUUID(), empresaId: r.empresaId, establecimientoId: destino.id,
        materiaPrimaId: anterior.materiaPrimaId, proveedorId: anterior.proveedorId, numeroLote: anterior.numeroLote, codigoInterno: generarCodigoInterno('LT'), tipoFecha: anterior.tipoFecha,
        fechaEntrada: ahora.slice(0, 10), fechaCaducidad: anterior.fechaCaducidad, fechaApertura: anterior.fechaApertura, fechaLimiteTrasApertura: anterior.fechaLimiteTrasApertura,
        evaluacionConsumoPreferente: anterior.evaluacionConsumoPreferente,
        cantidadInicial: r.cantidad, cantidadActual: r.cantidad, cantidadConsumida: 0, cantidadRetirada: 0,
        unidad: anterior.unidad, almacenId: anterior.almacenId, zonaId: anterior.zonaId, ubicacion: anterior.ubicacion, temperatura: anterior.temperatura,
        observaciones: `Trasladado desde ${anterior.numeroLote} (${anterior.establecimientoId}). ${anterior.observaciones ?? ''}`.trim(),
        costeUnitario: anterior.costeUnitario, documentoEntradaId: anterior.documentoEntradaId, entradaId: anterior.entradaId, loteOrigenId: anterior.id,
        estado: anterior.estado === 'reservado' ? 'reservado' : 'disponible', estadoSanitario: anterior.estadoSanitario ?? 'apto',
        createdAt: ahora, updatedAt: ahora };
      const movOrigen = movimientoDe(loteOrigen, anterior.cantidadActual, 'transferencia', { motivo: r.motivo.trim(), usuarioId: r.responsable.trim(), subtipo: 'traslado', destino: destino.nombre, responsable: r.responsable.trim(), fecha: fechaMov, establecimientoDestinoId: destino.id, loteDestinoId: loteDestino.id });
      const movDestino: Movimiento = { id: crypto.randomUUID(), empresaId: r.empresaId, establecimientoId: destino.id, materiaPrimaId: anterior.materiaPrimaId,
        loteId: loteDestino.id, unidad: anterior.unidad, tipo: 'entrada', subtipo: 'traslado', cantidad: r.cantidad, cantidadAnterior: 0, cantidadPosterior: r.cantidad,
        motivo: `Traslado recibido desde ${anterior.numeroLote}. ${r.motivo.trim()}`, responsable: r.responsable.trim(), usuarioId: r.responsable.trim(),
        destino: destino.nombre, establecimientoDestinoId: destino.id, loteDestinoId: loteOrigen.id,
        costeUnitario: anterior.costeUnitario, costeTotal: anterior.costeUnitario === undefined ? undefined : r.cantidad * anterior.costeUnitario,
        fecha: fechaMov, createdAt: ahora, updatedAt: ahora };
      await Promise.all([store.put(loteOrigen), store.add(loteDestino), tx.objectStore('movimientos').add(movOrigen), tx.objectStore('movimientos').add(movDestino),
        tx.objectStore('auditLog').add(auditoria(loteOrigen, movOrigen)), tx.objectStore('auditLog').add(auditoria(loteDestino, movDestino))]);
      return { loteOrigen, loteDestino, movimientoOrigen: movOrigen, movimientoDestino: movDestino };
    })();
    const [resultado] = await Promise.all([tarea, tx.done]);
    return resultado;
  }

  /**
   * Registra una elaboración: consume los ingredientes de lotes aptos
   * (FEFO/FIFO o lote concreto) y crea el producto terminado resultante,
   * enlazando cada consumo con la elaboración y el producto.
   */
  async registrarElaboracion(r: ElaboracionRequest): Promise<ElaboracionResult> {
    if (!r.nombreProducto.trim() || !r.unidadProducto.trim()) throw new Error('Indica el nombre y la unidad del producto terminado.');
    if (!cantidadValida(r.cantidadProducida) || r.cantidadProducida <= 0) throw new Error('Indica una cantidad producida positiva.');
    if (!r.responsable.trim()) throw new Error('Indica el responsable de la elaboración.');
    if (!r.ingredientes.length) throw new Error('Añade al menos un ingrediente.');
    for (const ing of r.ingredientes) {
      if (!ing.materiaPrimaId || !cantidadValida(ing.cantidad) || ing.cantidad <= 0) throw new Error('Revisa los ingredientes: producto y cantidad positiva.');
      if (ing.cantidadReal !== undefined && (!cantidadValida(ing.cantidadReal) || ing.cantidadReal <= 0)) throw new Error('Revisa las cantidades reales consumidas: deben ser positivas.');
      if (ing.cantidadReal !== undefined && !ing.loteId) throw new Error('Para registrar una cantidad real consumida debes indicar el lote concreto del que procede.');
    }
    const fechaMov = fechaMovimientoValida(r.fecha);
    const ahora = fechaMov ?? new Date().toISOString();
    // Lote del producto terminado: el indicado o, por defecto, la fecha de
    // elaboración en formato DDMMAA (15/12/2026 → «151226»).
    const numeroLoteProducto = r.numeroLoteProducto?.trim() || loteDesdeFecha(ahora);
    await comprobarAmbito(r.empresaId, r.establecimientoId);
    const db = await getDB();
    const tx = db.transaction(['lotes', 'movimientos', 'auditLog', 'materiasPrimas', 'establecimientos', 'productosTerminados', 'elaboraciones'] as const, 'readwrite');
    const tarea = (async () => {
      const sede = await tx.objectStore('establecimientos').get(r.establecimientoId);
      if (!sede || sede.deletedAt || !sede.activo || sede.empresaId !== r.empresaId) throw new Error('Selecciona un establecimiento activo.');
      const elaboracionId = crypto.randomUUID();
      const productoId = crypto.randomUUID();
      const ingredientes: IngredienteElaboracion[] = [];
      const movimientos: Movimiento[] = [];
      let costeTotal = 0;
      let hayCoste = false;
      // Acumula lo ya descontado en esta elaboración para no sobrepasar el stock
      const descontado = new Map<string, number>();
      for (const ing of r.ingredientes) {
        const producto = await tx.objectStore('materiasPrimas').get(ing.materiaPrimaId);
        if (!producto || producto.deletedAt || producto.empresaId !== r.empresaId) throw new Error('Uno de los ingredientes no es válido para esta empresa.');
        const todos = ing.loteId
          ? [await tx.objectStore('lotes').get(ing.loteId)].filter((l): l is Lote => !!l)
          : await tx.objectStore('lotes').index('by-materiaPrima').getAll(ing.materiaPrimaId);
        const candidatos = todos
          .filter(l => l.empresaId === r.empresaId && l.establecimientoId === r.establecimientoId && l.materiaPrimaId === ing.materiaPrimaId && loteUtilizable(l))
          .map(l => ({ lote: l, disponible: redondear(l.cantidadActual - (descontado.get(l.id) ?? 0)) }))
          .filter(c => c.disponible > 0)
          .sort((a, b) => (ing.estrategia === 'FIFO' ? 0 : diaCalendario(a.lote.fechaCaducidad) - diaCalendario(b.lote.fechaCaducidad)) || diaCalendario(a.lote.fechaEntrada) - diaCalendario(b.lote.fechaEntrada) || a.lote.createdAt.localeCompare(b.lote.createdAt));
        const totalDisponible = redondear(candidatos.reduce((s, c) => s + c.disponible, 0));
        // Módulo 25: con cantidad real y lote concreto se descuenta exactamente
        // lo consumido de ese lote (nunca de otros). Sin lote concreto, la
        // estrategia FEFO/FIFO reparte la cantidad entre los lotes aptos.
        const cantidadADescontar = ing.cantidadReal ?? ing.cantidad;
        if (totalDisponible < cantidadADescontar) throw new Error(`Stock apto insuficiente de ${producto.nombre}: ${totalDisponible} ${producto.unidad}. No se ha registrado la elaboración.`);
        let restante = cantidadADescontar;
        for (const { lote: anterior, disponible } of candidatos) {
          if (restante <= 0) break;
          const cantidad = Math.min(restante, disponible);
          const cantidadActual = redondear(anterior.cantidadActual - cantidad);
          const lote: Lote = { ...anterior, cantidadActual, cantidadConsumida: redondear((anterior.cantidadConsumida ?? 0) + cantidad), estado: cantidadActual === 0 ? 'consumido' : 'disponible', updatedAt: ahora };
          const mov = movimientoDe(lote, anterior.cantidadActual, 'salida', { motivo: `Elaboración de ${r.nombreProducto.trim()} (lote ${numeroLoteProducto})`, usuarioId: r.responsable.trim(), subtipo: 'consumo', destino: r.nombreProducto.trim(), responsable: r.responsable.trim(), fecha: fechaMov, elaboracionId, productoTerminadoId: productoId });
          await Promise.all([tx.objectStore('lotes').put(lote), tx.objectStore('movimientos').add(mov), tx.objectStore('auditLog').add(auditoria(lote, mov))]);
          descontado.set(anterior.id, redondear((descontado.get(anterior.id) ?? 0) + cantidad));
          ingredientes.push({ loteId: anterior.id, materiaPrimaId: ing.materiaPrimaId, cantidad, unidad: anterior.unidad, costeUnitario: anterior.costeUnitario });
          movimientos.push(mov);
          if (anterior.costeUnitario !== undefined) { costeTotal += cantidad * anterior.costeUnitario; hayCoste = true; }
          restante = redondear(restante - cantidad);
        }
      }
      // Herencia de alérgenos (módulo 24): el producto hereda el estado
      // agregado de sus materias primas finales (ingrediente, trazas,
      // contaminación cruzada). La ausencia solo se hereda si TODOS los
      // ingredientes la declaran documentalmente. Además se conserva una
      // foto histórica inmutable en la elaboración: nunca se recalcula
      // cuando cambia la ficha técnica de una materia prima.
      const materiasIngrediente = new Map<string, MateriaPrima>();
      for (const ing of ingredientes) {
        if (!materiasIngrediente.has(ing.materiaPrimaId)) {
          const mp = await tx.objectStore('materiasPrimas').get(ing.materiaPrimaId);
          if (mp) materiasIngrediente.set(ing.materiaPrimaId, mp);
        }
      }
      const mapaHeredado = combinarMapas([...materiasIngrediente.values()].map(mp => mapaDesdeDeclaraciones(mp.declaracionesAlergenos, mp)));
      const declaracionesHeredadas = GRUPOS_ALERGENOS.filter(g => mapaHeredado[g.codigo] === 'ingrediente' || mapaHeredado[g.codigo] === 'trazas' || mapaHeredado[g.codigo] === 'contaminacion_cruzada')
        .map(g => ({ grupo: g.codigo, estado: mapaHeredado[g.codigo] as 'ingrediente' | 'trazas' | 'contaminacion_cruzada', fuente: 'Herencia de elaboración', fecha: ahora.slice(0, 10), responsable: r.responsable.trim() }));
      const snapshotAlergenos: SnapshotAlergenos = r.alergenosSnapshot
        ? (r.alergenosSnapshot as SnapshotAlergenos)
        : (() => {
            const finales = [...materiasIngrediente.values()].map(mp => ({
              materiaPrimaId: mp.id,
              nombre: mp.nombre,
              ruta: [r.nombreProducto.trim()],
              materia: mp,
            }));
            const { mapa, detalle } = agregarAlergenosReceta(finales);
            return {
              fecha: ahora,
              mapa,
              detalle,
              materiasFinales: finales.map(f => ({ materiaPrimaId: f.materiaPrimaId, nombre: f.nombre, ruta: f.ruta })),
            };
          })();
      const producto: ProductoTerminado = { id: productoId, empresaId: r.empresaId, establecimientoId: r.establecimientoId,
        nombre: r.nombreProducto.trim(), numeroLote: numeroLoteProducto, codigoInterno: generarCodigoInterno('PT'), unidad: r.unidadProducto.trim(),
        cantidadInicial: r.cantidadProducida, cantidadActual: r.cantidadProducida,
        fechaElaboracion: ahora.slice(0, 10), fechaCaducidad: r.fechaCaducidadProducto, elaboracionId,
        condicionesConservacion: r.condicionesConservacion?.trim() || undefined,
        tipoFecha: r.tipoFechaProducto,
        justificacionVidaUtil: r.justificacionVidaUtil?.trim() || undefined,
        fuenteVidaUtil: r.fuenteVidaUtil?.trim() || undefined,
        declaracionesAlergenos: declaracionesHeredadas.length ? declaracionesHeredadas : undefined,
        estado: 'disponible', observaciones: r.observaciones?.trim() || undefined, createdAt: ahora, updatedAt: ahora };
      const elaboracion: Elaboracion = { id: elaboracionId, empresaId: r.empresaId, establecimientoId: r.establecimientoId,
        productoTerminadoId: productoId, numeroLoteProducto, fecha: ahora,
        responsable: r.responsable.trim(), ingredientes, cantidadProducida: r.cantidadProducida, unidadProducto: r.unidadProducto.trim(),
        costeTotal: hayCoste ? redondear(costeTotal) : undefined, observaciones: r.observaciones?.trim() || undefined,
        recetaId: r.recetaId, recetaCodigo: r.recetaCodigo, recetaVersion: r.recetaVersion,
        recetaFechaRevision: r.recetaFechaRevision, recetaSnapshot: r.recetaSnapshot,
        escandalloSnapshot: r.escandalloSnapshot,
        alergenosSnapshot: snapshotAlergenos,
        nutricionSnapshot: r.nutricionSnapshot,
        ordenElaboracionId: r.ordenElaboracionId,
        ordenCodigo: r.ordenCodigo,
        condicionesConservacion: r.condicionesConservacion?.trim() || undefined,
        tipoFechaProducto: r.tipoFechaProducto,
        justificacionVidaUtil: r.justificacionVidaUtil?.trim() || undefined,
        fuenteVidaUtil: r.fuenteVidaUtil?.trim() || undefined,
        createdAt: ahora, updatedAt: ahora };
      await Promise.all([tx.objectStore('productosTerminados').add(producto), tx.objectStore('elaboraciones').add(elaboracion)]);
      return { elaboracion, producto, movimientos };
    })();
    const [resultado] = await Promise.all([tarea, tx.done]);
    return resultado;
  }

  /**
   * Registra la venta (total o parcial) de un producto terminado a un cliente.
   * Actualiza su existencia y deja constancia en el histórico de la elaboración.
   */
  async registrarVentaProducto(r: VentaProductoRequest): Promise<{ producto: ProductoTerminado; movimiento: Movimiento }> {
    if (!r.cliente.trim() || !r.responsable.trim()) throw new Error('Indica el cliente y el responsable de la venta.');
    if (!cantidadValida(r.cantidad) || r.cantidad <= 0) throw new Error('Introduce una cantidad positiva de hasta 1.000.000.');
    const fechaMov = fechaMovimientoValida(r.fecha);
    await comprobarAmbito(r.empresaId, r.establecimientoId);
    const db = await getDB();
    const tx = db.transaction(['productosTerminados', 'movimientos', 'auditLog'] as const, 'readwrite');
    const tarea = (async () => {
      const anterior = await tx.objectStore('productosTerminados').get(r.productoTerminadoId);
      if (!anterior || anterior.deletedAt || anterior.empresaId !== r.empresaId || anterior.establecimientoId !== r.establecimientoId) throw new Error('No se encontró el producto terminado en este establecimiento.');
      if (anterior.estado === 'retirado') throw new Error('El producto terminado está retirado: no se puede vender.');
      if (r.cantidad > anterior.cantidadActual) throw new Error(`La cantidad supera la existencia del producto (${anterior.cantidadActual} ${anterior.unidad}).`);
      const ahora = new Date().toISOString();
      const cantidadActual = redondear(anterior.cantidadActual - r.cantidad);
      const producto: ProductoTerminado = { ...anterior, cantidadActual, cliente: r.cliente.trim(), estado: cantidadActual === 0 ? 'vendido' : anterior.estado, updatedAt: ahora };
      const movimiento: Movimiento = { id: crypto.randomUUID(), empresaId: r.empresaId, establecimientoId: r.establecimientoId,
        materiaPrimaId: '', loteId: anterior.id, unidad: anterior.unidad, tipo: 'salida', subtipo: 'venta',
        cantidad: -r.cantidad, cantidadAnterior: anterior.cantidadActual, cantidadPosterior: cantidadActual,
        motivo: `Venta de ${anterior.nombre} (lote ${anterior.numeroLote})`, responsable: r.responsable.trim(), usuarioId: r.responsable.trim(),
        destino: r.cliente.trim(), referencia: r.referencia?.trim() || undefined, productoTerminadoId: anterior.id, elaboracionId: anterior.elaboracionId,
        fecha: fechaMov, createdAt: ahora, updatedAt: ahora };
      const auditoriaVenta: AuditLog = { id: crypto.randomUUID(), empresaId: r.empresaId, establecimientoId: r.establecimientoId, entidad: 'productoTerminado', entidadId: anterior.id,
        accion: 'update', usuarioId: r.responsable.trim(), createdAt: ahora, updatedAt: ahora,
        cambios: { cantidadActual: { anterior: anterior.cantidadActual, posterior: cantidadActual }, cliente: { anterior: anterior.cliente ?? null, posterior: r.cliente.trim() } } };
      await Promise.all([tx.objectStore('productosTerminados').put(producto), tx.objectStore('movimientos').add(movimiento), tx.objectStore('auditLog').add(auditoriaVenta)]);
      return { producto, movimiento };
    })();
    const [resultado] = await Promise.all([tarea, tx.done]);
    return resultado;
  }

  /** Lista las elaboraciones del ámbito actual (empresa/establecimiento seleccionados). */
  async listarElaboraciones(): Promise<Elaboracion[]> {
    const { empresaId, incluye } = await ambitoActual();
    const db = await getDB();
    const todas = await db.getAllFromIndex('elaboraciones', 'by-empresa', empresaId);
    return todas.filter(e => !e.deletedAt && incluye(e)).sort((a, b) => b.fecha.localeCompare(a.fecha));
  }

  /** Lista los productos terminados del ámbito actual. */
  async listarProductosTerminados(): Promise<ProductoTerminado[]> {
    const { empresaId, incluye } = await ambitoActual();
    const db = await getDB();
    const todos = await db.getAllFromIndex('productosTerminados', 'by-empresa', empresaId);
    return todos.filter(p => !p.deletedAt && incluye(p)).sort((a, b) => b.fechaElaboracion.localeCompare(a.fechaElaboracion));
  }

  /** Registra una elaboración resolviendo la empresa desde el ámbito actual. */
  async registrarElaboracionAmbito(r: Omit<ElaboracionRequest, 'empresaId'>): Promise<ElaboracionResult> {
    const { empresaId } = await ambitoActual();
    return this.registrarElaboracion({ ...r, empresaId });
  }

  /** Registra la venta de un producto terminado resolviendo la empresa desde el ámbito actual. */
  async registrarVentaProductoAmbito(r: Omit<VentaProductoRequest, 'empresaId'>) {
    const { empresaId } = await ambitoActual();
    return this.registrarVentaProducto({ ...r, empresaId });
  }

  /**
   * Retira un producto terminado (retirada guiada desde trazabilidad):
   * marca el lote como retirado y deja constancia en movimientos y auditoría.
   * Un producto retirado ya no puede venderse. La cantidad retirada es la
   * existencia actual (la retirada es del lote completo en stock).
   */
  async retirarProductoTerminado(r: {
    establecimientoId: string; productoTerminadoId: string;
    motivo: string; responsable: string; fecha?: string;
  }): Promise<{ producto: ProductoTerminado; movimiento: Movimiento }> {
    if (!r.motivo.trim() || !r.responsable.trim()) throw new Error('Indica el motivo y el responsable de la retirada.');
    const fechaMov = fechaMovimientoValida(r.fecha);
    const { empresaId } = await ambitoActual();
    await comprobarAmbito(empresaId, r.establecimientoId);
    const db = await getDB();
    const tx = db.transaction(['productosTerminados', 'movimientos', 'auditLog'] as const, 'readwrite');
    const tarea = (async () => {
      const anterior = await tx.objectStore('productosTerminados').get(r.productoTerminadoId);
      if (!anterior || anterior.deletedAt || anterior.empresaId !== empresaId || anterior.establecimientoId !== r.establecimientoId) throw new Error('No se encontró el producto terminado en este establecimiento.');
      if (anterior.estado === 'retirado') throw new Error('El producto terminado ya está retirado.');
      const ahora = new Date().toISOString();
      const producto: ProductoTerminado = { ...anterior, estado: 'retirado', updatedAt: ahora };
      const movimiento: Movimiento = { id: crypto.randomUUID(), empresaId, establecimientoId: r.establecimientoId,
        materiaPrimaId: '', loteId: anterior.id, unidad: anterior.unidad, tipo: 'merma', subtipo: 'retirada',
        cantidad: -anterior.cantidadActual, cantidadAnterior: anterior.cantidadActual, cantidadPosterior: anterior.cantidadActual,
        motivo: `Retirada de producto terminado (lote ${anterior.numeroLote}): ${r.motivo.trim()}`, responsable: r.responsable.trim(), usuarioId: r.responsable.trim(),
        destino: 'Retirada', productoTerminadoId: anterior.id, elaboracionId: anterior.elaboracionId,
        fecha: fechaMov, createdAt: ahora, updatedAt: ahora };
      const auditoriaRetirada: AuditLog = { id: crypto.randomUUID(), empresaId, establecimientoId: r.establecimientoId, entidad: 'productoTerminado', entidadId: anterior.id,
        accion: 'retirada', motivo: r.motivo.trim(), responsable: r.responsable.trim(), usuarioId: r.responsable.trim(), createdAt: ahora, updatedAt: ahora,
        cambios: { estado: { anterior: anterior.estado, posterior: 'retirado' } } };
      await Promise.all([tx.objectStore('productosTerminados').put(producto), tx.objectStore('movimientos').add(movimiento), tx.objectStore('auditLog').add(auditoriaRetirada)]);
      return { producto, movimiento };
    })();
    const [resultado] = await Promise.all([tarea, tx.done]);
    return resultado;
  }

  /** Cambia el estado sanitario de un lote (apto/bloqueado/retirado) registrando el motivo en el histórico. */
  async cambiarEstadoSanitario(empresaId: string, establecimientoId: string, id: string, nuevoEstado: EstadoSanitarioLote, motivo: string, usuarioId?: string): Promise<Lote> {
    if (!motivo.trim()) throw new Error('Indica el motivo del cambio de estado sanitario.');
    await comprobarAmbito(empresaId, establecimientoId);
    const db = await getDB();
    const tx = db.transaction(['lotes', 'movimientos', 'auditLog'] as const, 'readwrite');
    const store = tx.objectStore('lotes');
    const tarea = (async () => {
      const anterior = await store.get(id);
      if (!anterior || anterior.deletedAt || anterior.empresaId !== empresaId || anterior.establecimientoId !== establecimientoId) throw new Error('No se encontró el lote en este establecimiento.');
      const estadoAnterior = anterior.estadoSanitario ?? 'apto';
      if (estadoAnterior === nuevoEstado) throw new Error('El lote ya está en ese estado sanitario.');
      const ahora = new Date().toISOString();
      const lote: Lote = { ...anterior, estadoSanitario: nuevoEstado, updatedAt: ahora,
        estado: nuevoEstado === 'retirado' ? 'merma' : nuevoEstado === 'bloqueado' ? 'reservado' : anterior.estado === 'reservado' || anterior.estado === 'merma' ? 'disponible' : anterior.estado };
      const movimiento: Movimiento = { id: crypto.randomUUID(), empresaId, establecimientoId, materiaPrimaId: lote.materiaPrimaId, loteId: lote.id,
        tipo: 'ajuste', cantidad: 0, cantidadAnterior: anterior.cantidadActual, cantidadPosterior: lote.cantidadActual, unidad: lote.unidad,
        motivo: `Estado sanitario: ${estadoAnterior} → ${nuevoEstado}. ${motivo.trim()}`, usuarioId, createdAt: ahora, updatedAt: ahora };
      const auditoria: AuditLog = { id: crypto.randomUUID(), empresaId, establecimientoId, entidad: 'lote', entidadId: lote.id, accion: 'update', usuarioId,
        createdAt: ahora, updatedAt: ahora, cambios: { estadoSanitario: { anterior: estadoAnterior, posterior: nuevoEstado }, motivo: { anterior: null, posterior: motivo.trim() } } };
      await Promise.all([store.put(lote), tx.objectStore('movimientos').add(movimiento), tx.objectStore('auditLog').add(auditoria)]);
      return lote;
    })();
    const [resultado] = await Promise.all([tarea, tx.done]);
    return resultado;
  }
  /**
   * Registra la evaluación documentada de un lote con consumo preferente superado.
   * Solo con resultado 'autorizado' el lote vuelve a ser utilizable.
   */
  async evaluarConsumoPreferente(empresaId: string, establecimientoId: string, id: string, resultado: 'autorizado' | 'no_autorizado', motivo: string, responsable: string): Promise<Lote> {
    if (!motivo.trim() || !responsable.trim()) throw new Error('Indica el motivo y el responsable de la evaluación.');
    await comprobarAmbito(empresaId, establecimientoId);
    const db = await getDB();
    const tx = db.transaction(['lotes', 'movimientos', 'auditLog'] as const, 'readwrite');
    const store = tx.objectStore('lotes');
    const tarea = (async () => {
      const anterior = await store.get(id);
      if (!anterior || anterior.deletedAt || anterior.empresaId !== empresaId || anterior.establecimientoId !== establecimientoId) throw new Error('No se encontró el lote en este establecimiento.');
      if (anterior.tipoFecha !== 'consumo_preferente') throw new Error('La evaluación documentada solo aplica a lotes con fecha de consumo preferente.');
      const ahora = new Date().toISOString();
      const evaluacion = { fecha: ahora.slice(0, 10), responsable: responsable.trim(), resultado, motivo: motivo.trim() };
      const lote: Lote = { ...anterior, evaluacionConsumoPreferente: evaluacion, updatedAt: ahora,
        estado: resultado === 'no_autorizado' && anterior.estado === 'disponible' ? 'reservado' : anterior.estado };
      const movimiento: Movimiento = { id: crypto.randomUUID(), empresaId, establecimientoId, materiaPrimaId: lote.materiaPrimaId, loteId: lote.id,
        tipo: 'ajuste', cantidad: 0, cantidadAnterior: anterior.cantidadActual, cantidadPosterior: lote.cantidadActual, unidad: lote.unidad,
        motivo: `Evaluación de consumo preferente: ${resultado === 'autorizado' ? 'autorizado' : 'no autorizado'}. ${motivo.trim()}`, usuarioId: responsable.trim(), createdAt: ahora, updatedAt: ahora };
      const auditoria: AuditLog = { id: crypto.randomUUID(), empresaId, establecimientoId, entidad: 'lote', entidadId: lote.id, accion: 'update', usuarioId: responsable.trim(),
        createdAt: ahora, updatedAt: ahora, cambios: { evaluacionConsumoPreferente: { anterior: anterior.evaluacionConsumoPreferente ?? null, posterior: evaluacion } } };
      await Promise.all([store.put(lote), tx.objectStore('movimientos').add(movimiento), tx.objectStore('auditLog').add(auditoria)]);
      return lote;
    })();
    const [loteActualizado] = await Promise.all([tarea, tx.done]);
    return loteActualizado;
  }

  async getStockPorLote(materiaPrimaId: string, establecimientoId?: string) {
    const { empresa, incluye } = await ambitoInventario();
    if (!empresa) return [];
    const db = await getDB();
    const materia = await db.get('materiasPrimas', materiaPrimaId);
    if (!materia || materia.deletedAt || materia.empresaId !== empresa.id) return [];
    return (await db.getAllFromIndex('lotes', 'by-materiaPrima', materiaPrimaId)).filter(l => incluye(l) && (!establecimientoId || l.establecimientoId === establecimientoId) && loteUtilizable(l)).sort((a,b) => a.fechaCaducidad.localeCompare(b.fechaCaducidad));
  }
  async getStockActual(materiaPrimaId: string, establecimientoId?: string) { return redondear((await this.getStockPorLote(materiaPrimaId, establecimientoId)).reduce((s,l) => s + l.cantidadActual, 0)); }
  async hayStockSuficiente(materiaPrimaId: string, cantidad: number, establecimientoId?: string) { return cantidad > 0 && (await this.getStockActual(materiaPrimaId, establecimientoId)) >= cantidad; }
}

export const stockService = new StockService();
