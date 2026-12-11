import { proveedorRepository } from '../repositories';
import type { Proveedor } from '../types';

export class ProveedorService {
  async getAll(): Promise<Proveedor[]> {
    return proveedorRepository.findAll();
  }

  async getById(id: string): Promise<Proveedor | null> {
    return proveedorRepository.findById(id);
  }

  async create(data: Omit<Proveedor, 'id' | 'createdAt' | 'updatedAt'>): Promise<Proveedor> {
    // Validaciones de negocio
    if (!data.nombre?.trim()) {
      throw new Error('El nombre del proveedor es obligatorio');
    }
    if (!data.direccion?.trim()) {
      throw new Error('La dirección es obligatoria');
    }

    // Verificar duplicados
    const existing = await proveedorRepository.findByNombre(data.nombre);
    if (existing) {
      throw new Error('Ya existe un proveedor con ese nombre');
    }

    return proveedorRepository.create(data);
  }

  async update(id: string, data: Partial<Omit<Proveedor, 'id' | 'createdAt'>>): Promise<Proveedor | null> {
    if (data.nombre !== undefined && !data.nombre.trim()) {
      throw new Error('El nombre del proveedor no puede estar vacío');
    }
    if (data.direccion !== undefined && !data.direccion.trim()) {
      throw new Error('La dirección no puede estar vacía');
    }

    // Verificar duplicados si se cambia el nombre
    if (data.nombre) {
      const existing = await proveedorRepository.findByNombre(data.nombre);
      if (existing && existing.id !== id) {
        throw new Error('Ya existe un proveedor con ese nombre');
      }
    }

    return proveedorRepository.update(id, data);
  }

  async delete(id: string): Promise<boolean> {
    return proveedorRepository.delete(id);
  }

  async search(term: string): Promise<Proveedor[]> {
    const all = await this.getAll();
    const lowerTerm = term.toLowerCase();
    return all.filter(p =>
      p.nombre.toLowerCase().includes(lowerTerm) ||
      p.contacto?.toLowerCase().includes(lowerTerm) ||
      p.email?.toLowerCase().includes(lowerTerm) ||
      p.telefono?.includes(lowerTerm) ||
      p.direccion?.toLowerCase().includes(lowerTerm)
    );
  }
}

export const proveedorService = new ProveedorService();