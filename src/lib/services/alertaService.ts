import { empresasRepository, lotesRepository, materiasPrimasRepository, proveedoresRepository } from '@/db/repositories';
import { diasHasta } from '@/lib/fechasLote';
import type { Lote } from '@/db/schema';
import { getCurrentEmpresaId } from './empresaHelper';
import type { AlertaNivel } from '../types';
import { DIAS_ALERTA_AMARILLO, DIAS_ALERTA_ROJO } from '../types';

export type TabAlerta = 'all' | 'rojo' | 'amarillo' | 'verde' | 'caducados';
type TabType = TabAlerta;
export interface AlertaDeLote extends Lote {
  diasRestantes: number;
  nivelAlerta: AlertaNivel;
  materiaPrimaNombre: string;
  proveedorNombre: string;
  cantidad: number;
  notas?: string;
}

type AlertaLote = AlertaDeLote;

export class AlertaService {
  private async getEmpresaId(): Promise<string> {
    const empresaId = await getCurrentEmpresaId() || (await empresasRepository.getDefault())?.id;
    if (!empresaId) {
      throw new Error('No hay empresa configurada. Configure una empresa primero.');
    }
    return empresaId;
  }

  private calculateDiasRestantes(fechaCaducidad: string): number {
    return diasHasta(fechaCaducidad);
  }

  private getAlertaNivel(dias: number, estado: Lote['estado']): AlertaNivel {
    if (estado === 'caducado' || dias < 0) return 'rojo';
    if (dias <= DIAS_ALERTA_ROJO) return 'rojo';
    if (dias <= DIAS_ALERTA_AMARILLO) return 'amarillo';
    return 'verde';
  }

  private async enrichLote(lote: Lote): Promise<AlertaLote> {
    const [materia, proveedor] = await Promise.all([
      materiasPrimasRepository.findById(lote.materiaPrimaId),
      lote.proveedorId ? proveedoresRepository.findById(lote.proveedorId) : undefined,
    ]);

    const diasRestantes = this.calculateDiasRestantes(lote.fechaCaducidad);
    const nivelAlerta = this.getAlertaNivel(diasRestantes, lote.estado);

    return {
      ...lote,
      cantidad: lote.cantidadActual,
      notas: lote.observaciones,
      diasRestantes,
      nivelAlerta,
      materiaPrimaNombre: materia?.nombre || 'Desconocida',
      proveedorNombre: proveedor?.nombre || 'Desconocido',
    };
  }

  async getAllAlertas(): Promise<AlertaLote[]> {
    const empresaId = await this.getEmpresaId();
    const lotes = await lotesRepository.findByEmpresa(empresaId);
    const activeLotes = lotes.filter(l => !l.deletedAt);
    const enriched = await Promise.all(activeLotes.map(l => this.enrichLote(l)));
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