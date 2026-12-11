import type { Proveedor, MateriaPrima, Lote } from '../types';

export interface IRepository<T extends { id: string }> {
  findAll(): Promise<T[]>;
  findById(id: string): Promise<T | null>;
  create(data: Omit<T, 'id' | 'createdAt' | 'updatedAt'>): Promise<T>;
  update(id: string, data: Partial<Omit<T, 'id' | 'createdAt'>>): Promise<T | null>;
  delete(id: string): Promise<boolean>;
}

export type EntityType = 'proveedores' | 'materiasPrimas' | 'lotes';

export interface IProveedorRepository extends IRepository<Proveedor> {
  findByNombre(nombre: string): Promise<Proveedor | null>;
}

export interface IMateriaPrimaRepository extends IRepository<MateriaPrima> {
  findByProveedorId(proveedorId: string): Promise<MateriaPrima[]>;
  findByCategoria(categoria: string): Promise<MateriaPrima[]>;
}

export interface ILoteRepository extends IRepository<Lote> {
  findByMateriaPrimaId(materiaPrimaId: string): Promise<Lote[]>;
  findByProveedorId(proveedorId: string): Promise<Lote[]>;
  findByEstado(estado: Lote['estado']): Promise<Lote[]>;
  findProximosACaducar(dias: number): Promise<Lote[]>;
  findCaducados(): Promise<Lote[]>;
}