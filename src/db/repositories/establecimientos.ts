import { EmpresaScopedRepository } from './base';
import { Establecimiento, SaregaDBSchema } from '../db/schema';

export class EstablecimientosRepository extends EmpresaScopedRepository<'establecimientos'> {
  constructor() {
    super('establecimientos');
  }

  /** Busca establecimientos de una empresa */
  async findByEmpresa(empresaId: string): Promise<Establecimiento[]> {
    return this.findByIndex('by-empresa', empresaId);
  }

  /** Busca establecimientos activos de una empresa */
  async findActiveByEmpresa(empresaId: string): Promise<Establecimiento[]> {
    const all = await this.findByEmpresa(empresaId);
    return all.filter(e => e.activo && !e.deletedAt);
  }

  /** Obtiene el establecimiento por defecto de una empresa */
  async getDefault(empresaId: string): Promise<Establecimiento | undefined> {
    const activos = await this.findActiveByEmpresa(empresaId);
    return activos[0];
  }
}

export const establecimientosRepository = new EstablecimientosRepository();