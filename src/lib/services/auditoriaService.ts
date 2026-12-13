import { getDB } from '@/db/connection';
import { auditLogRepository } from '@/db/repositories';
import type { AccionAuditoria, AuditLog } from '@/db/schema';
import { ambitoInventario } from './empresaHelper';

/** Filtros para consultar el registro de auditoría. */
export interface FiltrosAuditoria {
  empresaId?: string;
  establecimientoId?: string;
  entidad?: string;
  entidadId?: string;
  accion?: AccionAuditoria;
  responsable?: string;
  desde?: Date;
  hasta?: Date;
  limit?: number;
}

/** Resultado de una consulta de auditoría. */
export interface ConsultaAuditoria {
  logs: AuditLog[];
  total: number;
}

/**
 * Registra una entrada en el registro de auditoría local.
 * Los registros de auditoría no se pueden eliminar accidentalmente:
 * no existe método de borrado individual ni de borrado masivo expuesto
 * desde la capa de servicio (solo retención controlada por el repositorio).
 */
export async function registrarAccion(entry: {
  empresaId: string;
  establecimientoId?: string;
  entidad: string;
  entidadId: string;
  accion: AccionAuditoria;
  motivo?: string;
  responsable?: string;
  cambios?: Record<string, { anterior: unknown; posterior: unknown }>;
  usuarioId?: string;
  ip?: string;
  userAgent?: string;
}): Promise<AuditLog> {
  const ahora = new Date().toISOString();
  const log: Omit<AuditLog, keyof import('@/db/schema').BaseEntity> = {
    empresaId: entry.empresaId,
    establecimientoId: entry.establecimientoId,
    entidad: entry.entidad,
    entidadId: entry.entidadId,
    accion: entry.accion,
    motivo: entry.motivo,
    responsable: entry.responsable ?? entry.usuarioId,
    cambios: entry.cambios,
    usuarioId: entry.usuarioId,
    ip: entry.ip,
    userAgent: entry.userAgent,
  };
  return auditLogRepository.log(log);
}

/** Etiqueta legible de una acción de auditoría. */
export function etiquetaAccion(accion: AccionAuditoria): string {
  const etiquetas: Record<AccionAuditoria, string> = {
    create: 'Alta',
    update: 'Modificación',
    delete: 'Baja',
    restore: 'Restauración',
    stock: 'Cambio de stock',
    fecha: 'Cambio de fecha',
    lote: 'Cambio de lote',
    incidencia: 'Incidencia',
    retirada: 'Retirada',
  };
  return etiquetas[accion] ?? accion;
}

/** Consulta logs de auditoría con filtros opcionales. */
export async function consultarAuditoria(filtros: FiltrosAuditoria = {}): Promise<ConsultaAuditoria> {
  const { empresa } = await ambitoInventario();
  if (!empresa) throw new Error('Selecciona una empresa para consultar el registro de auditoría.');

  const empresaId = filtros.empresaId ?? empresa.id;
  const logs = await auditLogRepository.findByEmpresa(empresaId);

  let filtrados = logs.filter(l => {
    if (filtros.establecimientoId && l.establecimientoId !== filtros.establecimientoId) return false;
    if (filtros.entidad && l.entidad !== filtros.entidad) return false;
    if (filtros.entidadId && l.entidadId !== filtros.entidadId) return false;
    if (filtros.accion && l.accion !== filtros.accion) return false;
    if (filtros.responsable && l.responsable !== filtros.responsable && l.usuarioId !== filtros.responsable) return false;
    if (filtros.desde && new Date(l.createdAt) < filtros.desde) return false;
    if (filtros.hasta && new Date(l.createdAt) > filtros.hasta) return false;
    return true;
  });

  filtrados.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const total = filtrados.length;
  if (filtros.limit) filtrados = filtrados.slice(0, filtros.limit);

  return { logs: filtrados, total };
}

/** Obtiene los logs de una entidad concreta. */
export async function auditoriaPorEntidad(entidad: string, entidadId: string): Promise<AuditLog[]> {
  return auditLogRepository.findByEntidad(entidad, entidadId);
}

/** Obtiene los logs de un rango de fechas. */
export async function auditoriaPorFecha(empresaId: string, desde: Date, hasta: Date): Promise<AuditLog[]> {
  return auditLogRepository.findByFechaRange(empresaId, desde, hasta);
}

/** Obtiene los logs de un responsable. */
export async function auditoriaPorResponsable(usuarioId: string): Promise<AuditLog[]> {
  return auditLogRepository.findByUsuario(usuarioId);
}

/**
 * Aplica retención de registros antiguos. Esta operación es destructiva
 * y solo debe usarse mediante política de retención configurada, no como
 * borrado accidental del histórico.
 */
export async function aplicarRetencion(empresaId: string, diasRetencion: number): Promise<number> {
  if (diasRetencion < 1) throw new Error('La retención debe ser de al menos 1 día.');
  return auditLogRepository.limpiarAntiguos(empresaId, diasRetencion);
}

export const auditoriaService = {
  registrarAccion,
  etiquetaAccion,
  consultarAuditoria,
  auditoriaPorEntidad,
  auditoriaPorFecha,
  auditoriaPorResponsable,
  aplicarRetencion,
};
