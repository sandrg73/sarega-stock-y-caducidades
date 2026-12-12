import { empresasRepository, proveedoresRepository, materiasPrimasRepository, lotesRepository, establecimientosRepository } from '@/db/repositories';
import { getCurrentEmpresaId } from './empresaHelper';
import type { Lote } from '@/db/schema';
import { diasHasta } from '@/lib/fechasLote';
import type { DashboardStats as Resumen, AlertaNivel } from '../types';
import { DIAS_ALERTA_AMARILLO, DIAS_ALERTA_ROJO } from '../types';

export interface DashboardStats extends Resumen {
  recentLotes: Lote[];
  alertCounts: Record<AlertaNivel, number>;
  empresaNombre?: string;
  totalEstablecimientos?: number;
}

interface LoteEnriquecido extends Lote {
  diasRestantes: number;
  nivelAlerta: AlertaNivel;
  materiaPrimaNombre: string;
  proveedorNombre: string;
  establecimientoNombre: string;
}

export class DashboardService {
  private async getEmpresaId(): Promise<string> {
    const empresaId = await getCurrentEmpresaId();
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

  private async enrichLote(lote: Lote): Promise<LoteEnriquecido> {
    const [materia, proveedor, establecimiento] = await Promise.all([
      materiasPrimasRepository.findById(lote.materiaPrimaId),
      lote.proveedorId ? proveedoresRepository.findById(lote.proveedorId) : undefined,
      establecimientosRepository.findById(lote.establecimientoId),
    ]);

    const diasRestantes = this.calculateDiasRestantes(lote.fechaCaducidad);
    const nivelAlerta = this.getAlertaNivel(diasRestantes, lote.estado);

    return {
      ...lote,
      diasRestantes,
      nivelAlerta,
      materiaPrimaNombre: materia?.nombre || 'Desconocida',
      proveedorNombre: proveedor?.nombre || 'Desconocido',
      establecimientoNombre: establecimiento?.nombre || 'Desconocido',
    };
  }

  async getStats(): Promise<DashboardStats> {
    const empresaId = await this.getEmpresaId();

    // Obtener empresa para información adicional
    const empresa = await empresasRepository.findById(empresaId);

    const [proveedores, materiasPrimas, lotes, establecimientos] = await Promise.all([
      proveedoresRepository.findActiveByEmpresa(empresaId),
      materiasPrimasRepository.findActiveByEmpresa(empresaId),
      lotesRepository.findByEmpresa(empresaId),
      establecimientosRepository.findByEmpresa(empresaId),
    ]);

    // Filtrar eliminados
    const activeLotes = lotes.filter(l => !l.deletedAt);

    const enrichedLotes = await Promise.all(activeLotes.map(l => this.enrichLote(l)));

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
      totalLotes: activeLotes.length,
      lotesProximosCaducar: proximosCaducar,
      lotesCaducados: caducados,
      valorStockTotal: 0, // Would need price data
      recentLotes: sortedLotes.slice(0, 5),
      alertCounts: { verde, amarillo, rojo },
      empresaNombre: empresa?.nombre || 'Sin empresa',
      totalEstablecimientos: establecimientos.filter(e => !e.deletedAt).length,
    };
  }

  async refresh(): Promise<DashboardStats> {
    return this.getStats();
  }
}

export const dashboardService = new DashboardService();