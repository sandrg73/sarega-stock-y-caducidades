import { lotesRepository } from '../db/repositories/lotes';
import { materiasPrimasRepository } from '../db/repositories/materiasPrimas';
import { alertasConfigRepository } from '../db/repositories/alertasConfig';
import { auditLogRepository } from '../db/repositories/auditLog';
import { movimientosRepository } from '../db/repositories/movimientos';
import { Lote, MateriaPrima, AlertaConfig, nowISO } from '../db/schema';

export interface AlertaStockBajo {
  tipo: 'stock_bajo';
  materiaPrima: MateriaPrima;
  stockActual: number;
  stockMinimo: number;
  establecimientoId?: string;
}

export interface AlertaCaducidadProxima {
  tipo: 'caducidad_proxima';
  lote: Lote;
  diasRestantes: number;
  materiaPrima: MateriaPrima;
}

export interface AlertaCaducado {
  tipo: 'caducado';
  lote: Lote;
  diasCaducado: number;
  materiaPrima: MateriaPrima;
}

export interface AlertaMermaAlta {
  tipo: 'merma_alta';
  materiaPrima: MateriaPrima;
  porcentajeMerma: number;
  umbral: number;
  periodo: { desde: Date; hasta: Date };
}

export interface AlertaSinMovimiento {
  tipo: 'sin_movimiento';
  lote: Lote;
  diasSinMovimiento: number;
  materiaPrima: MateriaPrima;
}

export type Alerta =
  | AlertaStockBajo
  | AlertaCaducidadProxima
  | AlertaCaducado
  | AlertaMermaAlta
  | AlertaSinMovimiento;

/**
 * Servicio de alertas: evalúa reglas y genera notificaciones
 */
export class AlertasService {
  /**
   * Evalúa todas las alertas para una empresa
   */
  async evaluarAlertas(empresaId: string): Promise<Alerta[]> {
    const configs = await alertasConfigRepository.findHabilitadasByEmpresa(empresaId);
    const alertas: Alerta[] = [];

    for (const config of configs) {
      const estId = config.establecimientoId;

      switch (config.tipo) {
        case 'stock_bajo':
          alertas.push(...await this.evaluarStockBajo(empresaId, estId, config));
          break;
        case 'caducidad_proxima':
          alertas.push(...await this.evaluarCaducidadProxima(empresaId, estId, config));
          break;
        case 'caducado':
          alertas.push(...await this.evaluarCaducados(empresaId, estId, config));
          break;
        case 'merma_alta':
          alertas.push(...await this.evaluarMermaAlta(empresaId, estId, config));
          break;
        case 'sin_movimiento':
          alertas.push(...await this.evaluarSinMovimiento(empresaId, estId, config));
          break;
      }
    }

    return alertas;
  }

  /**
   * Evalúa stock bajo para materias primas con stockMinimo configurado
   */
  private async evaluarStockBajo(
    empresaId: string,
    establecimientoId: string | undefined,
    config: AlertaConfig
  ): Promise<AlertaStockBajo[]> {
    const mps = await materiasPrimasRepository.findConStockBajo(empresaId);
    const alertas: AlertaStockBajo[] = [];

    for (const mp of mps) {
      if (!mp.stockMinimo || mp.stockMinimo <= 0) continue;

      const stockActual = await lotesRepository.getStockActual(mp.id, establecimientoId);
      if (stockActual <= mp.stockMinimo) {
        alertas.push({
          tipo: 'stock_bajo',
          materiaPrima: mp,
          stockActual,
          stockMinimo: mp.stockMinimo,
          establecimientoId,
        });
      }
    }

    return alertas;
  }

  /**
   * Evalúa caducidad próxima (días configurados en alerta o en materia prima)
   */
  private async evaluarCaducidadProxima(
    empresaId: string,
    establecimientoId: string | undefined,
    config: AlertaConfig
  ): Promise<AlertaCaducidadProxima[]> {
    const diasAlerta = config.umbral ?? 7;
    const lotes = await lotesRepository.findProximosACaducar(empresaId, diasAlerta);

    // Filtrar por establecimiento si se especificó
    const filtrados = establecimientoId
      ? lotes.filter(l => l.establecimientoId === establecimientoId)
      : lotes;

    const alertas: AlertaCaducidadProxima[] = [];

    for (const lote of filtrados) {
      const mp = await materiasPrimasRepository.findById(lote.materiaPrimaId);
      if (!mp) continue;

      const diasRestantes = Math.ceil(
        (new Date(lote.fechaCaducidad).getTime() - Date.now()) / (1000 * 60 * 60 * 24)
      );

      alertas.push({
        tipo: 'caducidad_proxima',
        lote,
        diasRestantes,
        materiaPrima: mp,
      });
    }

    return alertas;
  }

