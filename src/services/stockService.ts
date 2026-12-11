import { lotesRepository } from '../db/repositories';
import { movimientosRepository } from '../db/repositories/movimientos';
import { materiasPrimasRepository } from '../db/repositories/materiasPrimas';
import { auditLogRepository } from '../db/repositories/auditLog';
import { Lote, Movimiento, TipoMovimiento, MateriaPrima, generateId, nowISO } from '../db/schema';

export interface ConsumoRequest {
  empresaId: string;
  establecimientoId: string;
  materiaPrimaId: string;
  cantidad: number;
  unidad: string;
  motivo?: string;
  referencia?: string;
  usuarioId?: string;
  documentoId?: string;
  estrategia?: 'FIFO' | 'FEFO'; // First In First Out / First Expired First Out
}

export interface ConsumoResult {
  movimientos: Movimiento[];
  lotesAfectados: Lote[];
  cantidadConsumida: number;
  cantidadFaltante: number; // > 0 si no hay stock suficiente
}

export interface EntradaRequest {
  empresaId: string;
  establecimientoId: string;
  materiaPrimaId: string;
  proveedorId?: string;
  numeroLote: string;
  fechaEntrada: string; // ISO date
  fechaCaducidad: string; // ISO date
  cantidad: number;
  unidad: string;
  ubicacion?: string;
  temperatura?: number;
  observaciones?: string;
  costeUnitario?: number;
  documentoEntradaId?: string;
  usuarioId?: string;
}

export interface EntradaResult {
  lote: Lote;
  movimiento: Movimiento;
}

/**
 * Servicio de stock: lógica de negocio para entradas, salidas, FIFO/FEFO, validaciones
 */
export class StockService {
  /**
   * Registra una entrada de mercancía (crea lote + movimiento entrada)
   */
  async registrarEntrada(request: EntradaRequest): Promise<EntradaResult> {
    // Validaciones
    if (request.cantidad <= 0) throw new Error('La cantidad debe ser mayor que 0');
    if (new Date(request.fechaCaducidad) < new Date(request.fechaEntrada)) {
      throw new Error('La fecha de caducidad no puede ser anterior a la de entrada');
    }

    const mp = await materiasPrimasRepository.findById(request.materiaPrimaId);
    if (!mp) throw new Error('Materia prima no encontrada');
    if (mp.unidad !== request.unidad) {
      throw new Error(`Unidad incompatible: la materia prima usa ${mp.unidad}, se intentó ingresar ${request.unidad}`);
    }

    // Crear lote
    const lote: Lote = {
      id: generateId('lot', request.empresaId, request.materiaPrimaId, request.numeroLote),
      empresaId: request.empresaId,
      establecimientoId: request.establecimientoId,
      materiaPrimaId: request.materiaPrimaId,
      proveedorId: request.proveedorId,
      numeroLote: request.numeroLote,
      fechaEntrada: request.fechaEntrada,
      fechaCaducidad: request.fechaCaducidad,
      cantidadInicial: request.cantidad,
      cantidadActual: request.cantidad,
      unidad: request.unidad,
      ubicacion: request.ubicacion,
      temperatura: request.temperatura,
      observaciones: request.observaciones,
      estado: 'disponible',
      costeUnitario: request.costeUnitario,
      documentoEntradaId: request.documentoEntradaId,
      createdAt: nowISO(),
      updatedAt: nowISO(),
    };

    // Crear movimiento de entrada
    const movimiento: Movimiento = {
      id: generateId('mov', 'entrada', lote.id),
      empresaId: request.empresaId,
      establecimientoId: request.establecimientoId,
      loteId: lote.id,
      materiaPrimaId: request.materiaPrimaId,
      tipo: 'entrada',
      cantidad: request.cantidad,
      cantidadAnterior: 0,
      cantidadPosterior: request.cantidad,
      unidad: request.unidad,
      motivo: request.motivo || 'Entrada de mercancía',
      referencia: request.referencia,
      usuarioId: request.usuarioId,
      documentoId: request.documentoEntradaId,
      costeTotal: request.costeUnitario ? request.costeUnitario * request.cantidad : undefined,
      createdAt: nowISO(),
      updatedAt: nowISO(),
    };

    // Persistir en transacción
    await this.persistEntrada(lote, movimiento);

    // Audit log
    await auditLogRepository.log({
      empresaId: request.empresaId,
      establecimientoId: request.establecimientoId,
      entidad: 'lote',
      entidadId: lote.id,
      accion: 'create',
      cambios: {
        cantidadActual: { anterior: 0, posterior: request.cantidad },
      },
      usuarioId: request.usuarioId,
    });

    return { lote, movimiento };
  }

