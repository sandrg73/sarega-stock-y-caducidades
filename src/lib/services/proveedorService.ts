import { proveedoresRepository } from '@/db/repositories';
import { getCurrentEmpresaId } from './empresaHelper';
import type { Proveedor } from '../types';

export class ProveedorService {
  private async getEmpresaId(): Promise<string> {
    const empresaId = await getCurrentEmpresaId();
    if (!empresaId) {
      throw new Error('No hay empresa configurada. Configure una empresa primero.');
    }
    return empresaId;
  }

  async getAll(): Promise<Proveedor[]> {
    const empresaId = await this.getEmpresaId();
    return proveedoresRepository.findByEmpresa(empresaId);
  }

  async getActive(): Promise<Proveedor[]> {
    const empresaId = await this.getEmpresaId();
    return proveedoresRepository.findActiveByEmpresa(empresaId);
  }

  async getById(id: string): Promise<Proveedor | null> {
    return proveedoresRepository.findById(id);
  }

  async create(data: Omit<Proveedor, 'id' | 'createdAt' | 'updatedAt' | 'empresaId'>): Promise<Proveedor> {
    // Validaciones de negocio
    if (!data.nombre?.trim()) {
      throw new Error('El nombre del proveedor es obligatorio');
    }
    if (!data.direccion?.trim()) {
      throw new Error('La dirección es obligatoria');
    }

    const empresaId = await this.getEmpresaId();

    // Verificar duplicados por CIF si se proporciona
    if (data.cif?.trim()) {
      const existing = await proveedoresRepository.findByCifInEmpresa(empresaId, data.cif);
      if (existing) {
        throw new Error('Ya existe un proveedor con ese CIF en esta empresa');
      }
    }

    // Verificar duplicados por nombre
    const allProveedores = await proveedoresRepository.findByEmpresa(empresaId);
    const nombreExists = allProveedores.some(p => p.nombre.toLowerCase() === data.nombre.toLowerCase() && !p.deletedAt);
    if (nombreExists) {
      throw new Error('Ya existe un proveedor con ese nombre');
    }

    return proveedoresRepository.createForEmpresa(empresaId, data as any);
  }

  async update(id: string, data: Partial<Omit<Proveedor, 'id' | 'createdAt' | 'empresaId'>>): Promise<Proveedor | null> {
    if (data.nombre !== undefined && !data.nombre.trim()) {
      throw new Error('El nombre del proveedor no puede estar vacío');
    }
    if (data.direccion !== undefined && !data.direccion.trim()) {
      throw new Error('La dirección no puede estar vacía');
    }

    // Verificar duplicados si se cambia el nombre
    if (data.nombre) {
      const empresaId = await this.getEmpresaId();
      const allProveedores = await proveedoresRepository.findByEmpresa(empresaId);
      const nombreExists = allProveedores.some(p => 
        p.id !== id && p.nombre.toLowerCase() === data.nombre!.toLowerCase() && !p.deletedAt
      );
      if (nombreExists) {
        throw new Error('Ya existe un proveedor con ese nombre');
      }
    }

    // Verificar duplicados por CIF si se cambia
    if (data.cif?.trim()) {
      const empresaId = await this.getEmpresaId();
      const existing = await proveedoresRepository.findByCifInEmpresa(empresaId, data.cif);
      if (existing && existing.id !== id) {
        throw new Error('Ya existe un proveedor con ese CIF');
      }
    }

    return proveedoresRepository.update(id, data as any);
  }

  async delete(id: string): Promise<boolean> {
    // Soft delete
    return proveedoresRepository.softDelete(id);
  }

  async search(term: string): Promise<Proveedor[]> {
    const empresaId = await this.getEmpresaId();
    const all = await proveedoresRepository.findByEmpresa(empresaId);
    const lowerTerm = term.toLowerCase();
    return all.filter(p => 
      !p.deletedAt && (
        p.nombre.toLowerCase().includes(lowerTerm) ||
        p.contacto?.toLowerCase().includes(lowerTerm) ||
        p.email?.toLowerCase().includes(lowerTerm) ||
        p.telefono?.includes(lowerTerm) ||
        p.direccion?.toLowerCase().includes(lowerTerm) ||
        p.cif?.toLowerCase().includes(lowerTerm)
      )
    );
  }
}

export const proveedorService = new ProveedorService();