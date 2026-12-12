import { getDB } from '@/db/connection';
import type { Lote, Movimiento, SubtipoMovimiento } from '@/db/schema';
import { stockService } from '@/services/stockService';
import type { BajaRequest, ConsumoRequest, TrasladoRequest } from '@/services/stockService';
import { ambitoInventario } from './empresaHelper';

export interface DefinicionMovimiento {
  subtipo: SubtipoMovimiento;
  etiqueta: string;
  descripcion: string;
  /** Se descuenta de un lote concreto (no admite FEFO/FIFO). */
  porLote: boolean;
  /** Cuenta como pérdida económica (caducidades, mermas, roturas, retiradas). */
  esPerdida: boolean;
  /** Destino habitual sugerido en el formulario. */
  destinoSugerido?: string;
}

export const DEFINICIONES_MOVIMIENTO: DefinicionMovimiento[] = [
  { subtipo: 'consumo', etiqueta: 'Consumo', descripcion: 'Uso interno del producto (elaboración, servicio…).', porLote: false, esPerdida: false },
  { subtipo: 'venta', etiqueta: 'Venta', descripcion: 'Salida por venta a un cliente.', porLote: false, esPerdida: false, destinoSugerido: 'Cliente' },
  { subtipo: 'traslado', etiqueta: 'Traslado', descripcion: 'Movimiento entre establecimientos de la empresa.', porLote: true, esPerdida: false },
  { subtipo: 'devolucion_proveedor', etiqueta: 'Devolución a proveedor', descripcion: 'Devolución de mercancía al proveedor.', porLote: true, esPerdida: false, destinoSugerido: 'Proveedor' },
  { subtipo: 'rotura', etiqueta: 'Rotura', descripcion: 'Pérdida por rotura o daño del envase/producto.', porLote: true, esPerdida: true, destinoSugerido: 'Gestor de residuos' },
  { subtipo: 'merma', etiqueta: 'Merma', descripcion: 'Pérdida o disminución natural de existencias.', porLote: true, esPerdida: true },
  { subtipo: 'retirada', etiqueta: 'Retirada', descripcion: 'Retirada del almacén por seguridad o calidad.', porLote: true, esPerdida: true },
  { subtipo: 'destruccion', etiqueta: 'Destrucción', descripcion: 'Destrucción controlada del producto.', porLote: true, esPerdida: false, destinoSugerido: 'Gestor de residuos' },
  { subtipo: 'caducado', etiqueta: 'Producto caducado', descripcion: 'Baja por caducidad o límite de utilización superado.', porLote: true, esPerdida: true, destinoSugerido: 'Gestor de residuos' },
  { subtipo: 'ajuste', etiqueta: 'Ajuste de inventario', descripcion: 'Corrección de existencias tras recuento.', porLote: true, esPerdida: false },
];

export const DEFINICION_POR_SUBTIPO: Record<SubtipoMovimiento, DefinicionMovimiento> =
  Object.fromEntries(DEFINICIONES_MOVIMIENTO.map(d => [d.subtipo, d])) as Record<SubtipoMovimiento, DefinicionMovimiento>;

/** Subtipos que generan pérdida económica según el módulo 9. */
export const SUBTIPOS_PERDIDA: SubtipoMovimiento[] = ['caducado', 'merma', 'rotura', 'retirada'];

/** Etiqueta legible de un movimiento, con compatibilidad para registros antiguos. */
export function etiquetaMovimiento(m: Movimiento): string {
  if (m.subtipo) return DEFINICION_POR_SUBTIPO[m.subtipo]?.etiqueta ?? m.subtipo;
  return { entrada: 'Entrada', salida: 'Consumo', merma: 'Retirada / merma', ajuste: 'Ajuste', transferencia: 'Traslado', devolucion: 'Devolución a proveedor' }[m.tipo];
}

/** Fecha/hora efectiva del movimiento (la registrada o la de creación). */
export function fechaMovimiento(m: Movimiento): string {
  return m.fecha ?? m.createdAt;
}

/** Coste unitario efectivo: el registrado en el movimiento o el actual del lote. */
export function costeUnitarioMovimiento(m: Movimiento, lote?: Lote): number | undefined {
  return m.costeUnitario ?? lote?.costeUnitario;
}

/** Valor económico de un movimiento a coste (absoluto). */
export function valorMovimiento(m: Movimiento, lote?: Lote): number | undefined {
  if (m.costeTotal !== undefined) return m.costeTotal;
  const cu = costeUnitarioMovimiento(m, lote);
  return cu === undefined ? undefined : Math.abs(m.cantidad) * cu;
}

/** ¿El movimiento cuenta como pérdida económica? */
export function esMovimientoPerdida(m: Movimiento): boolean {
  if (m.subtipo) return SUBTIPOS_PERDIDA.includes(m.subtipo);
  // Registros antiguos: las mermas/retiradas ya se registraban como tipo 'merma'.
  return m.tipo === 'merma';
}

export interface PerdidaPorCategoria {
  subtipo: SubtipoMovimiento;
  etiqueta: string;
  cantidad: number;
  valor: number;
  movimientos: number;
  sinCoste: number;
}

export interface ResumenPerdidas {
  total: number;
  porCategoria: PerdidaPorCategoria[];
  movimientosPerdida: number;
  sinCoste: number;
}

