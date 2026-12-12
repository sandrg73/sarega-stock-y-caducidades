import { lotesRepository, materiasPrimasRepository, proveedoresRepository } from '@/db/repositories';
import { getCurrentEmpresaId } from './empresaHelper';
import type { Lote, MateriaPrima, Proveedor, AlertaNivel } from '../types';
import { DIAS_ALERTA_AMARILLO, DIAS_ALERTA_ROJO } from '../types';

interface LoteEnriquecido extends Lote {
  diasRestantes: number;
  nivelAlerta: AlertaNivel;
  materiaPrimaNombre: string;
  proveedorNombre: string;
  unidad: string;
}

export class LoteService {
  private async getEmpresaId(): Promise<string> {
    const empresaId = await getCurrentEmpresaId();
    if (!empresaId) {
      throw new Error('No hay empresa configurada. Configure una empresa primero.');
    }
    return empresaId;
  }

  private calculateDiasRestantes(fechaCaducidad: string): number {
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const caducidad = new Date(fechaCaducidad);
    caducidad.setHours(0, 0, 0, 0);
    return Math.ceil((caducidad.getTime() - hoy.getTime()) / (1000 * 60 * 60 * 24));
  }

  private getAlertaNivel(dias: number, estado: Lote['estado']): AlertaNivel {
    if (estado === 'caducado' || dias < 0) return 'rojo';
    if (dias <= DIAS_ALERTA_ROJO) return 'rojo';
    if (dias <= DIAS_ALERTA_AMARILLO) return 'amarillo';
    return 'verde';
  }

  private async enrichLote(lote: Lote): Promise<LoteEnriquecido> {
    const [materia, proveedor] = await Promise.all([
      materiasPrimasRepository.findById(lote.materiaPrimaId),
      proveedoresRepository.findById(lote.proveedorId),
    ]);

    const diasRestantes = this.calculateDiasRestantes(lote.fechaCaducidad);
    const nivelAlerta = this.getAlertaNivel(diasRestantes, lote.estado);

    return {
      ...lote,
      diasRestantes,
      nivelAlerta,
      materiaPrimaNombre: materia?.nombre || 'Desconocida',
      proveedorNombre: proveedor?.nombre || 'Desconocido',
      unidad: materia?.unidad || lote.unidad,
    };
  }

  async getAll(): Promise<Lote[]> {
    const empresaId = await this.getEmpresaId();
    return lotesRepository.findByEmpresa(empresaId);
  }

  async getAllEnriched(): Promise<LoteEnriquecido[]> {
    const lotes = await this.getAll();
    return Promise.all(lotes.map(l => this.enrichLote(l)));
  }

  async getById(id: string): Promise<Lote | null> {
    return lotesRepository.findById(id);
  }

  async getByIdEnriched(id: string): Promise<LoteEnriquecido | null> {
    const lote = await this.getById(id);
    if (!lote) return null;
    return this.enrichLote(lote);
  }

  async getByMateriaPrimaId(materiaPrimaId: string): Promise<LoteEnriquecido[]> {
    const empresaId = await this.getEmpresaId();
    const lotes = await lotesRepository.findByMateriaPrima(materiaPrimaId);
    // Filtrar por empresa por seguridad
    const filtered = lotes.filter(l => l.empresaId === empresaId && !l.deletedAt);
    return Promise.all(filtered.map(l => this.enrichLote(l)));
  }

  async getByProveedorId(proveedorId: string): Promise<LoteEnriquecido[]> {
    const empresaId = await this.getEmpresaId();
    const all = await lotesRepository.findByEmpresa(empresaId);
    const filtered = all.filter(l => l.proveedorId === proveedorId && !l.deletedAt);
    return Promise.all(filtered.map(l => this.enrichLote(l)));
  }

  async getByEstado(estado: Lote['estado']): Promise<LoteEnriquecido[]> {
    const empresaId = await this.getEmpresaId();
    const lotes = await lotesRepository.findByEstadoInEmpresa(empresaId, estado);
    return Promise.all(lotes.map(l => this.enrichLote(l)));
  }

  async getByEstablecimiento(establecimientoId: string): Promise<LoteEnriquecido[]> {
    const empresaId = await this.getEmpresaId();
    const lotes = await lotesRepository.findByEstablecimiento(establecimientoId);
    // Filtrar por empresa por seguridad
    const filtered = lotes.filter(l => l.empresaId === empresaId && !l.deletedAt);
    return Promise.all(filtered.map(l => this.enrichLote(l)));
  }

  async getProximosACaducar(dias: number = DIAS_ALERTA_AMARILLO): Promise<LoteEnriquecido[]> {
    const empresaId = await this.getEmpresaId();
    const lotes = await lotesRepository.findProximosACaducar(empresaId, dias);
    return Promise.all(lotes.map(l => this.enrichLote(l)));
  }

  async getCaducados(): Promise<LoteEnriquecido[]> {
    const empresaId = await this.getEmpresaId();
    const lotes = await lotesRepository.findCaducados(empresaId);
    return Promise.all(lotes.map(l => this.enrichLote(l)));
  }

