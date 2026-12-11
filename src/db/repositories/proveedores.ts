import { EmpresaScopedRepository } from './base';
import { Proveedor, SaregaDBSchema } from '../db/schema';

export class ProveedoresRepository extends EmpresaScopedRepository<'proveedores'> {
  constructor() {
    super('proveedores');
  }

  /** Busca proveedores de una empresa */
  async findByEmpresa(empresaId: string): Promise<Proveedor[]> {
    return this.findByIndex('by-empresa', empresaId);
  }

  /** Busca proveedores activos de una empresa */
  async findActiveByEmpresa(empresaId: string): Promise<Proveedor[]> {
    const all = await this.findByEmpresa(empresaId);
    return all.filter(p => p.activo && !p.deletedAt);
  }

  /** Busca proveedor por CIF */
  async findByCif(cif: string): Promise<Proveedor | undefined> {
    return this.findOneByIndex('by-cif', cif);
  }

  /** Busca proveedor por CIF dentro de una empresa */
  async findByCifInEmpresa(empresaId: string, cif: string): Promise<Proveedor | undefined> {
    const all = await this.findByEmpresa(empresaId);
    return all.find(p => p.cif === cif && !p.deletedAt);
  }
}

export const proveedoresRepository = new ProveedoresRepository();