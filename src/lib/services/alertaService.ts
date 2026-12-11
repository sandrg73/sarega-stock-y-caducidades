import { loteRepository, materiaPrimaRepository, proveedorRepository } from '../repositories';
import type { Lote, MateriaPrima, Proveedor, AlertaNivel, AlertaLote } from '../types';
import { DIAS_ALERTA_AMARILLO, DIAS_ALERTA_ROJO } from '../types';

type TabType = 'all' | 'rojo' | 'amarillo' | 'verde' | 'caducados';

export class AlertaService {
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

  private async enrichLote(lote: Lote): Promise<AlertaLote> {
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
    };
  }

  async getAllAlertas(): Promise<AlertaLote[]> {
    const lotes = await loteRepository.findAll();
    const enriched = await Promise.all(lotes.map(l => this.enrichLote(l)));
    return enriched.sort((a, b) => a.diasRestantes - b.diasRestantes);
  }

  async getAlertasByTab(tab: TabType): Promise<AlertaLote[]> {
    const all = await this.getAllAlertas();
    
    switch (tab) {
      case 'rojo':
        return all.filter(a => a.nivelAlerta === 'rojo' && a.estado !== 'caducado' && a.diasRestantes >= 0);
      case 'amarillo':
        return all.filter(a => a.nivelAlerta === 'amarillo');
      case 'verde':
        return all.filter(a => a.nivelAlerta === 'verde');
      case 'caducados':
        return all.filter(a => a.estado === 'caducado' || a.diasRestantes < 0);
      default:
        return all;
    }
  }

  async getTabCounts(): Promise<Record<TabType, number>> {
    const all = await this.getAllAlertas();
    return {
      all: all.length,
      rojo: all.filter(a => a.nivelAlerta === 'rojo' && a.estado !== 'caducado' && a.diasRestantes >= 0).length,
      amarillo: all.filter(a => a.nivelAlerta === 'amarillo').length,
      verde: all.filter(a => a.nivelAlerta === 'verde').length,
      caducados: all.filter(a => a.estado === 'caducado' || a.diasRestantes < 0).length,
    };
  }

  async refresh(): Promise<AlertaLote[]> {
    return this.getAllAlertas();
  }
}

export const alertaService = new AlertaService();