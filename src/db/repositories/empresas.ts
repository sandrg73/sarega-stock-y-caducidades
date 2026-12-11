import { EmpresaScopedRepository } from './base';
import { Empresa, SaregaDBSchema } from '../db/schema';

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
    return this.findByIndex('by-activa', true);
  }

  /** Obtiene la empresa por defecto (primera activa) */
  async getDefault(): Promise<Empresa | undefined> {
    const activas = await this.findActive();
    return activas[0];
  }
}

export const empresasRepository = new EmpresasRepository();