import { EmpresaScopedRepository } from './base';
import { Movimiento, TipoMovimiento, SaregaDBSchema } from '../db/schema';

export class MovimientosRepository extends EmpresaScopedRepository<'movimientos'> {
  constructor() {
    super('movimientos');
  }

  /** Busca movimientos de una empresa */
  async findByEmpresa(empresaId: string, limit?: number): Promise<Movimiento[]> {
    const all = await this.findByIndex('by-empresa', empresaId);
    // Ordenar por fecha descendente
    all.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return limit ? all.slice(0, limit) : all;
  }

  /** Busca movimientos de un establecimiento */
  async findByEstablecimiento(establecimientoId: string, limit?: number): Promise<Movimiento[]> {
    const all = await this.findByIndex('by-establecimiento', establecimientoId);
    all.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return limit ? all.slice(0, limit) : all;
  }

  /** Busca movimientos de un lote */
  async findByLote(loteId: string): Promise<Movimiento[]> {
    const all = await this.findByIndex('by-lote', loteId);
    all.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()); // Ascendente para historial
    return all;
  }

  /** Busca movimientos de una materia prima */
  async findByMateriaPrima(materiaPrimaId: string, limit?: number): Promise<Movimiento[]> {
    const all = await this.findByIndex('by-materiaPrima', materiaPrimaId);
    all.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return limit ? all.slice(0, limit) : all;
  }

  /** Busca movimientos por tipo */
  async findByTipo(tipo: TipoMovimiento): Promise<Movimiento[]> {
    return this.findByIndex('by-tipo', tipo);
  }

  /** Busca movimientos por tipo en empresa */
  async findByTipoInEmpresa(empresaId: string, tipo: TipoMovimiento): Promise<Movimiento[]> {
    const all = await this.findByEmpresa(empresaId);
    return all.filter(m => m.tipo === tipo);
  }

  /** Busca movimientos por rango de fechas */
  async findByFechaRange(empresaId: string, desde: Date, hasta: Date): Promise<Movimiento[]> {
    const all = await this.findByEmpresa(empresaId);
    return all.filter(m =>
      new Date(m.createdAt) >= desde &&
      new Date(m.createdAt) <= hasta
    );
  }

  /** Busca movimientos de un usuario */
  async findByUsuario(usuarioId: string): Promise<Movimiento[]> {
    return this.findByIndex('by-usuario', usuarioId);
  }

  /** Obtiene el último movimiento de un lote (para cantidadAnterior) */
  async getUltimoMovimientoLote(loteId: string): Promise<Movimiento | undefined> {
    const movimientos = await this.findByLote(loteId);
    return movimientos[movimientos.length - 1]; // El más reciente (último en orden ascendente)
  }

  /** Calcula totales por tipo en un rango */
  async getTotalesPorTipo(empresaId: string, desde: Date, hasta: Date): Promise<Record<TipoMovimiento, number>> {
    const movimientos = await this.findByFechaRange(empresaId, desde, hasta);
    const totales: Record<TipoMovimiento, number> = {
      entrada: 0,
      salida: 0,
      merma: 0,
      ajuste: 0,
      transferencia: 0,
      devolucion: 0,
    };
    for (const m of movimientos) {
      if (m.cantidad > 0) {
        totales[m.tipo] += m.cantidad;
      } else {
        // Para salidas/mermas, cantidad es negativa
        totales[m.tipo] += Math.abs(m.cantidad);
      }
    }
    return totales;
  }
}

export const movimientosRepository = new MovimientosRepository();