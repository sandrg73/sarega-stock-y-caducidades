import { getDB } from '../db/connection';
import type { AuditLog, EstadoSanitarioLote, Lote, Movimiento } from '../db/schema';
import { diaCalendario, diasHasta } from '@/lib/fechasLote';
import { ambitoInventario } from '@/lib/services/empresaHelper';
import { ubicacionValida } from '@/lib/ubicacionLote';

export interface ConsumoRequest {
  empresaId: string; establecimientoId: string; materiaPrimaId: string; cantidad: number; unidad: string;
  motivo?: string; referencia?: string; usuarioId?: string; documentoId?: string; estrategia?: 'FIFO' | 'FEFO'; loteId?: string;
}
export interface ConsumoResult { movimientos: Movimiento[]; lotesAfectados: Lote[]; cantidadConsumida: number; cantidadFaltante: number }
export interface EntradaRequest {
  empresaId: string; establecimientoId: string; materiaPrimaId: string; proveedorId?: string;
  numeroLote: string; fechaEntrada: string; fechaCaducidad: string; tipoFecha?: Lote['tipoFecha']; cantidad: number;
  unidad: string; almacenId?: string; zonaId?: string; ubicacion?: string; temperatura?: number; observaciones?: string; costeUnitario?: number;
  documentoEntradaId?: string; usuarioId?: string; motivo?: string; referencia?: string;
  estado?: 'disponible' | 'reservado' | 'caducado';
}
export interface EntradaResult { lote: Lote; movimiento: Movimiento }

const redondear = (n: number) => Number(n.toFixed(9));
function cantidadValida(n: number) { return Number.isFinite(n) && Math.abs(n) <= 1e6 && redondear(n) === n; }
export function loteUtilizable(lote: Lote) {
  return !lote.deletedAt && (lote.estado === 'disponible' || String(lote.estado) === 'alerta') && lote.cantidadActual > 0 && diasHasta(lote.fechaCaducidad) >= 0 && (lote.estadoSanitario ?? 'apto') === 'apto';
}

function movimientoDe(lote: Lote, anterior: number, tipo: Movimiento['tipo'], datos: Pick<ConsumoRequest, 'motivo' | 'usuarioId' | 'referencia' | 'documentoId'>): Movimiento {
  const cantidad = redondear(lote.cantidadActual - anterior);
  return { id: crypto.randomUUID(), empresaId: lote.empresaId, establecimientoId: lote.establecimientoId, materiaPrimaId: lote.materiaPrimaId,
    loteId: lote.id, unidad: lote.unidad, tipo, cantidad, cantidadAnterior: anterior, cantidadPosterior: lote.cantidadActual,
    ...datos, costeTotal: lote.costeUnitario === undefined ? undefined : Math.abs(cantidad) * lote.costeUnitario,
    createdAt: lote.updatedAt, updatedAt: lote.updatedAt };
}

function auditoria(lote: Lote, movimiento: Movimiento): AuditLog {
  return { id: crypto.randomUUID(), empresaId: lote.empresaId, establecimientoId: lote.establecimientoId, entidad: 'lote', entidadId: lote.id,
    accion: movimiento.tipo === 'entrada' ? 'create' : 'update', usuarioId: movimiento.usuarioId, createdAt: movimiento.createdAt, updatedAt: movimiento.createdAt,
    cambios: { cantidadActual: { anterior: movimiento.cantidadAnterior, posterior: movimiento.cantidadPosterior }, motivo: { anterior: null, posterior: movimiento.motivo } } };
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
        materiaPrimaId: producto.id, proveedorId: proveedor?.id, numeroLote: r.numeroLote.trim(), tipoFecha,
        fechaEntrada: r.fechaEntrada, fechaCaducidad: r.fechaCaducidad, cantidadInicial: r.cantidad, cantidadActual: r.cantidad,
        cantidadConsumida: 0, cantidadRetirada: 0,
        unidad: producto.unidad, almacenId: r.almacenId, zonaId: r.zonaId, ubicacion: r.ubicacion, temperatura: r.temperatura, observaciones: r.observaciones, costeUnitario: r.costeUnitario,
        documentoEntradaId: r.documentoEntradaId, estado: diasHasta(r.fechaCaducidad) < 0 && tipoFecha === 'caducidad' ? 'caducado' : r.estado ?? 'disponible', estadoSanitario: 'apto', createdAt: ahora, updatedAt: ahora };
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
      for (const anterior of lotes) {
        if (restante <= 0) break;
        const cantidad = Math.min(restante, anterior.cantidadActual);
        const cantidadActual = redondear(anterior.cantidadActual - cantidad);
        const lote: Lote = { ...anterior, cantidadActual, cantidadConsumida: redondear((anterior.cantidadConsumida ?? 0) + cantidad), estado: cantidadActual === 0 ? 'consumido' : 'disponible', updatedAt: new Date().toISOString() };
        const mov = movimientoDe(lote, anterior.cantidadActual, 'salida', { motivo: r.motivo || 'Consumo', usuarioId: r.usuarioId, referencia: r.referencia, documentoId: r.documentoId });
        await Promise.all([store.put(lote), tx.objectStore('movimientos').add(mov), tx.objectStore('auditLog').add(auditoria(lote, mov))]);
        restante = redondear(restante - cantidad);
        movimientos.push(mov); lotesAfectados.push(lote);
      }
      return { movimientos, lotesAfectados, cantidadConsumida: r.cantidad, cantidadFaltante: restante };
    })();
    const [resultado] = await Promise.all([tarea, tx.done]);
    return resultado;
  }

  private async cambiar(empresaId: string, establecimientoId: string, id: string, cantidad: number, motivo: string, tipo: 'merma' | 'ajuste', usuarioId?: string): Promise<EntradaResult> {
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
      const movimiento = movimientoDe(lote, anterior.cantidadActual, tipo, { motivo: motivo.trim(), usuarioId });
      await Promise.all([store.put(lote), tx.objectStore('movimientos').add(movimiento), tx.objectStore('auditLog').add(auditoria(lote, movimiento))]);
      return { lote, movimiento };
    })();
    const [resultado] = await Promise.all([tarea, tx.done]);
    return resultado;
  }

  registrarMerma(empresaId: string, establecimientoId: string, id: string, cantidad: number, motivo: string, usuarioId?: string) {
    return this.cambiar(empresaId, establecimientoId, id, cantidad, motivo, 'merma', usuarioId);
  }
  registrarAjuste(empresaId: string, establecimientoId: string, id: string, cantidad: number, motivo: string, usuarioId?: string) {
    return this.cambiar(empresaId, establecimientoId, id, cantidad, motivo, 'ajuste', usuarioId);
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