  async create(data: Omit<Lote, 'id' | 'createdAt' | 'updatedAt' | 'empresaId'>): Promise<Lote> {
    // Validaciones de negocio
    if (!data.materiaPrimaId?.trim()) {
      throw new Error('La materia prima es obligatoria');
    }
    if (!data.numeroLote?.trim()) {
      throw new Error('El número de lote es obligatorio');
    }
    if (!data.fechaEntrada?.trim()) {
      throw new Error('La fecha de entrada es obligatoria');
    }
    if (!data.fechaCaducidad?.trim()) {
      throw new Error('La fecha de caducidad es obligatoria');
    }
    if (data.cantidadInicial <= 0) {
      throw new Error('La cantidad debe ser mayor que cero');
    }
    if (!data.unidad?.trim()) {
      throw new Error('La unidad es obligatoria');
    }
    if (!data.establecimientoId?.trim()) {
      throw new Error('El establecimiento es obligatorio');
    }

    const empresaId = await this.getEmpresaId();

    // Verificar que la materia prima existe y pertenece a la empresa
    const materia = await materiasPrimasRepository.findById(data.materiaPrimaId);
    if (!materia || materia.empresaId !== empresaId || materia.deletedAt) {
      throw new Error('La materia prima seleccionada no existe o no pertenece a esta empresa');
    }

    // Verificar que el proveedor existe y pertenece a la empresa
    const proveedorId = data.proveedorId || materia.proveedorPreferidoId;
    const proveedor = await proveedoresRepository.findById(proveedorId);
    if (!proveedor || proveedor.empresaId !== empresaId || proveedor.deletedAt) {
      throw new Error('El proveedor no existe o no pertenece a esta empresa');
    }

    // Verificar que la fecha de caducidad no sea anterior a la de entrada
    if (new Date(data.fechaCaducidad) < new Date(data.fechaEntrada)) {
      throw new Error('La fecha de caducidad no puede ser anterior a la fecha de entrada');
    }

    return lotesRepository.createForEmpresa(empresaId, {
      ...data,
      proveedorId,
      cantidadActual: data.cantidadInicial,
    } as any);
  }

  async update(id: string, data: Partial<Omit<Lote, 'id' | 'createdAt' | 'empresaId'>>): Promise<Lote | null> {
    if (data.numeroLote !== undefined && !data.numeroLote.trim()) {
      throw new Error('El número de lote no puede estar vacío');
    }
    if (data.cantidadInicial !== undefined && data.cantidadInicial <= 0) {
      throw new Error('La cantidad debe ser mayor que cero');
    }
    if (data.fechaEntrada && data.fechaCaducidad && new Date(data.fechaCaducidad) < new Date(data.fechaEntrada)) {
      throw new Error('La fecha de caducidad no puede ser anterior a la fecha de entrada');
    }

    // Si se cambia la materia prima, actualizar proveedor y unidad
    if (data.materiaPrimaId) {
      const materia = await materiasPrimasRepository.findById(data.materiaPrimaId);
      if (!materia) {
        throw new Error('La materia prima seleccionada no existe');
      }
      data.proveedorId = data.proveedorId || materia.proveedorPreferidoId;
      data.unidad = data.unidad || materia.unidad;
    }

    return lotesRepository.update(id, data as any);
  }

  async delete(id: string): Promise<boolean> {
    // Soft delete
    return lotesRepository.softDelete(id);
  }

  async search(
    term: string,
    estadoFilter?: string,
    alertaFilter?: string
  ): Promise<LoteEnriquecido[]> {
    let lotes = await this.getAllEnriched();

    if (term) {
      const lowerTerm = term.toLowerCase();
      lotes = lotes.filter(l =>
        l.numeroLote.toLowerCase().includes(lowerTerm) ||
        l.materiaPrimaNombre.toLowerCase().includes(lowerTerm) ||
        l.proveedorNombre.toLowerCase().includes(lowerTerm) ||
        l.ubicacion?.toLowerCase().includes(lowerTerm)
      );
    }

    if (estadoFilter && estadoFilter !== 'all') {
      lotes = lotes.filter(l => l.estado === estadoFilter);
    }

    if (alertaFilter && alertaFilter !== 'all') {
      lotes = lotes.filter(l => l.nivelAlerta === alertaFilter);
    }

    return lotes;
  }

  async getMateriasPrimas(): Promise<MateriaPrima[]> {
    const empresaId = await this.getEmpresaId();
    return materiasPrimasRepository.findActiveByEmpresa(empresaId);
  }

  async getProveedores(): Promise<Proveedor[]> {
    const empresaId = await this.getEmpresaId();
    return proveedoresRepository.findActiveByEmpresa(empresaId);
  }

  async getAlertCounts(): Promise<Record<AlertaNivel, number>> {
    const lotes = await this.getAllEnriched();
    return lotes.reduce((acc, l) => {
      acc[l.nivelAlerta]++;
      return acc;
    }, { verde: 0, amarillo: 0, rojo: 0 } as Record<AlertaNivel, number>);
  }
}

export const loteService = new LoteService();