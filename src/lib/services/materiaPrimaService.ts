import { materiaPrimaRepository, proveedorRepository } from '../repositories';
import type { MateriaPrima, Proveedor } from '../types';

export class MateriaPrimaService {
  async getAll(): Promise<MateriaPrima[]> {
    return materiaPrimaRepository.findAll();
  }

  async getById(id: string): Promise<MateriaPrima | null> {
    return materiaPrimaRepository.findById(id);
  }

  async getByProveedorId(proveedorId: string): Promise<MateriaPrima[]> {
    return materiaPrimaRepository.findByProveedorId(proveedorId);
  }

  async getByCategoria(categoria: string): Promise<MateriaPrima[]> {
    return materiaPrimaRepository.findByCategoria(categoria);
  }

  async getCategorias(): Promise<string[]> {
    const materias = await this.getAll();
    const categorias = new Set(materias.map(m => m.categoria));
    return Array.from(categorias).sort();
  }

  async create(data: Omit<MateriaPrima, 'id' | 'createdAt' | 'updatedAt'>): Promise<MateriaPrima> {
    // Validaciones de negocio
    if (!data.nombre?.trim()) {
      throw new Error('El nombre de la materia prima es obligatorio');
    }
    if (!data.categoria?.trim()) {
      throw new Error('La categoría es obligatoria');
    }
    if (!data.unidad?.trim()) {
      throw new Error('La unidad de medida es obligatoria');
    }
    if (!data.proveedorId?.trim()) {
      throw new Error('El proveedor es obligatorio');
    }
    if (data.stockMinimo < 0) {
      throw new Error('El stock mínimo no puede ser negativo');
    }
    if (data.stockMaximo < 0) {
      throw new Error('El stock máximo no puede ser negativo');
    }
    if (data.stockMaximo > 0 && data.stockMinimo > data.stockMaximo) {
      throw new Error('El stock mínimo no puede ser mayor que el stock máximo');
    }

    // Verificar que el proveedor existe
    const proveedor = await proveedorRepository.findById(data.proveedorId);
    if (!proveedor) {
      throw new Error('El proveedor seleccionado no existe');
    }

    return materiaPrimaRepository.create(data);
  }

  async update(id: string, data: Partial<Omit<MateriaPrima, 'id' | 'createdAt'>>): Promise<MateriaPrima | null> {
    if (data.nombre !== undefined && !data.nombre.trim()) {
      throw new Error('El nombre no puede estar vacío');
    }
    if (data.categoria !== undefined && !data.categoria.trim()) {
      throw new Error('La categoría no puede estar vacía');
    }
    if (data.unidad !== undefined && !data.unidad.trim()) {
      throw new Error('La unidad no puede estar vacía');
    }
    if (data.proveedorId !== undefined && !data.proveedorId.trim()) {
      throw new Error('El proveedor es obligatorio');
    }
    if (data.stockMinimo !== undefined && data.stockMinimo < 0) {
      throw new Error('El stock mínimo no puede ser negativo');
    }
    if (data.stockMaximo !== undefined && data.stockMaximo < 0) {
      throw new Error('El stock máximo no puede ser negativo');
    }
    if (data.stockMinimo !== undefined && data.stockMaximo !== undefined && 
        data.stockMaximo > 0 && data.stockMinimo > data.stockMaximo) {
      throw new Error('El stock mínimo no puede ser mayor que el stock máximo');
    }

    // Verificar que el proveedor existe si se cambia
    if (data.proveedorId) {
      const proveedor = await proveedorRepository.findById(data.proveedorId);
      if (!proveedor) {
        throw new Error('El proveedor seleccionado no existe');
      }
    }

    return materiaPrimaRepository.update(id, data);
  }

  async delete(id: string): Promise<boolean> {
    return materiaPrimaRepository.delete(id);
  }

  async search(term: string, categoriaFilter?: string): Promise<MateriaPrima[]> {
    let materias = await this.getAll();
    
    if (categoriaFilter && categoriaFilter !== 'all') {
      materias = materias.filter(m => m.categoria === categoriaFilter);
    }

    if (!term) return materias;

    const lowerTerm = term.toLowerCase();
    const proveedores = await proveedorRepository.findAll();
    const proveedorMap = new Map(proveedores.map(p => [p.id, p.nombre]));

    return materias.filter(m =>
      m.nombre.toLowerCase().includes(lowerTerm) ||
      m.categoria.toLowerCase().includes(lowerTerm) ||
      proveedorMap.get(m.proveedorId)?.toLowerCase().includes(lowerTerm)
    );
  }

  async getProveedores(): Promise<Proveedor[]> {
    return proveedorRepository.findAll();
  }
}

export const materiaPrimaService = new MateriaPrimaService();