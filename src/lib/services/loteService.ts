import { getDB } from '@/db/connection';
import { lotesRepository, materiasPrimasRepository, proveedoresRepository } from '@/db/repositories';
import type { EstadoSanitarioLote, Lote } from '@/db/schema';
import { diaCalendario, diasHasta, hoyCalendario } from '@/lib/fechasLote';
import { loteUtilizable, stockService } from '@/services/stockService';
import { CONFIG_SEMAFORO_DEFECTO, evaluarCaducidad, motivoCaducidadTexto } from '@/lib/semaforoCaducidades';
import type { ConfigSemaforo } from '@/lib/semaforoCaducidades';
import type { EntradaRequest } from '@/services/stockService';
import { ambitoInventario } from './empresaHelper';
import { conUbicacionVisible, ubicacionValida } from '@/lib/ubicacionLote';

type AltaLote = Omit<EntradaRequest, 'empresaId'>;
export type EdicionLote = Pick<Lote, 'numeroLote' | 'ubicacion' | 'almacenId' | 'zonaId' | 'observaciones' | 'temperatura' | 'fechaApertura' | 'fechaLimiteTrasApertura'> & {
  estadoSanitario?: EstadoSanitarioLote; motivoEstadoSanitario?: string; responsable?: string;
  evaluacionConsumoPreferente?: { resultado: 'autorizado' | 'no_autorizado'; motivo: string; responsable: string };
};

export const ESTADO_SANITARIO_LABEL: Record<EstadoSanitarioLote, string> = {
  apto: 'Apto',
  bloqueado: 'Bloqueado',
  retirado: 'Retirado',
};

export class LoteService {
  private async ambito() {
    const ambito = await ambitoInventario();
    if (!ambito.empresa) throw new Error('Crea o selecciona una empresa en Empresas y establecimientos.');
    return { ...ambito, empresaId: ambito.empresa.id };
  }

  async catalogo() {
    const { empresaId, establecimientos, incluye } = await this.ambito();
    const [lotes, materias, proveedores] = await Promise.all([
      lotesRepository.findByEmpresa(empresaId), materiasPrimasRepository.findByEmpresa(empresaId),
      proveedoresRepository.findByEmpresa(empresaId),
    ]);
    const porNombre = <T extends { nombre: string }>(lista: T[]) => [...lista].sort((a,b) => a.nombre.localeCompare(b.nombre, 'es'));
    const sedes = new Map(establecimientos.map(s => [s.id, s]));
    const visibles = lotes.filter(l => !l.deletedAt && incluye(l));
    // Relleno perezoso de contadores para lotes creados antes de esta versión
    const sinContadores = visibles.filter(l => l.cantidadConsumida === undefined || l.cantidadRetirada === undefined);
    if (sinContadores.length) {
      const db = await getDB();
      const todos = await db.getAllFromIndex('movimientos', 'by-empresa', empresaId);
      const porLote = new Map<string, { consumida: number; retirada: number }>();
      for (const m of todos) {
        if (m.deletedAt) continue;
        const acc = porLote.get(m.loteId) ?? { consumida: 0, retirada: 0 };
        if (m.tipo === 'salida') acc.consumida += Math.abs(m.cantidad);
        if (m.tipo === 'merma') acc.retirada += Math.abs(m.cantidad);
        porLote.set(m.loteId, acc);
      }
      for (const l of sinContadores) {
        const acc = porLote.get(l.id);
        if (l.cantidadConsumida === undefined) l.cantidadConsumida = acc?.consumida ?? 0;
        if (l.cantidadRetirada === undefined) l.cantidadRetirada = acc?.retirada ?? 0;
      }
    }
    return { lotes: visibles.map(l => conUbicacionVisible(l, sedes.get(l.establecimientoId))), materias: porNombre(materias), proveedores: porNombre(proveedores), establecimientos };
  }

  async create(data: AltaLote) {
    const { empresaId, incluye } = await this.ambito();
    if (!incluye({ empresaId, establecimientoId: data.establecimientoId })) throw new Error('Selecciona un establecimiento del ámbito actual.');
    return stockService.registrarEntrada({ ...data, empresaId });
  }

  async historial(id: string) {
    const { incluye } = await this.ambito();
    const db = await getDB();
    const lote = await db.get('lotes', id);
    if (!lote || lote.deletedAt || !incluye(lote)) throw new Error('No se encontró el lote en el ámbito actual.');
    return (await db.getAllFromIndex('movimientos', 'by-lote', id)).filter(m => incluye(m) && m.establecimientoId === lote.establecimientoId && !m.deletedAt).sort((a,b) => b.createdAt.localeCompare(a.createdAt));
  }

