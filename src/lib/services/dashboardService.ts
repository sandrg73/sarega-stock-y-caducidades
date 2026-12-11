import { proveedorRepository, materiaPrimaRepository, loteRepository } from '../repositories';
import type { DashboardStats, Proveedor, MateriaPrima, Lote, AlertaNivel } from '../types';
import { DIAS_ALERTA_AMARILLO, DIAS_ALERTA_ROJO } from '../types';

interface LoteEnriquecido extends Lote {
  diasRestantes: number;
  nivelAlerta: AlertaNivel;
}

export class DashboardService {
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
    const diasRestantes = this.calculateDiasRestantes(lote.fechaCaducidad);
    const nivelAlerta = this.getAlertaNivel(diasRestantes, lote.estado);
    return { ...lote, diasRestantes, nivelAlerta };
  }

  async getStats(): Promise<DashboardStats> {
    const [proveedores, materiasPrimas, lotes] = await Promise.all([
      proveedorRepository.findAll(),
      materiaPrimaRepository.findAll(),
      loteRepository.findAll(),
    ]);

    const enrichedLotes = await Promise.all(lotes.map(l => this.enrichLote(l)));

    let proximosCaducar = 0;
    let caducados = 0;
    let verde = 0, amarillo = 0, rojo = 0;

    enrichedLotes.forEach(lote => {
      if (lote.nivelAlerta === 'rojo' || lote.estado === 'caducado') {
        if (lote.diasRestantes < 0 || lote.estado === 'caducado') {
          caducados++;
        } else {
          proximosCaducar++;
        }
        rojo++;
      } else if (lote.nivelAlerta === 'amarillo') {
        proximosCaducar++;
        amarillo++;
      } else {
        verde++;
      }
    });

    // Sort by expiration date
    const sortedLotes = [...enrichedLotes].sort((a, b) => 
      new Date(a.fechaCaducidad).getTime() - new Date(b.fechaCaducidad).getTime()
    );

    return {
      totalProveedores: proveedores.length,
      totalMateriasPrimas: materiasPrimas.length,
      totalLotes: lotes.length,
      lotesProximosCaducar: proximosCaducar,
      lotesCaducados: caducados,
      valorStockTotal: 0, // Would need price data
      recentLotes: sortedLotes.slice(0, 5),
      alertCounts: { verde, amarillo, rojo },
    };
  }

  async refresh(): Promise<DashboardStats> {
    // Force re-read from storage
    return this.getStats();
  }
}

export const dashboardService = new DashboardService();