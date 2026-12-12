import { materiasPrimasRepository, proveedoresRepository } from '@/db/repositories';
import { getCurrentEmpresaId } from './empresaHelper';
import type { MateriaPrima, Proveedor } from '../types';

export class MateriaPrimaService {
  private async getEmpresaId(): Promise<string> {
    const empresaId = await getCurrentEmpresaId();
    if (!empresaId) {
      throw new Error('No hay empresa configurada. Configure una empresa primero.');
    }
    return empresaId;
  }

  async getAll(): Promise<MateriaPrima[]> {
    const empresaId = await this.getEmpresaId();
    return materiasPrimasRepository.findByEmpresa(empresaId);
  }

  async getActive(): Promise<MateriaPrima[]> {
    const empresaId = await this.getEmpresaId();
    return materiasPrimasRepository.findActiveByEmpresa(empresaId);
  }

  async getById(id: string): Promise<MateriaPrima | null> {
    return materiasPrimasRepository.findById(id);
  }

  async getByProveedorId(proveedorId: string): Promise<MateriaPrima[]> {
    const empresaId = await this.getEmpresaId();
    return materiasPrimasRepository.findByProveedor(empresaId, proveedorId);
  }

  async getByCategoria(categoria: string): Promise<MateriaPrima[]> {
    const empresaId = await this.getEmpresaId();
    return materiasPrimasRepository.findByCategoria(empresaId, categoria);
  }

  async getCategorias(): Promise<string[]> {
    const materias = await this.getActive();
    const categorias = new Set(materias.map(m => m.categoria).filter(Boolean));
    return Array.from(categorias).sort();
  }

  async create(data: Omit<MateriaPrima, 'id' | 'createdAt' | 'updatedAt' | 'empresaId'>): Promise<MateriaPrima> {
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
    if (!data.proveedorPreferidoId?.trim()) {
      throw new Error('El proveedor es obligatorio');
    }
    if (data.stockMinimo !== undefined && data.stockMinimo < 0) {
      throw new Error('El stock mínimo no puede ser negativo');
    }
    if (data.stockMaximo !== undefined && data.stockMaximo < 0) {
      throw new Error('El stock máximo no puede ser negativo');
    }
    if (data.stockMaximo !== undefined && data.stockMaximo > 0 && data.stockMinimo !== undefined && data.stockMinimo > data.stockMaximo) {
      throw new Error('El stock mínimo no puede ser mayor que el stock máximo');
    }

    const empresaId = await this.getEmpresaId();

    // Verificar que el proveedor existe y pertenece a la empresa
    const proveedor = await proveedoresRepository.findById(data.proveedorPreferidoId);
    if (!proveedor || proveedor.empresaId !== empresaId || proveedor.deletedAt) {
      throw new Error('El proveedor seleccionado no existe o no pertenece a esta empresa');
    }

    return materiasPrimasRepository.createForEmpresa(empresaId, data as any);
  }

  async update(id: string, data: Partial<Omit<MateriaPrima, 'id' | 'createdAt' | 'empresaId'>>): Promise<MateriaPrima | null> {
    if (data.nombre !== undefined && !data.nombre.trim()) {
      throw new Error('El nombre no puede estar vacío');
    }
    if (data.categoria !== undefined && !data.categoria.trim()) {
      throw new Error('La categoría no puede estar vacía');
    }
    if (data.unidad !== undefined && !data.unidad.trim()) {
      throw new Error('La unidad no puede estar vacía');
    }
    if (data.proveedorPreferidoId !== undefined && !data.proveedorPreferidoId.trim()) {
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
    if (data.proveedorPreferidoId) {
      const proveedor = await proveedoresRepository.findById(data.proveedorPreferidoId);
      if (!proveedor || proveedor.deletedAt) {
        throw new Error('El proveedor seleccionado no existe');
      }
    }

    return materiasPrimasRepository.update(id, data as any);
  }

  async delete(id: string): Promise<boolean> {
    // Soft delete
    return materiasPrimasRepository.softDelete(id);
  }

  async search(term: string, categoriaFilter?: string): Promise<MateriaPrima[]> {
    const empresaId = await this.getEmpresaId();
    let materias = await materiasPrimasRepository.findByEmpresa(empresaId);
    
    // Filtrar eliminados
    materias = materias.filter(m => !m.deletedAt);

    if (categoriaFilter && categoriaFilter !== 'all') {
      materias = materias.filter(m => m.categoria === categoriaFilter);
    }

    if (!term) return materias;

    const lowerTerm = term.toLowerCase();
    const proveedores = await proveedoresRepository.findByEmpresa(empresaId);
    const proveedorMap = new Map(proveedores.map(p => [p.id, p.nombre]));

    return materias.filter(m =>
      m.nombre.toLowerCase().includes(lowerTerm) ||
      m.categoria.toLowerCase().includes(lowerTerm) ||
      proveedorMap.get(m.proveedorPreferidoId)?.toLowerCase().includes(lowerTerm)
    );
  }

  async getProveedores(): Promise<Proveedor[]> {
    const empresaId = await this.getEmpresaId();
    return proveedoresRepository.findActiveByEmpresa(empresaId);
  }
}

export const materiaPrimaService = new MateriaPrimaService();