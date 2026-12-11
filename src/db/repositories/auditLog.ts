import { BaseRepository } from './base';
import { AuditLog, SaregaDBSchema } from '../db/schema';

export class AuditLogRepository extends BaseRepository<'auditLog'> {
  constructor() {
    super('auditLog');
  }

  /** Registra una acción de auditoría */
  async log(entry: Omit<AuditLog, keyof import('../db/schema').BaseEntity>): Promise<AuditLog> {
    return this.create(entry as any);
  }

  /** Busca logs de una empresa */
  async findByEmpresa(empresaId: string, limit?: number): Promise<AuditLog[]> {
    const all = await this.findByIndex('by-empresa', empresaId);
    all.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return limit ? all.slice(0, limit) : all;
  }

  /** Busca logs de una entidad específica */
  async findByEntidad(entidad: string, entidadId: string): Promise<AuditLog[]> {
    const byEntidad = await this.findByIndex('by-entidad', entidad);
    return byEntidad
      .filter(l => l.entidadId === entidadId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  /** Busca logs por rango de fechas */
  async findByFechaRange(empresaId: string, desde: Date, hasta: Date): Promise<AuditLog[]> {
    const all = await this.findByEmpresa(empresaId);
    return all.filter(l =>
      new Date(l.createdAt) >= desde &&
      new Date(l.createdAt) <= hasta
    );
  }

  /** Busca logs de un usuario */
  async findByUsuario(usuarioId: string): Promise<AuditLog[]> {
    return this.findByIndex('by-usuario', usuarioId);
  }

  /** Limpia logs antiguos (retención) */
  async limpiarAntiguos(empresaId: string, diasRetencion: number): Promise<number> {
    const corte = new Date(Date.now() - diasRetencion * 24 * 60 * 60 * 1000);
    const all = await this.findByEmpresa(empresaId);
    const aBorrar = all.filter(l => new Date(l.createdAt) < corte);
    if (aBorrar.length > 0) {
      await this.hardDeleteMany(aBorrar.map(l => l.id));
    }
    return aBorrar.length;
  }
}

export const auditLogRepository = new AuditLogRepository();