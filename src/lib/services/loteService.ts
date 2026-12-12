import { getDB } from '@/db/connection';
import { lotesRepository, materiasPrimasRepository, proveedoresRepository } from '@/db/repositories';
import type { EstadoSanitarioLote, Lote } from '@/db/schema';
import { diaCalendario, diasHasta } from '@/lib/fechasLote';
import { loteUtilizable, stockService } from '@/services/stockService';
import type { EntradaRequest } from '@/services/stockService';
import { ambitoInventario } from './empresaHelper';
import { conUbicacionVisible, ubicacionValida } from '@/lib/ubicacionLote';

type AltaLote = Omit<EntradaRequest, 'empresaId'>;
export type EdicionLote = Pick<Lote, 'numeroLote' | 'ubicacion' | 'almacenId' | 'zonaId' | 'observaciones' | 'temperatura'> & { estadoSanitario?: EstadoSanitarioLote; motivoEstadoSanitario?: string; responsable?: string };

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

  async movimiento(lote: Lote, accion: 'salida' | 'merma' | 'ajuste', cantidad: number, motivo: string, responsable: string, estrategia: 'lote' | 'FIFO' | 'FEFO') {
    const { empresaId, incluye } = await this.ambito();
    const vigente = await (await getDB()).get('lotes', lote.id);
    if (!vigente || vigente.deletedAt || !incluye(vigente) || vigente.establecimientoId !== lote.establecimientoId) throw new Error('No se encontró el lote en el ámbito actual.');
    if (!motivo.trim() || !responsable.trim()) throw new Error('Indica el motivo y el responsable del movimiento.');
    if (accion === 'salida') return stockService.registrarConsumo({ empresaId, establecimientoId: vigente.establecimientoId, materiaPrimaId: vigente.materiaPrimaId, unidad: vigente.unidad,
      loteId: estrategia === 'lote' ? vigente.id : undefined, estrategia: estrategia === 'lote' ? undefined : estrategia, cantidad, motivo: motivo.trim(), usuarioId: responsable.trim() });
    const args = [empresaId, vigente.establecimientoId, vigente.id, cantidad, motivo, responsable.trim()] as const;
    return accion === 'merma' ? stockService.registrarMerma(...args) : stockService.registrarAjuste(...args);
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
    const ahora = new Date().toISOString();
    const { ubicacion, almacenId, zonaId, observaciones, temperatura } = data;
    const lote: Lote = { ...anterior, ubicacion, almacenId, zonaId, observaciones, temperatura, numeroLote: data.numeroLote.trim(), updatedAt: ahora };
    const cambios = Object.fromEntries((['numeroLote','ubicacion','almacenId','zonaId','observaciones','temperatura'] as const).filter(k => lote[k] !== anterior[k]).map(k => [k, { anterior: anterior[k], posterior: lote[k] }]));
    await Promise.all([store.put(lote), tx.objectStore('auditLog').add({ id: crypto.randomUUID(), empresaId, establecimientoId: lote.establecimientoId, entidad: 'lote', entidadId: id, accion: 'update', cambios, createdAt: ahora, updatedAt: ahora }), tx.done]);
    // Cambio de estado sanitario: se registra como movimiento en el histórico
    const sanitarioActual = anterior.estadoSanitario ?? 'apto';
    if (data.estadoSanitario && data.estadoSanitario !== sanitarioActual) {
      if (!data.motivoEstadoSanitario?.trim()) throw new Error('Indica el motivo del cambio de estado sanitario.');
      await stockService.cambiarEstadoSanitario(empresaId, anterior.establecimientoId, id, data.estadoSanitario, data.motivoEstadoSanitario, data.responsable?.trim() || undefined);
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

export function estadoLote(lote: Lote) {
  if ((lote.estadoSanitario ?? 'apto') === 'retirado') return { texto: 'Retirado', color: 'bg-red-100 text-red-800' };
  if ((lote.estadoSanitario ?? 'apto') === 'bloqueado') return { texto: 'Bloqueado', color: 'bg-muted text-muted-foreground' };
  if (lote.cantidadActual === 0) return { texto: lote.estado === 'merma' ? 'Retirado' : 'Agotado', color: 'bg-muted text-muted-foreground' };
  const dias = diasHasta(lote.fechaCaducidad);
  if (!Number.isFinite(diaCalendario(lote.fechaCaducidad))) return { texto: 'Fecha no válida', color: 'bg-red-100 text-red-800' };
  if (lote.estado === 'caducado' || dias < 0) return { texto: lote.tipoFecha === 'consumo_preferente' && lote.estado !== 'caducado' ? 'Consumo preferente superado' : 'Caducado', color: 'bg-red-100 text-red-800' };
  if (!loteUtilizable(lote)) return { texto: 'Bloqueado', color: 'bg-muted text-muted-foreground' };
  if (dias <= 2) return { texto: 'Urgente', color: 'bg-red-100 text-red-800' };
  if (dias <= 5) return { texto: 'Próximo a vencer', color: 'bg-orange-100 text-orange-900' };
  if (dias <= 7) return { texto: 'Seguimiento', color: 'bg-yellow-100 text-yellow-900' };
  return { texto: 'Disponible', color: 'bg-emerald-100 text-emerald-800' };
}
export const loteService = new LoteService();
