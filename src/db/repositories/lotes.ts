import { EmpresaScopedRepository } from './base';
import { Lote, SaregaDBSchema } from '../db/schema';

export type LoteEstado = Lote['estado'];

export class LotesRepository extends EmpresaScopedRepository<'lotes'> {
  constructor() {
    super('lotes');
  }

  /** Busca lotes de una empresa */
  async findByEmpresa(empresaId: string): Promise<Lote[]> {
    return this.findByIndex('by-empresa', empresaId);
  }

  /** Busca lotes de un establecimiento */
  async findByEstablecimiento(establecimientoId: string): Promise<Lote[]> {
    return this.findByIndex('by-establecimiento', establecimientoId);
  }

  /** Busca lotes de una materia prima */
  async findByMateriaPrima(materiaPrimaId: string): Promise<Lote[]> {
    return this.findByIndex('by-materiaPrima', materiaPrimaId);
  }

  /** Busca lotes por estado */
  async findByEstado(estado: LoteEstado): Promise<Lote[]> {
    return this.findByIndex('by-estado', estado);
  }

  /** Busca lotes por estado en una empresa */
  async findByEstadoInEmpresa(empresaId: string, estado: LoteEstado): Promise<Lote[]> {
    const all = await this.findByEmpresa(empresaId);
    return all.filter(l => l.estado === estado && !l.deletedAt);
  }

  /** Busca lotes disponibles (para consumo FIFO/FEFO) */
  async findDisponiblesForConsumo(materiaPrimaId: string, establecimientoId?: string): Promise<Lote[]> {
    let lotes: Lote[];
    if (establecimientoId) {
      const byEst = await this.findByEstablecimiento(establecimientoId);
      lotes = byEst.filter(l => l.materiaPrimaId === materiaPrimaId);
    } else {
      lotes = await this.findByMateriaPrima(materiaPrimaId);
    }
    return lotes
      .filter(l => l.estado === 'disponible' && l.cantidadActual > 0 && !l.deletedAt)
      .sort((a, b) => new Date(a.fechaCaducidad).getTime() - new Date(b.fechaCaducidad).getTime()); // FEFO
  }

  /** Busca lotes próximos a caducar (días) */
  async findProximosACaducar(empresaId: string, dias: number): Promise<Lote[]> {
    const ahora = new Date();
    const limite = new Date(ahora.getTime() + dias * 24 * 60 * 60 * 1000);
    const all = await this.findByEmpresa(empresaId);
    return all.filter(l =>
      l.estado === 'disponible' &&
      l.cantidadActual > 0 &&
      new Date(l.fechaCaducidad) <= limite &&
      !l.deletedAt
    );
  }

  /** Busca lotes caducados */
  async findCaducados(empresaId: string): Promise<Lote[]> {
    const ahora = new Date();
    const all = await this.findByEmpresa(empresaId);
    return all.filter(l =>
      l.estado !== 'consumido' &&
      new Date(l.fechaCaducidad) < ahora &&
      !l.deletedAt
    );
  }

  /** Busca lotes por rango de fecha de caducidad */
  async findByCaducidadRange(empresaId: string, desde: Date, hasta: Date): Promise<Lote[]> {
    const all = await this.findByEmpresa(empresaId);
    return all.filter(l =>
      new Date(l.fechaCaducidad) >= desde &&
      new Date(l.fechaCaducidad) <= hasta &&
      !l.deletedAt
    );
  }

  /** Obtiene stock total actual de una materia prima en un establecimiento */
  async getStockActual(materiaPrimaId: string, establecimientoId?: string): Promise<number> {
    let lotes: Lote[];
    if (establecimientoId) {
      const byEst = await this.findByEstablecimiento(establecimientoId);
      lotes = byEst.filter(l => l.materiaPrimaId === materiaPrimaId);
    } else {
      lotes = await this.findByMateriaPrima(materiaPrimaId);
    }
    return lotes
      .filter(l => l.estado === 'disponible' && !l.deletedAt)
      .reduce((sum, l) => sum + l.cantidadActual, 0);
  }

  /** Actualiza cantidad actual de un lote (para movimientos) */
  async actualizarCantidad(id: string, nuevaCantidad: number): Promise<Lote | undefined> {
    return this.update(id, { cantidadActual: nuevaCantidad, updatedAt: new Date().toISOString() });
  }

  /** Cambia estado de un lote */
  async cambiarEstado(id: string, estado: LoteEstado): Promise<Lote | undefined> {
    return this.update(id, { estado, updatedAt: new Date().toISOString() });
  }
}

export const lotesRepository = new LotesRepository();