  async movimiento(lote: Lote, accion: 'salida' | 'merma' | 'ajuste', cantidad: number, motivo: string, responsable: string, estrategia: 'lote' | 'FIFO' | 'FEFO', opciones?: { subtipo?: 'consumo' | 'venta' | 'rotura' | 'merma' | 'retirada' | 'destruccion' | 'caducado' | 'devolucion_proveedor' | 'ajuste'; destino?: string; fecha?: string }) {
    const { empresaId, incluye } = await this.ambito();
    const vigente = await (await getDB()).get('lotes', lote.id);
    if (!vigente || vigente.deletedAt || !incluye(vigente) || vigente.establecimientoId !== lote.establecimientoId) throw new Error('No se encontró el lote en el ámbito actual.');
    if (!motivo.trim() || !responsable.trim()) throw new Error('Indica el motivo y el responsable del movimiento.');
    const subtipo = opciones?.subtipo;
    if (accion === 'salida') return stockService.registrarConsumo({ empresaId, establecimientoId: vigente.establecimientoId, materiaPrimaId: vigente.materiaPrimaId, unidad: vigente.unidad,
      loteId: estrategia === 'lote' ? vigente.id : undefined, estrategia: estrategia === 'lote' ? undefined : estrategia, cantidad, motivo: motivo.trim(), usuarioId: responsable.trim(),
      subtipo: subtipo === 'venta' ? 'venta' : 'consumo', destino: opciones?.destino, responsable: responsable.trim(), fecha: opciones?.fecha });
    if (accion === 'ajuste') return stockService.registrarAjuste(empresaId, vigente.establecimientoId, vigente.id, cantidad, motivo.trim(), responsable.trim(), { destino: opciones?.destino, responsable: responsable.trim(), fecha: opciones?.fecha });
    // Bajas: rotura, merma, retirada, destrucción, caducado o devolución a proveedor
    const subtipoBaja = subtipo && subtipo !== 'consumo' && subtipo !== 'venta' && subtipo !== 'ajuste' ? subtipo : 'merma';
    return stockService.registrarBaja({ empresaId, establecimientoId: vigente.establecimientoId, loteId: vigente.id, cantidad, subtipo: subtipoBaja, motivo: motivo.trim(), responsable: responsable.trim(), destino: opciones?.destino, fecha: opciones?.fecha });
  }

  async update(id: string, data: EdicionLote) {
    const { empresaId, incluye } = await this.ambito();
    if (!data.numeroLote.trim() || (data.temperatura !== undefined && !Number.isFinite(data.temperatura))) throw new Error('Revisa el número de lote y la temperatura.');
    const db = await getDB();
    const tx = db.transaction(['lotes', 'auditLog', 'establecimientos'] as const, 'readwrite');
    const store = tx.objectStore('lotes');
    const anterior = await store.get(id);
    if (!anterior || anterior.deletedAt || !incluye(anterior)) throw new Error('No se encontró el lote en el ámbito actual.');
    const sede = await tx.objectStore('establecimientos').get(anterior.establecimientoId);
    if (!sede?.activo || sede.deletedAt || sede.empresaId !== empresaId || !ubicacionValida(data, sede.almacenes ?? [])) {
      throw new Error('Selecciona una ubicación válida para el establecimiento del lote.');
    }
    // Validación de fechas de apertura (días de calendario)
    const apertura = data.fechaApertura ? diaCalendario(data.fechaApertura) : undefined;
    const limiteApertura = data.fechaLimiteTrasApertura ? diaCalendario(data.fechaLimiteTrasApertura) : undefined;
    const entradaDia = diaCalendario(anterior.fechaEntrada);
    const vencimientoDia = diaCalendario(anterior.fechaCaducidad);
    if (apertura !== undefined && (!Number.isFinite(apertura) || apertura < entradaDia)) throw new Error('La fecha de apertura no es válida o es anterior a la entrada.');
    if (limiteApertura !== undefined && (!Number.isFinite(limiteApertura) || (apertura !== undefined && limiteApertura < apertura) || limiteApertura > vencimientoDia)) throw new Error('La fecha límite tras apertura debe estar entre la apertura y el vencimiento.');
    if (data.fechaLimiteTrasApertura && !data.fechaApertura && !anterior.fechaApertura) throw new Error('Indica primero la fecha de apertura del envase.');

    const ahora = new Date().toISOString();
    const { ubicacion, almacenId, zonaId, observaciones, temperatura, fechaApertura, fechaLimiteTrasApertura } = data;
    const lote: Lote = { ...anterior, ubicacion, almacenId, zonaId, observaciones, temperatura, fechaApertura, fechaLimiteTrasApertura, numeroLote: data.numeroLote.trim(), updatedAt: ahora };
    const cambios = Object.fromEntries((['numeroLote','ubicacion','almacenId','zonaId','observaciones','temperatura','fechaApertura','fechaLimiteTrasApertura'] as const).filter(k => lote[k] !== anterior[k]).map(k => [k, { anterior: anterior[k], posterior: lote[k] }]));
    await Promise.all([store.put(lote), tx.objectStore('auditLog').add({ id: crypto.randomUUID(), empresaId, establecimientoId: lote.establecimientoId, entidad: 'lote', entidadId: id, accion: 'update', cambios, createdAt: ahora, updatedAt: ahora }), tx.done]);
    // Cambio de estado sanitario: se registra como movimiento en el histórico
    const sanitarioActual = anterior.estadoSanitario ?? 'apto';
    if (data.estadoSanitario && data.estadoSanitario !== sanitarioActual) {
      if (!data.motivoEstadoSanitario?.trim()) throw new Error('Indica el motivo del cambio de estado sanitario.');
      await stockService.cambiarEstadoSanitario(empresaId, anterior.establecimientoId, id, data.estadoSanitario, data.motivoEstadoSanitario, data.responsable?.trim() || undefined);
    }
    // Evaluación documentada de consumo preferente superado
    if (data.evaluacionConsumoPreferente) {
      const ev = data.evaluacionConsumoPreferente;
      if (!ev.motivo.trim() || !ev.responsable.trim()) throw new Error('Indica el motivo y el responsable de la evaluación de consumo preferente.');
      await stockService.evaluarConsumoPreferente(empresaId, anterior.establecimientoId, id, ev.resultado, ev.motivo, ev.responsable);
    }
    return lote;
  }

