import { EmpresaScopedRepository } from './base';
import { Documento, SaregaDBSchema } from '../db/schema';

export class DocumentosRepository extends EmpresaScopedRepository<'documentos'> {
  constructor() {
    super('documentos');
  }

  /** Busca documentos de una empresa */
  async findByEmpresa(empresaId: string): Promise<Documento[]> {
    return this.findByIndex('by-empresa', empresaId);
  }

  /** Busca documentos de un establecimiento */
  async findByEstablecimiento(establecimientoId: string): Promise<Documento[]> {
    return this.findByIndex('by-establecimiento', establecimientoId);
  }

  /** Busca por tipo */
  async findByTipo(tipo: Documento['tipo']): Promise<Documento[]> {
    return this.findByIndex('by-tipo', tipo);
  }

  /** Busca por proveedor */
  async findByProveedor(proveedorId: string): Promise<Documento[]> {
    return this.findByIndex('by-proveedor', proveedorId);
  }

  /** Busca por número (único por empresa) */
  async findByNumero(empresaId: string, numero: string): Promise<Documento | undefined> {
    const all = await this.findByEmpresa(empresaId);
    return all.find(d => d.numero === numero && !d.deletedAt);
  }

  /** Busca por rango de fechas */
  async findByFechaRange(empresaId: string, desde: Date, hasta: Date): Promise<Documento[]> {
    const all = await this.findByEmpresa(empresaId);
    return all.filter(d =>
      new Date(d.fecha) >= desde &&
      new Date(d.fecha) <= hasta &&
      !d.deletedAt
    );
  }
}

export const documentosRepository = new DocumentosRepository();