/** Calcula las pérdidas económicas por caducidades, mermas, roturas y retiradas. */
export function calcularPerdidas(movimientos: Movimiento[], lotesPorId: Map<string, Lote>): ResumenPerdidas {
  const porCategoria = new Map<SubtipoMovimiento, PerdidaPorCategoria>();
  let total = 0, movimientosPerdida = 0, sinCoste = 0;
  for (const m of movimientos) {
    if (m.deletedAt || !esMovimientoPerdida(m)) continue;
    const subtipo: SubtipoMovimiento = m.subtipo ?? 'merma';
    const valor = valorMovimiento(m, lotesPorId.get(m.loteId));
    const acc = porCategoria.get(subtipo) ?? { subtipo, etiqueta: DEFINICION_POR_SUBTIPO[subtipo]?.etiqueta ?? subtipo, cantidad: 0, valor: 0, movimientos: 0, sinCoste: 0 };
    acc.cantidad += Math.abs(m.cantidad);
    acc.movimientos += 1;
    movimientosPerdida += 1;
    if (valor === undefined) { acc.sinCoste += 1; sinCoste += 1; }
    else { acc.valor += valor; total += valor; }
    porCategoria.set(subtipo, acc);
  }
  return { total, porCategoria: [...porCategoria.values()].sort((a, b) => b.valor - a.valor), movimientosPerdida, sinCoste };
}

export interface MovimientoEnriquecido extends Movimiento {
  producto: string;
  numeroLote: string;
  establecimiento: string;
  destinoTexto: string;
  responsableTexto: string;
  valor: number | undefined;
  esPerdida: boolean;
}

export interface CatalogoMovimientos {
  movimientos: MovimientoEnriquecido[];
  lotes: Lote[];
  materias: { id: string; nombre: string; unidad: string }[];
  establecimientos: { id: string; nombre: string }[];
  proveedores: { id: string; nombre: string }[];
  perdidas: ResumenPerdidas;
}

export class MovimientoService {
  private async ambito() {
    const ambito = await ambitoInventario();
    if (!ambito.empresa) throw new Error('Crea o selecciona una empresa en Empresas y establecimientos.');
    return { ...ambito, empresaId: ambito.empresa.id };
  }

  /** Listado de movimientos del ámbito actual, enriquecido con producto, lote y pérdidas. */
  async catalogo(): Promise<CatalogoMovimientos> {
    const { empresaId, establecimientos, incluye } = await this.ambito();
    const db = await getDB();
    const [movimientos, lotes, materias, proveedores] = await Promise.all([
      db.getAllFromIndex('movimientos', 'by-empresa', empresaId),
      db.getAllFromIndex('lotes', 'by-empresa', empresaId),
      db.getAllFromIndex('materiasPrimas', 'by-empresa', empresaId),
      db.getAllFromIndex('proveedores', 'by-empresa', empresaId),
    ]);
    const productoPorId = new Map(materias.map(m => [m.id, m.nombre]));
    const lotePorId = new Map(lotes.map(l => [l.id, l]));
    const sedePorId = new Map(establecimientos.map(e => [e.id, e.nombre]));
    const visibles = movimientos
      .filter(m => !m.deletedAt && incluye(m))
      .sort((a, b) => fechaMovimiento(b).localeCompare(fechaMovimiento(a)));
    const enriquecidos: MovimientoEnriquecido[] = visibles.map(m => {
      const lote = lotePorId.get(m.loteId);
      return {
        ...m,
        producto: productoPorId.get(m.materiaPrimaId) ?? 'Producto no disponible',
        numeroLote: lote?.numeroLote ?? 'Lote no disponible',
        establecimiento: sedePorId.get(m.establecimientoId) ?? 'Sin establecimiento',
        destinoTexto: m.destino ?? (m.establecimientoDestinoId ? sedePorId.get(m.establecimientoDestinoId) ?? '' : ''),
        responsableTexto: m.responsable ?? m.usuarioId ?? '',
        valor: valorMovimiento(m, lote),
        esPerdida: esMovimientoPerdida(m),
      };
    });
    return {
      movimientos: enriquecidos,
      lotes: lotes.filter(l => !l.deletedAt && incluye(l)),
      materias: materias.filter(m => !m.deletedAt && m.activa).map(m => ({ id: m.id, nombre: m.nombre, unidad: m.unidad })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
      establecimientos,
      proveedores: proveedores.filter(p => !p.deletedAt && p.activo).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
      perdidas: calcularPerdidas(visibles, lotePorId),
    };
  }

  /** Registra un consumo o una venta (admite FEFO/FIFO o lote concreto). */
  async registrarSalida(r: Omit<ConsumoRequest, 'empresaId'>) {
    const { empresaId } = await this.ambito();
    return stockService.registrarConsumo({ ...r, empresaId });
  }

  /** Registra una baja: rotura, merma, retirada, destrucción, caducado o devolución. */
  async registrarBaja(r: Omit<BajaRequest, 'empresaId'>) {
    const { empresaId } = await this.ambito();
    return stockService.registrarBaja({ ...r, empresaId });
  }

  /** Registra un traslado entre establecimientos. */
  async registrarTraslado(r: Omit<TrasladoRequest, 'empresaId'>) {
    const { empresaId } = await this.ambito();
    return stockService.registrarTraslado({ ...r, empresaId });
  }

  /** Registra un ajuste de inventario sobre un lote. */
  async registrarAjuste(loteId: string, establecimientoId: string, nuevaExistencia: number, motivo: string, responsable: string, fecha?: string) {
    const { empresaId } = await this.ambito();
    return stockService.registrarAjuste(empresaId, establecimientoId, loteId, nuevaExistencia, motivo, responsable, { responsable, fecha });
  }
}

export const movimientoService = new MovimientoService();