  async delete(id: string) {
    const { empresaId, incluye } = await this.ambito();
    const db = await getDB();
    const tx = db.transaction(['lotes', 'auditLog'] as const, 'readwrite');
    const store = tx.objectStore('lotes');
    const lote = await store.get(id);
    if (!lote || lote.deletedAt || !incluye(lote)) throw new Error('No se encontró el lote en el ámbito actual.');
    if (lote.cantidadActual !== 0) throw new Error('Solo se pueden archivar lotes sin existencias. Registra antes la retirada o el ajuste correspondiente.');
    const ahora = new Date().toISOString();
    await Promise.all([store.put({ ...lote, deletedAt: ahora, updatedAt: ahora }), tx.objectStore('auditLog').add({ id: crypto.randomUUID(), empresaId, establecimientoId: lote.establecimientoId, entidad: 'lote', entidadId: id, accion: 'delete', cambios: { deletedAt: { anterior: null, posterior: ahora } }, createdAt: ahora, updatedAt: ahora }), tx.done]);
  }
}

export function estadoLote(lote: Lote, config: ConfigSemaforo = CONFIG_SEMAFORO_DEFECTO) {
  const ev = evaluarCaducidad(lote, config);
  const texto = motivoCaducidadTexto(ev);
  const color = ev.nivel === 'rojo' ? 'bg-red-100 text-red-800'
    : ev.nivel === 'naranja' ? 'bg-orange-100 text-orange-900'
    : ev.nivel === 'amarillo' ? 'bg-yellow-100 text-yellow-900'
    : ev.nivel === 'verde' ? 'bg-emerald-100 text-emerald-800'
    : 'bg-muted text-muted-foreground';
  return { texto, color, nivel: ev.nivel, evaluacion: ev };
}

/** Marca automáticamente la apertura de un envase con su límite de utilización. */
export async function registrarAperturaLote(lote: Lote, fechaApertura: string, fechaLimiteTrasApertura?: string) {
  const { empresa, incluye } = await ambitoInventario();
  if (!empresa) throw new Error('Crea o selecciona una empresa en Empresas y establecimientos.');
  const empresaId = empresa.id;
  if (!incluye(lote)) throw new Error('No se encontró el lote en el ámbito actual.');
  const apertura = diaCalendario(fechaApertura);
  const limite = fechaLimiteTrasApertura ? diaCalendario(fechaLimiteTrasApertura) : undefined;
  if (!Number.isFinite(apertura) || apertura < diaCalendario(lote.fechaEntrada)) throw new Error('La fecha de apertura no es válida o es anterior a la entrada.');
  if (limite !== undefined && (!Number.isFinite(limite) || limite < apertura || limite > diaCalendario(lote.fechaCaducidad))) throw new Error('La fecha límite tras apertura debe estar entre la apertura y el vencimiento.');
  const db = await getDB();
  const tx = db.transaction(['lotes', 'auditLog'] as const, 'readwrite');
  const store = tx.objectStore('lotes');
  const anterior = await store.get(lote.id);
  if (!anterior || anterior.deletedAt || anterior.empresaId !== empresaId) throw new Error('No se encontró el lote en el ámbito actual.');
  const ahora = new Date().toISOString();
  const actualizado: Lote = { ...anterior, fechaApertura, fechaLimiteTrasApertura, updatedAt: ahora };
  await Promise.all([store.put(actualizado), tx.objectStore('auditLog').add({ id: crypto.randomUUID(), empresaId, establecimientoId: anterior.establecimientoId, entidad: 'lote', entidadId: lote.id, accion: 'update', cambios: { fechaApertura: { anterior: anterior.fechaApertura ?? null, posterior: fechaApertura }, fechaLimiteTrasApertura: { anterior: anterior.fechaLimiteTrasApertura ?? null, posterior: fechaLimiteTrasApertura ?? null } }, createdAt: ahora, updatedAt: ahora }), tx.done]);
  return actualizado;
}

export { hoyCalendario, diasHasta };
export const loteService = new LoteService();
