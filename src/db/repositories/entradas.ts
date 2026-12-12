import { EmpresaScopedRepository } from './base';
import type { Entrada } from '../schema';

export class EntradasRepository extends EmpresaScopedRepository<'entradas'> {
  constructor() {
    super('entradas');
  }

  /** Busca entradas de una empresa */
  async findByEmpresa(empresaId: string): Promise<Entrada[]> {
    return this.findByIndex('by-empresa', empresaId);
  }

  /** Busca entradas de un establecimiento */
  async findByEstablecimiento(establecimientoId: string): Promise<Entrada[]> {
    return this.findByIndex('by-establecimiento', establecimientoId);
  }

  /** Busca entradas de una materia prima */
  async findByMateriaPrima(materiaPrimaId: string): Promise<Entrada[]> {
    return this.findByIndex('by-materiaPrima', materiaPrimaId);
  }

  /** Busca entradas por proveedor */
  async findByProveedor(proveedorId: string): Promise<Entrada[]> {
    return this.findByIndex('by-proveedor', proveedorId);
  }

  /** Busca entradas por resultado de control */
  async findByResultado(resultado: Entrada['resultadoControl']): Promise<Entrada[]> {
    return this.findByIndex('by-resultado', resultado);
  }

  /** Busca entradas pendientes de una empresa */
  async findPendientes(empresaId: string): Promise<Entrada[]> {
    const all = await this.findByEmpresa(empresaId);
    return all.filter(e => e.resultadoControl === 'pendiente' && !e.deletedAt);
  }

  /** Busca entradas aprobadas de una empresa */
  async findAprobadas(empresaId: string): Promise<Entrada[]> {
    const all = await this.findByEmpresa(empresaId);
    return all.filter(e => e.resultadoControl === 'aprobado' && !e.deletedAt);
  }
}

export const entradasRepository = new EntradasRepository();
