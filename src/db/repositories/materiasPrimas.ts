import { EmpresaScopedRepository } from './base';
import { MateriaPrima, SaregaDBSchema } from '../db/schema';

export class MateriasPrimasRepository extends EmpresaScopedRepository<'materiasPrimas'> {
  constructor() {
    super('materiasPrimas');
  }

  /** Busca materias primas de una empresa */
  async findByEmpresa(empresaId: string): Promise<MateriaPrima[]> {
    return this.findByIndex('by-empresa', empresaId);
  }

  /** Busca materias primas activas de una empresa */
  async findActiveByEmpresa(empresaId: string): Promise<MateriaPrima[]> {
    const all = await this.findByEmpresa(empresaId);
    return all.filter(mp => mp.activa && !mp.deletedAt);
  }

  /** Busca por categoría */
  async findByCategoria(empresaId: string, categoria: string): Promise<MateriaPrima[]> {
    const all = await this.findByEmpresa(empresaId);
    return all.filter(mp => mp.categoria === categoria && !mp.deletedAt);
  }

  /** Busca por proveedor preferido */
  async findByProveedor(empresaId: string, proveedorId: string): Promise<MateriaPrima[]> {
    const all = await this.findByEmpresa(empresaId);
    return all.filter(mp => mp.proveedorPreferidoId === proveedorId && !mp.deletedAt);
  }

  /** Busca materias primas con stock bajo (requiere join con lotes - se hace en service) */
  async findConStockBajo(empresaId: string): Promise<MateriaPrima[]> {
    const all = await this.findActiveByEmpresa(empresaId);
    return all.filter(mp => mp.stockMinimo !== undefined && mp.stockMinimo > 0);
  }
}

export const materiasPrimasRepository = new MateriasPrimasRepository();