  private async persistEntrada(lote: Lote, movimiento: Movimiento): Promise<void> {
    const { getDB } = await import('../db/connection');
    const db = await getDB();
    const tx = db.transaction(['lotes', 'movimientos'], 'readwrite');
    await tx.objectStore('lotes').put(lote);
    await tx.objectStore('movimientos').put(movimiento);
    await tx.done;
  }

  /**
   * Registra un consumo/salida aplicando FIFO o FEFO
   */
  async registrarConsumo(request: ConsumoRequest): Promise<ConsumoResult> {
    const estrategia = request.estrategia || 'FEFO'; // Por defecto FEFO para caducidades

    // Obtener lotes disponibles ordenados por estrategia
    const lotesDisponibles = await lotesRepository.findDisponiblesForConsumo(
      request.materiaPrimaId,
      request.establecimientoId
    );

    if (lotesDisponibles.length === 0) {
      return {
        movimientos: [],
        lotesAfectados: [],
        cantidadConsumida: 0,
        cantidadFaltante: request.cantidad,
      };
    }

    let cantidadRestante = request.cantidad;
    const movimientos: Movimiento[] = [];
    const lotesAfectados: Lote[] = [];

    for (const lote of lotesDisponibles) {
      if (cantidadRestante <= 0) break;

      const disponibleEnLote = lote.cantidadActual;
      const aConsumir = Math.min(cantidadRestante, disponibleEnLote);

      // Crear movimiento de salida
      const movimiento: Movimiento = {
        id: generateId('mov', 'salida', lote.id, Date.now().toString(36)),
        empresaId: request.empresaId,
        establecimientoId: request.establecimientoId,
        loteId: lote.id,
        materiaPrimaId: request.materiaPrimaId,
        tipo: 'salida',
        cantidad: -aConsumir, // Negativo para salida
        cantidadAnterior: disponibleEnLote,
        cantidadPosterior: disponibleEnLote - aConsumir,
        unidad: request.unidad,
        motivo: request.motivo || 'Consumo',
        referencia: request.referencia,
        usuarioId: request.usuarioId,
        documentoId: request.documentoId,
        createdAt: nowISO(),
        updatedAt: nowISO(),
      };

      // Actualizar lote
      const loteActualizado: Lote = {
        ...lote,
        cantidadActual: disponibleEnLote - aConsumir,
        estado: disponibleEnLote - aConsumir === 0 ? 'consumido' : 'disponible',
        updatedAt: nowISO(),
      };

      // Persistir en transacción
      await this.persistConsumo(loteActualizado, movimiento);

      // Audit log
      await auditLogRepository.log({
        empresaId: request.empresaId,
        establecimientoId: request.establecimientoId,
        entidad: 'lote',
        entidadId: lote.id,
        accion: 'update',
        cambios: {
          cantidadActual: { anterior: disponibleEnLote, posterior: disponibleEnLote - aConsumir },
          estado: { anterior: lote.estado, posterior: loteActualizado.estado },
        },
        usuarioId: request.usuarioId,
      });

      movimientos.push(movimiento);
      lotesAfectados.push(loteActualizado);
      cantidadRestante -= aConsumir;
    }

    return {
      movimientos,
      lotesAfectados,
      cantidadConsumida: request.cantidad - cantidadRestante,
      cantidadFaltante: cantidadRestante,
    };
  }

  private async persistConsumo(lote: Lote, movimiento: Movimiento): Promise<void> {
    const { getDB } = await import('../db/connection');
    const db = await getDB();
    const tx = db.transaction(['lotes', 'movimientos'], 'readwrite');
    await tx.objectStore('lotes').put(lote);
    await tx.objectStore('movimientos').put(movimiento);
    await tx.done;
  }