  /**
   * Evalúa lotes ya caducados
   */
  private async evaluarCaducados(
    empresaId: string,
    establecimientoId: string | undefined,
    _config: AlertaConfig
  ): Promise<AlertaCaducado[]> {
    const lotes = await lotesRepository.findCaducados(empresaId);

    const filtrados = establecimientoId
      ? lotes.filter(l => l.establecimientoId === establecimientoId)
      : lotes;

    const alertas: AlertaCaducado[] = [];

    for (const lote of filtrados) {
      const mp = await materiasPrimasRepository.findById(lote.materiaPrimaId);
      if (!mp) continue;

      const diasCaducado = Math.ceil(
        (Date.now() - new Date(lote.fechaCaducidad).getTime()) / (1000 * 60 * 60 * 24)
      );

      alertas.push({
        tipo: 'caducado',
        lote,
        diasCaducado,
        materiaPrima: mp,
      });
    }

    return alertas;
  }

  /**
   * Evalúa merma alta (requiere análisis de movimientos - simplificado)
   */
  private async evaluarMermaAlta(
    empresaId: string,
    establecimientoId: string | undefined,
    config: AlertaConfig
  ): Promise<AlertaMermaAlta[]> {
    // Implementación simplificada: se podría calcular merma real vs entrada en un periodo
    // Por ahora retornamos array vacío - se implementaría con query de movimientos
    const umbral = config.umbral ?? 10; // %
    return [];
  }

  /**
   * Evalúa lotes sin movimiento reciente
   */
  private async evaluarSinMovimiento(
    empresaId: string,
    establecimientoId: string | undefined,
    config: AlertaConfig
  ): Promise<AlertaSinMovimiento[]> {
    const diasUmbral = config.umbral ?? 30;
    const corte = new Date(Date.now() - diasUmbral * 24 * 60 * 60 * 1000);

    // Obtener lotes disponibles
    const lotes = await lotesRepository.findByEstadoInEmpresa(empresaId, 'disponible');
    const filtrados = establecimientoId
      ? lotes.filter(l => l.establecimientoId === establecimientoId)
      : lotes;

    const alertas: AlertaSinMovimiento[] = [];

    for (const lote of filtrados) {
      // Verificar último movimiento
      const movimientos = await movimientosRepository.findByLote(lote.id);
      const ultimoMov = movimientos[movimientos.length - 1];

      if (!ultimoMov || new Date(ultimoMov.createdAt) < corte) {
        const mp = await materiasPrimasRepository.findById(lote.materiaPrimaId);
        if (!mp) continue;

        const diasSinMovimiento = ultimoMov
          ? Math.ceil((Date.now() - new Date(ultimoMov.createdAt).getTime()) / (1000 * 60 * 60 * 24))
          : Math.ceil((Date.now() - new Date(lote.fechaEntrada).getTime()) / (1000 * 60 * 60 * 24));

        alertas.push({
          tipo: 'sin_movimiento',
          lote,
          diasSinMovimiento,
          materiaPrima: mp,
        });
      }
    }

    return alertas;
  }

  /**
   * Obtiene resumen de alertas para dashboard
   */
  async getResumenAlertas(empresaId: string): Promise<{
    stockBajo: number;
    caducidadProxima: number;
    caducados: number;
    sinMovimiento: number;
  }> {
    const alertas = await this.evaluarAlertas(empresaId);
    return {
      stockBajo: alertas.filter(a => a.tipo === 'stock_bajo').length,
      caducidadProxima: alertas.filter(a => a.tipo === 'caducidad_proxima').length,
      caducados: alertas.filter(a => a.tipo === 'caducado').length,
      sinMovimiento: alertas.filter(a => a.tipo === 'sin_movimiento').length,
    };
  }
}

export const alertasService = new AlertasService();