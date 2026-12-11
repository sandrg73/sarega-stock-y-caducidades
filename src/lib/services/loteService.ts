import { loteRepository, materiaPrimaRepository, proveedorRepository } from '../repositories';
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
      materiaPrimaRepository.findById(lote.materiaPrimaId),
      proveedorRepository.findById(lote.proveedorId),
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
    return loteRepository.findAll();
  }

  async getAllEnriched(): Promise<LoteEnriquecido[]> {
    const lotes = await this.getAll();
    return Promise.all(lotes.map(l => this.enrichLote(l)));
  }

  async getById(id: string): Promise<Lote | null> {
    return loteRepository.findById(id);
  }

  async getByIdEnriched(id: string): Promise<LoteEnriquecido | null> {
    const lote = await this.getById(id);
    if (!lote) return null;
    return this.enrichLote(lote);
  }

  async getByMateriaPrimaId(materiaPrimaId: string): Promise<LoteEnriquecido[]> {
    const lotes = await loteRepository.findByMateriaPrimaId(materiaPrimaId);
    return Promise.all(lotes.map(l => this.enrichLote(l)));
  }

  async getByProveedorId(proveedorId: string): Promise<LoteEnriquecido[]> {
    const lotes = await loteRepository.findByProveedorId(proveedorId);
    return Promise.all(lotes.map(l => this.enrichLote(l)));
  }

  async getByEstado(estado: Lote['estado']): Promise<LoteEnriquecido[]> {
    const lotes = await loteRepository.findByEstado(estado);
    return Promise.all(lotes.map(l => this.enrichLote(l)));
  }

  async getProximosACaducar(dias: number = DIAS_ALERTA_AMARILLO): Promise<LoteEnriquecido[]> {
    const lotes = await loteRepository.findProximosACaducar(dias);
    return Promise.all(lotes.map(l => this.enrichLote(l)));
  }

  async getCaducados(): Promise<LoteEnriquecido[]> {
    const lotes = await loteRepository.findCaducados();
    return Promise.all(lotes.map(l => this.enrichLote(l)));
  }

  async create(data: Omit<Lote, 'id' | 'createdAt' | 'updatedAt'>): Promise<Lote> {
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
    if (data.cantidad <= 0) {
      throw new Error('La cantidad debe ser mayor que cero');
    }
    if (!data.unidad?.trim()) {
      throw new Error('La unidad es obligatoria');
    }

    // Verificar que la materia prima existe
    const materia = await materiaPrimaRepository.findById(data.materiaPrimaId);
    if (!materia) {
      throw new Error('La materia prima seleccionada no existe');
    }

    // Usar proveedor de la materia prima si no se especifica
    const proveedorId = data.proveedorId || materia.proveedorId;

    // Verificar que el proveedor existe
    const proveedor = await proveedorRepository.findById(proveedorId);
    if (!proveedor) {
      throw new Error('El proveedor no existe');
    }

    // Verificar que la fecha de caducidad no sea anterior a la de entrada
    if (new Date(data.fechaCaducidad) < new Date(data.fechaEntrada)) {
      throw new Error('La fecha de caducidad no puede ser anterior a la fecha de entrada');
    }

    return loteRepository.create({
      ...data,
      proveedorId,
    });
  }

  async update(id: string, data: Partial<Omit<Lote, 'id' | 'createdAt'>>): Promise<Lote | null> {
    if (data.numeroLote !== undefined && !data.numeroLote.trim()) {
      throw new Error('El número de lote no puede estar vacío');
    }
    if (data.cantidad !== undefined && data.cantidad <= 0) {
      throw new Error('La cantidad debe ser mayor que cero');
    }
    if (data.fechaEntrada && data.fechaCaducidad && new Date(data.fechaCaducidad) < new Date(data.fechaEntrada)) {
      throw new Error('La fecha de caducidad no puede ser anterior a la fecha de entrada');
    }

    // Si se cambia la materia prima, actualizar proveedor y unidad
    if (data.materiaPrimaId) {
      const materia = await materiaPrimaRepository.findById(data.materiaPrimaId);
      if (!materia) {
        throw new Error('La materia prima seleccionada no existe');
      }
      data.proveedorId = data.proveedorId || materia.proveedorId;
      data.unidad = data.unidad || materia.unidad;
    }

    return loteRepository.update(id, data);
  }

  async delete(id: string): Promise<boolean> {
    return loteRepository.delete(id);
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
    return materiaPrimaRepository.findAll();
  }

  async getProveedores(): Promise<Proveedor[]> {
    return proveedorRepository.findAll();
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