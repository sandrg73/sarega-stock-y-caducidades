import { EmpresaScopedRepository } from './base';
import type { Empresa } from '../schema';

export class EmpresasRepository extends EmpresaScopedRepository<'empresas'> {
  constructor() {
    super('empresas');
  }

  /** Busca empresa por CIF */
  async findByCif(cif: string): Promise<Empresa | undefined> {
    return this.findOneByIndex('by-cif', cif);
  }

  /** Busca empresas activas */
  async findActive(): Promise<Empresa[]> {
    return (await this.findAll()).filter(empresa => empresa.activa && !empresa.deletedAt);
  }

  /** Obtiene la empresa por defecto (primera activa) */
  async getDefault(): Promise<Empresa | undefined> {
    const activas = await this.findActive();
    return activas[0];
  }
}

export const empresasRepository = new EmpresasRepository();