  /**
   * Registra una merma (pérdida, rotura, etc.)
   */
  async registrarMerma(
    empresaId: string,
    establecimientoId: string,
    loteId: string,
    cantidad: number,
    motivo: string,
    usuarioId?: string
  ): Promise<{ lote: Lote; movimiento: Movimiento }> {
    const lote = await lotesRepository.findById(loteId);
    if (!lote) throw new Error('Lote no encontrado');
    if (lote.cantidadActual < cantidad) throw new Error('Stock insuficiente para merma');
    if (lote.estado !== 'disponible') throw new Error('Solo se pueden merma lotes disponibles');

    const movimiento: Movimiento = {
      id: generateId('mov', 'merma', loteId),
      empresaId,
      establecimientoId,
      loteId,
      materiaPrimaId: lote.materiaPrimaId,
      tipo: 'merma',
      cantidad: -cantidad,
      cantidadAnterior: lote.cantidadActual,
      cantidadPosterior: lote.cantidadActual - cantidad,
      unidad: lote.unidad,
      motivo,
      usuarioId,
      createdAt: nowISO(),
      updatedAt: nowISO(),
    };

    const loteActualizado: Lote = {
      ...lote,
      cantidadActual: lote.cantidadActual - cantidad,
      estado: lote.cantidadActual - cantidad === 0 ? 'merma' : 'disponible',
      updatedAt: nowISO(),
    };

    await this.persistConsumo(loteActualizado, movimiento);

    await auditLogRepository.log({
      empresaId,
      establecimientoId,
      entidad: 'lote',
      entidadId: loteId,
      accion: 'update',
      cambios: {
        cantidadActual: { anterior: lote.cantidadActual, posterior: loteActualizado.cantidadActual },
        estado: { anterior: lote.estado, posterior: loteActualizado.estado },
      },
      usuarioId,
    });

    return { lote: loteActualizado, movimiento };
  }

  /**
   * Registra un ajuste de inventario (inventario físico vs sistema)
   */
  async registrarAjuste(
    empresaId: string,
    establecimientoId: string,
    loteId: string,
    cantidadNueva: number,
    motivo: string,
    usuarioId?: string
  ): Promise<{ lote: Lote; movimiento: Movimiento }> {
    const lote = await lotesRepository.findById(loteId);
    if (!lote) throw new Error('Lote no encontrado');

    const diferencia = cantidadNueva - lote.cantidadActual;
    const tipo: TipoMovimiento = diferencia > 0 ? 'ajuste' : 'ajuste'; // Same type, quantity sign indicates direction

    const movimiento: Movimiento = {
      id: generateId('mov', 'ajuste', loteId),
      empresaId,
      establecimientoId,
      loteId,
      materiaPrimaId: lote.materiaPrimaId,
      tipo,
      cantidad: diferencia,
      cantidadAnterior: lote.cantidadActual,
      cantidadPosterior: cantidadNueva,
      unidad: lote.unidad,
      motivo,
      usuarioId,
      createdAt: nowISO(),
      updatedAt: nowISO(),
    };

    const loteActualizado: Lote = {
      ...lote,
      cantidadActual: cantidadNueva,
      estado: cantidadNueva === 0 ? 'consumido' : 'disponible',
      updatedAt: nowISO(),
    };

    await this.persistConsumo(loteActualizado, movimiento);

    await auditLogRepository.log({
      empresaId,
      establecimientoId,
      entidad: 'lote',
      entidadId: loteId,
      accion: 'update',
      cambios: {
        cantidadActual: { anterior: lote.cantidadActual, posterior: cantidadNueva },
      },
      usuarioId,
    });

    return { lote: loteActualizado, movimiento };
  }

  /**
   * Obtiene stock actual de una materia prima en un establecimiento
   */
  async getStockActual(materiaPrimaId: string, establecimientoId?: string): Promise<number> {
    return lotesRepository.getStockActual(materiaPrimaId, establecimientoId);
  }

  /**
   * Obtiene stock desglosado por lote
   */
  async getStockPorLote(materiaPrimaId: string, establecimientoId?: string): Promise<Lote[]> {
    return lotesRepository.findDisponiblesForConsumo(materiaPrimaId, establecimientoId);
  }

  /**
   * Verifica si hay stock suficiente para una cantidad
   */
  async hayStockSuficiente(materiaPrimaId: string, cantidad: number, establecimientoId?: string): Promise<boolean> {
    const stock = await this.getStockActual(materiaPrimaId, establecimientoId);
    return stock >= cantidad;
  }
}

export const stockService = new StockService();