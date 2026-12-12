import { getDB } from '@/db/connection';
import { empresasRepository, establecimientosRepository, lotesRepository, materiasPrimasRepository, proveedoresRepository } from '@/db/repositories';
import type { Lote } from '@/db/schema';
import { diaCalendario, diasHasta } from '@/lib/fechasLote';
import { loteUtilizable, stockService } from '@/services/stockService';
import type { EntradaRequest } from '@/services/stockService';
import { getCurrentEmpresaId } from './empresaHelper';

type AltaLote = Omit<EntradaRequest, 'empresaId'>;
export type EdicionLote = Pick<Lote, 'numeroLote' | 'ubicacion' | 'observaciones' | 'temperatura'>;

export class LoteService {
  private async empresa() {
    const id = await getCurrentEmpresaId() || (await empresasRepository.getDefault())?.id;
    if (!id) throw new Error('No hay una empresa configurada. Abre primero el panel de control.');
    return id;
  }

  async catalogo() {
    const empresaId = await this.empresa();
    const [lotes, materias, proveedores, establecimientos] = await Promise.all([
      lotesRepository.findByEmpresa(empresaId), materiasPrimasRepository.findByEmpresa(empresaId),
      proveedoresRepository.findByEmpresa(empresaId), establecimientosRepository.findByEmpresa(empresaId),
    ]);
    const porNombre = <T extends { nombre: string }>(lista: T[]) => [...lista].sort((a,b) => a.nombre.localeCompare(b.nombre, 'es'));
    return { lotes: lotes.filter(l => !l.deletedAt), materias: porNombre(materias), proveedores: porNombre(proveedores), establecimientos: porNombre(establecimientos) };
  }

  async create(data: AltaLote) { return stockService.registrarEntrada({ ...data, empresaId: await this.empresa() }); }

  async historial(id: string) {
    const empresaId = await this.empresa();
    const db = await getDB();
    return (await db.getAllFromIndex('movimientos', 'by-lote', id)).filter(m => m.empresaId === empresaId && !m.deletedAt).sort((a,b) => b.createdAt.localeCompare(a.createdAt));
  }

  async movimiento(lote: Lote, accion: 'salida' | 'merma' | 'ajuste', cantidad: number, motivo: string, responsable: string, estrategia: 'lote' | 'FIFO' | 'FEFO') {
    const empresa = await this.empresa();
    if (!motivo.trim() || !responsable.trim()) throw new Error('Indica el motivo y el responsable del movimiento.');
    if (accion === 'salida') return stockService.registrarConsumo({ empresaId: empresa, establecimientoId: lote.establecimientoId, materiaPrimaId: lote.materiaPrimaId, unidad: lote.unidad,
      loteId: estrategia === 'lote' ? lote.id : undefined, estrategia: estrategia === 'lote' ? undefined : estrategia, cantidad, motivo: motivo.trim(), usuarioId: responsable.trim() });
    const args = [empresa, lote.establecimientoId, lote.id, cantidad, motivo, responsable.trim()] as const;
    return accion === 'merma' ? stockService.registrarMerma(...args) : stockService.registrarAjuste(...args);
  }

  async update(id: string, data: EdicionLote) {
    const empresa = await this.empresa();
    if (!data.numeroLote.trim() || (data.temperatura !== undefined && !Number.isFinite(data.temperatura))) throw new Error('Revisa el número de lote y la temperatura.');
    const db = await getDB();
    const tx = db.transaction(['lotes', 'auditLog'] as const, 'readwrite');
    const store = tx.objectStore('lotes');
    const anterior = await store.get(id);
    if (!anterior || anterior.empresaId !== empresa || anterior.deletedAt) throw new Error('No se encontró el lote.');
    const ahora = new Date().toISOString();
    const lote: Lote = { ...anterior, ...data, numeroLote: data.numeroLote.trim(), updatedAt: ahora };
    const cambios = Object.fromEntries((['numeroLote','ubicacion','observaciones','temperatura'] as const).filter(k => lote[k] !== anterior[k]).map(k => [k, { anterior: anterior[k], posterior: lote[k] }]));
    await Promise.all([store.put(lote), tx.objectStore('auditLog').add({ id: crypto.randomUUID(), empresaId: empresa, establecimientoId: lote.establecimientoId, entidad: 'lote', entidadId: id, accion: 'update', cambios, createdAt: ahora, updatedAt: ahora }), tx.done]);
    return lote;
  }

  async delete(id: string) {
    const empresa = await this.empresa();
    const db = await getDB();
    const tx = db.transaction(['lotes', 'auditLog'] as const, 'readwrite');
    const store = tx.objectStore('lotes');
    const lote = await store.get(id);
    if (!lote || lote.empresaId !== empresa || lote.deletedAt) throw new Error('No se encontró el lote.');
    if (lote.cantidadActual !== 0) throw new Error('Solo se pueden archivar lotes sin existencias. Registra antes la retirada o el ajuste correspondiente.');
    const ahora = new Date().toISOString();
    await Promise.all([store.put({ ...lote, deletedAt: ahora, updatedAt: ahora }), tx.objectStore('auditLog').add({ id: crypto.randomUUID(), empresaId: empresa, establecimientoId: lote.establecimientoId, entidad: 'lote', entidadId: id, accion: 'delete', cambios: { deletedAt: { anterior: null, posterior: ahora } }, createdAt: ahora, updatedAt: ahora }), tx.done]);
  }
}

export function estadoLote(lote: Lote) {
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
