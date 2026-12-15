import { getDB } from '@/db/connection';
import type { Elaboracion, MateriaPrima } from '@/db/schema';
import { ambitoInventario, getCurrentEmpresaId } from './empresaHelper';
import { registrarAccion } from './auditoriaService';
import { recetaService, calcularRecetaMaestra, escalarReceta } from './recetaService';
import type { Receta } from './recetaService';
import { escandalloService } from './escandalloService';
import { calcularEscandallo } from '@/lib/escandallo';
import type { Escandallo } from '@/lib/escandallo';
import { calcularNutricionReceta } from './nutricionService';
import type { ResultadoNutricional } from './nutricionService';
import { stockService, loteUtilizable, motivoNoUtilizable } from '@/services/stockService';
import { loteDesdeFecha } from '@/lib/fechasLote';
import type { Lote } from '@/db/schema';

/**
 * Órdenes de elaboración (módulo 25).
 *
 * Una orden de elaboración es el documento de trabajo que vincula una
 * receta maestra (con su versión exacta) con una elaboración concreta:
 * fecha y hora, responsable, cantidad prevista y cantidad realmente
 * elaborada, ingredientes previstos y realmente utilizados, lotes reales
 * consumidos con sus cantidades reales, mermas, incidencias, controles de
 * elaboración, lote del producto terminado, fecha de elaboración, fecha de
 * caducidad o consumo preferente (solo con justificación documentada),
 * condiciones de conservación y estrategia de consumo (FEFO/FIFO).
 *
 * Al ejecutar la orden se descuentan automáticamente las cantidades reales
 * de los lotes correspondientes (FEFO/FIFO o lote concreto), se bloquea el
 * uso de lotes caducados, rechazados o bloqueados (lo garantiza
 * `stockService.loteUtilizable`) y el producto terminado se incorpora al
 * inventario. Se guarda la composición nutricional, el coste y los
 * alérgenos de ESA elaboración concreta como copias inmutables.
 *
 * Nunca se asigna automáticamente una vida útil sin criterios o
 * documentación que la justifiquen: la fecha del producto terminado solo
 * se fija si el responsable aporta la justificación y la fuente.
 *
 * Persistencia: mismo almacén `configuracion` (clave
 * `ordenes_elaboracion`), por empresa, igual que las recetas maestras.
 */

export type EstadoOrden = 'planificada' | 'en_curso' | 'completada' | 'cancelada';

export const ESTADOS_ORDEN: { id: EstadoOrden; etiqueta: string }[] = [
  { id: 'planificada', etiqueta: 'Planificada' },
  { id: 'en_curso', etiqueta: 'En curso' },
  { id: 'completada', etiqueta: 'Completada' },
  { id: 'cancelada', etiqueta: 'Cancelada' },
];

export const etiquetaEstadoOrden = (e: EstadoOrden): string =>
  ESTADOS_ORDEN.find(x => x.id === e)?.etiqueta ?? e;

/** Cantidad prevista o real de un ingrediente final de la orden. */
export interface CantidadIngredienteOrden {
  materiaPrimaId: string;
  nombre: string;
  cantidad: number;
  unidad: string;
}

/** Consumo real de un lote concreto dentro de la orden. */
export interface ConsumoRealOrden {
  loteId: string;
  numeroLote: string;
  materiaPrimaId: string;
  nombre: string;
  cantidad: number;
  unidad: string;
}

/** Control de elaboración registrado en la orden (temperatura, tiempo, pH…). */
export interface ControlElaboracion {
  nombre: string;
  valor: string;
  unidad?: string;
  conforme?: boolean;
  observaciones?: string;
  responsable?: string;
  fecha?: string;
}

export interface OrdenElaboracion {
  id: string;
  empresaId: string;
  establecimientoId: string;
  /** Código automático único por empresa (ORD-0001…). */
  codigo: string;
  estado: EstadoOrden;
  /** Receta maestra y versión utilizada (copia inmutable al crear la orden). */
  recetaId: string;
  recetaCodigo: string;
  recetaVersion: number;
  recetaFechaRevision: string;
  recetaNombre: string;
  recetaSnapshot: unknown;
  /** Fecha y hora previstas de elaboración (ISO). */
  fechaPrevista: string;
  /** Fecha y hora reales de elaboración (ISO), al ejecutar. */
  fechaReal?: string;
  responsable: string;
  /** Cantidad prevista (peso final objetivo) y su unidad. */
  cantidadPrevista: number;
  unidadPrevista: string;
  /** Cantidad realmente elaborada y su unidad, al ejecutar. */
  cantidadReal?: number;
  unidadReal?: string;
  /** Ingredientes finales previstos (materias primas, ya resueltas). */
  ingredientesPrevistos: CantidadIngredienteOrden[];
  /** Ingredientes realmente utilizados (agregados por materia prima). */
  ingredientesReales?: CantidadIngredienteOrden[];
  /** Lotes reales consumidos con sus cantidades reales. */
  consumosReales?: ConsumoRealOrden[];
  /** Estrategia de consumo aplicada (FEFO/FIFO). */
  estrategia: 'FEFO' | 'FIFO';
  /** Mermas reales registradas (cantidad y unidad del producto). */
  mermasReales?: { cantidad: number; unidad: string; descripcion?: string };
  /** Incidencias registradas durante la elaboración. */
  incidencias?: string;
  /** Controles de elaboración (temperatura, tiempo, pH, aspecto…). */
  controles?: ControlElaboracion[];
  /** Lote del producto terminado generado. */
  loteProductoTerminado?: string;
  productoTerminadoId?: string;
  elaboracionId?: string;
  /** Fecha de elaboración del producto terminado (ISO date). */
  fechaElaboracionProducto?: string;
  /** Fecha de caducidad o consumo preferente (solo con justificación). */
  fechaCaducidadProducto?: string;
  tipoFechaProducto?: 'caducidad' | 'consumo_preferente';
  justificacionVidaUtil?: string;
  fuenteVidaUtil?: string;
  /** Condiciones de conservación aplicadas. */
  condicionesConservacion?: string;
  /** Copias inmutables de la elaboración concreta (módulo 25). */
  nutricionSnapshot?: unknown;
  escandalloSnapshot?: unknown;
  alergenosSnapshot?: unknown;
  observaciones?: string;
  motivoCancelacion?: string;
  /** Origen en un menú de colectividades (módulo 28), si la orden se generó desde un menú. */
  origenMenuId?: string;
  origenMenuNombre?: string;
  origenMenuFecha?: string;
  origenMenuComida?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

export interface DatosOrdenElaboracion {
  establecimientoId: string;
  recetaId: string;
  fechaPrevista: string;
  responsable: string;
  cantidadPrevista: number;
  unidadPrevista?: string;
  estrategia?: 'FEFO' | 'FIFO';
  condicionesConservacion?: string;
  observaciones?: string;
  /** Origen de la orden (p. ej. un menú de colectividades, módulo 28). */
  origenMenuId?: string;
  origenMenuNombre?: string;
  origenMenuFecha?: string;
  origenMenuComida?: string;
}

/** Disponibilidad de stock apto para una orden (aviso en planificación). */
export interface DisponibilidadOrden {
  materiaPrimaId: string;
  nombre: string;
  cantidadNecesaria: number;
  unidad: string;
  cantidadApta: number;
  cantidadReservadaOtrasOrdenes: number;
  cantidadLibre: number;
  suficiente: boolean;
  faltante: number;
}

export interface EjecucionOrden {
  cantidadReal: number;
  unidadReal?: string;
  /** Consumos reales por lote; si se omiten, se usan los previstos con la estrategia. */
  consumos?: { loteId: string; cantidad: number }[];
  mermasReales?: { cantidad: number; unidad: string; descripcion?: string };
  incidencias?: string;
  controles?: ControlElaboracion[];
  /**
   * Lote del producto terminado. Si se omite, se genera automáticamente con
   * la fecha real de elaboración en formato DDMMAA (15/12/2026 → «151226»).
   */
  loteProductoTerminado?: string;
  fechaCaducidadProducto?: string;
  tipoFechaProducto?: 'caducidad' | 'consumo_preferente';
  justificacionVidaUtil?: string;
  fuenteVidaUtil?: string;
  condicionesConservacion?: string;
  fechaReal?: string;
}

const CLAVE_ORDENES = 'ordenes_elaboracion';
const redondear = (n: number) => Number(n.toFixed(9));

async function leerOrdenes(empresaId: string): Promise<OrdenElaboracion[]> {
  const db = await getDB();
  const todas = await db.getAllFromIndex('configuracion', 'by-empresa-clave', [empresaId, CLAVE_ORDENES]);
  const registro = todas.find(r => !r.deletedAt);
  if (!registro) return [];
  try {
    const parsed = JSON.parse(registro.valor) as OrdenElaboracion[];
    return Array.isArray(parsed) ? parsed.filter(o => !o.deletedAt) : [];
  } catch { return []; }
}

async function guardarOrdenes(empresaId: string, ordenes: OrdenElaboracion[]): Promise<void> {
  const db = await getDB();
  const existentes = await db.getAllFromIndex('configuracion', 'by-empresa-clave', [empresaId, CLAVE_ORDENES]);
  const ahora = new Date().toISOString();
  const previo = existentes.find(r => !r.deletedAt);
  const registro = {
    id: previo?.id ?? crypto.randomUUID(),
    empresaId, clave: CLAVE_ORDENES,
    valor: JSON.stringify(ordenes),
    descripcion: 'Órdenes de elaboración (módulo 25)',
    createdAt: previo?.createdAt ?? ahora, updatedAt: ahora,
  };
  await db.put('configuracion', registro);
}

function siguienteCodigo(ordenes: OrdenElaboracion[]): string {
  const usados = new Set(ordenes.map(o => o.codigo).filter(Boolean));
  let n = ordenes.length + 1;
  let codigo = `ORD-${String(n).padStart(4, '0')}`;
  while (usados.has(codigo)) { n += 1; codigo = `ORD-${String(n).padStart(4, '0')}`; }
  return codigo;
}

async function empresaIdActual(): Promise<string> {
  const id = await getCurrentEmpresaId();
  if (!id) throw new Error('Crea o selecciona una empresa en Empresas y establecimientos.');
  return id;
}

/** Lotes aptos de una materia prima en un establecimiento, ordenados FEFO/FIFO. */
export function ordenarLotes(lotes: Lote[], estrategia: 'FEFO' | 'FIFO'): Lote[] {
  return [...lotes].sort((a, b) => {
    const primario = estrategia === 'FIFO'
      ? a.fechaEntrada.localeCompare(b.fechaEntrada)
      : a.fechaCaducidad.localeCompare(b.fechaCaducidad);
    return primario || a.fechaEntrada.localeCompare(b.fechaEntrada) || a.createdAt.localeCompare(b.createdAt);
  });
}

export class OrdenElaboracionService {
  /** Lista las órdenes de la empresa actual (filtradas por el ámbito si hay establecimiento). */
  async listarOrdenes(): Promise<OrdenElaboracion[]> {
    const empresaId = await empresaIdActual();
    const { incluye } = await ambitoInventario();
    const ordenes = await leerOrdenes(empresaId);
    return ordenes
      .filter(o => incluye({ empresaId: o.empresaId, establecimientoId: o.establecimientoId }))
      .sort((a, b) => b.fechaPrevista.localeCompare(a.fechaPrevista));
  }

  async obtenerOrden(id: string): Promise<OrdenElaboracion | undefined> {
    const empresaId = await empresaIdActual();
    const ordenes = await leerOrdenes(empresaId);
    return ordenes.find(o => o.id === id);
  }

  /**
   * Crea una orden de elaboración planificada desde una receta maestra:
   * escala la receta a la cantidad prevista, resuelve las materias primas
   * finales y guarda la copia inmutable de la receta y su versión.
   */
  async crearOrden(datos: DatosOrdenElaboracion): Promise<OrdenElaboracion> {
    if (!datos.establecimientoId) throw new Error('Selecciona el establecimiento de la orden.');
    if (!datos.responsable?.trim()) throw new Error('Indica el responsable de la elaboración.');
    if (!Number.isFinite(datos.cantidadPrevista) || datos.cantidadPrevista <= 0) throw new Error('Indica una cantidad prevista mayor que cero.');
    if (!datos.fechaPrevista) throw new Error('Indica la fecha y hora previstas de elaboración.');

    const empresaId = await empresaIdActual();
    const [recetas, materias] = await Promise.all([recetaService.listarRecetas(), recetaService.materias()]);
    const receta = recetas.find(r => r.id === datos.recetaId);
    if (!receta) throw new Error('No se encontró la receta maestra indicada.');
    const recetasPorId = new Map(recetas.map(r => [r.id, r]));
    const materiasPorId = new Map(materias.map(m => [m.id, m]));
    const unidadPrevista = datos.unidadPrevista ?? receta.unidadFinal ?? 'g';

    const escalada = escalarReceta(receta, recetasPorId, materiasPorId, {
      pesoFinal: datos.cantidadPrevista, unidadFinal: unidadPrevista as 'g' | 'ml',
    });
    const ingredientesPrevistos: CantidadIngredienteOrden[] = escalada.resolucion.detalle.map(d => ({
      materiaPrimaId: d.materiaPrimaId,
      nombre: d.nombre,
      cantidad: redondear(d.cantidad),
      unidad: d.unidad,
    }));

    const ordenes = await leerOrdenes(empresaId);
    const ahora = new Date().toISOString();
    const orden: OrdenElaboracion = {
      id: crypto.randomUUID(),
      empresaId,
      establecimientoId: datos.establecimientoId,
      codigo: siguienteCodigo(ordenes),
      estado: 'planificada',
      recetaId: receta.id,
      recetaCodigo: receta.codigo,
      recetaVersion: receta.version,
      recetaFechaRevision: receta.fechaRevision,
      recetaNombre: receta.nombre,
      recetaSnapshot: JSON.parse(JSON.stringify(receta)) as unknown,
      fechaPrevista: datos.fechaPrevista,
      responsable: datos.responsable.trim(),
      cantidadPrevista: datos.cantidadPrevista,
      unidadPrevista,
      ingredientesPrevistos,
      estrategia: datos.estrategia ?? 'FEFO',
      condicionesConservacion: datos.condicionesConservacion?.trim() || receta.condicionesConservacion || undefined,
      observaciones: datos.observaciones?.trim() || undefined,
      origenMenuId: datos.origenMenuId || undefined,
      origenMenuNombre: datos.origenMenuNombre?.trim() || undefined,
      origenMenuFecha: datos.origenMenuFecha || undefined,
      origenMenuComida: datos.origenMenuComida?.trim() || undefined,
      createdAt: ahora, updatedAt: ahora,
    };
    await guardarOrdenes(empresaId, [...ordenes, orden]);
    await registrarAccion({
      empresaId, establecimientoId: orden.establecimientoId, entidad: 'ordenElaboracion', entidadId: orden.id,
      accion: 'create', motivo: `Orden ${orden.codigo} planificada desde ${receta.codigo} v${receta.version}`,
      responsable: orden.responsable,
      cambios: {
        codigo: { anterior: null, posterior: orden.codigo },
        receta: { anterior: null, posterior: `${receta.codigo} v${receta.version}` },
        cantidadPrevista: { anterior: null, posterior: `${orden.cantidadPrevista} ${orden.unidadPrevista}` },
      },
    });
    return orden;
  }

  /** Marca la orden como en curso (inicio de la elaboración). */
  async iniciarOrden(id: string, responsable: string): Promise<OrdenElaboracion> {
    const empresaId = await empresaIdActual();
    const ordenes = await leerOrdenes(empresaId);
    const orden = ordenes.find(o => o.id === id);
    if (!orden) throw new Error('No se encontró la orden de elaboración.');
    if (orden.estado !== 'planificada') throw new Error(`La orden ${orden.codigo} no está planificada (estado actual: ${etiquetaEstadoOrden(orden.estado)}).`);
    const actualizada: OrdenElaboracion = { ...orden, estado: 'en_curso', updatedAt: new Date().toISOString() };
    await guardarOrdenes(empresaId, ordenes.map(o => o.id === id ? actualizada : o));
    await registrarAccion({
      empresaId, establecimientoId: orden.establecimientoId, entidad: 'ordenElaboracion', entidadId: id,
      accion: 'update', motivo: `Inicio de la orden ${orden.codigo}`, responsable: responsable.trim() || undefined,
      cambios: { estado: { anterior: orden.estado, posterior: 'en_curso' } },
    });
    return actualizada;
  }

  /** Cancela una orden planificada o en curso, con motivo obligatorio. */
  async cancelarOrden(id: string, motivo: string, responsable: string): Promise<OrdenElaboracion> {
    if (!motivo.trim()) throw new Error('Indica el motivo de la cancelación.');
    const empresaId = await empresaIdActual();
    const ordenes = await leerOrdenes(empresaId);
    const orden = ordenes.find(o => o.id === id);
    if (!orden) throw new Error('No se encontró la orden de elaboración.');
    if (orden.estado === 'completada') throw new Error('Una orden completada no puede cancelarse: la elaboración ya se ha registrado.');
    if (orden.estado === 'cancelada') throw new Error('La orden ya está cancelada.');
    const actualizada: OrdenElaboracion = {
      ...orden, estado: 'cancelada', motivoCancelacion: motivo.trim(), updatedAt: new Date().toISOString(),
    };
    await guardarOrdenes(empresaId, ordenes.map(o => o.id === id ? actualizada : o));
    await registrarAccion({
      empresaId, establecimientoId: orden.establecimientoId, entidad: 'ordenElaboracion', entidadId: id,
      accion: 'delete', motivo: `Cancelación de la orden ${orden.codigo}: ${motivo.trim()}`,
      responsable: responsable.trim() || undefined,
      cambios: { estado: { anterior: orden.estado, posterior: 'cancelada' } },
    });
    return actualizada;
  }

  /**
   * Ejecuta la orden: descuenta las cantidades reales de los lotes aptos
   * (FEFO/FIFO o lotes concretos indicados), crea el producto terminado en
   * inventario y guarda las copias inmutables de nutrición, coste y
   * alérgenos de esta elaboración concreta.
   *
   * La fecha de caducidad/consumo preferente solo se fija si se aporta
   * justificación y fuente documentadas; en caso contrario el producto
   * queda sin fecha asignada (nunca se inventa una vida útil).
   */
  async ejecutarOrden(id: string, ejecucion: EjecucionOrden): Promise<{ orden: OrdenElaboracion; elaboracion: Elaboracion }> {
    if (!Number.isFinite(ejecucion.cantidadReal) || ejecucion.cantidadReal <= 0) throw new Error('Indica la cantidad realmente elaborada (mayor que cero).');
    // Lote del producto terminado: el indicado o, por defecto, la fecha real
    // de elaboración en formato DDMMAA (15/12/2026 → «151226»).
    const loteProductoTerminado = ejecucion.loteProductoTerminado?.trim() || loteDesdeFecha(ejecucion.fechaReal);
    if (ejecucion.fechaCaducidadProducto && (!ejecucion.justificacionVidaUtil?.trim() || !ejecucion.fuenteVidaUtil?.trim())) {
      throw new Error('No se asigna una fecha de caducidad o consumo preferente sin justificación y fuente documentadas. Deja la fecha en blanco o aporta ambos datos.');
    }
    if (ejecucion.mermasReales && (!Number.isFinite(ejecucion.mermasReales.cantidad) || ejecucion.mermasReales.cantidad < 0)) {
      throw new Error('La merma real no puede ser negativa.');
    }

    const empresaId = await empresaIdActual();
    const ordenes = await leerOrdenes(empresaId);
    const orden = ordenes.find(o => o.id === id);
    if (!orden) throw new Error('No se encontró la orden de elaboración.');
    if (orden.estado === 'completada') throw new Error(`La orden ${orden.codigo} ya está completada.`);
    if (orden.estado === 'cancelada') throw new Error(`La orden ${orden.codigo} está cancelada y no puede ejecutarse.`);

    const [recetas, materias] = await Promise.all([recetaService.listarRecetas(), recetaService.materias()]);
    const receta = recetas.find(r => r.id === orden.recetaId);
    if (!receta) throw new Error('La receta maestra de la orden ya no existe.');
    const recetasPorId = new Map(recetas.map(r => [r.id, r]));
    const materiasPorId = new Map(materias.map(m => [m.id, m]));
    const db = await getDB();
    const lotes = (await db.getAllFromIndex('lotes', 'by-empresa', empresaId)).filter(l => !l.deletedAt);

    // Resuelve los consumos reales: lotes concretos indicados o reparto
    // FEFO/FIFO de las cantidades previstas sobre los lotes aptos.
    const consumosPorLote = new Map<string, { lote: Lote; cantidad: number }>();
    const consumoDe = (loteId: string, cantidad: number) => {
      const lote = lotes.find(l => l.id === loteId);
      if (!lote) throw new Error('Uno de los lotes indicados ya no existe.');
      const previo = consumosPorLote.get(loteId);
      consumosPorLote.set(loteId, { lote, cantidad: redondear((previo?.cantidad ?? 0) + cantidad) });
    };

    if (ejecucion.consumos?.length) {
      for (const c of ejecucion.consumos) {
        if (!Number.isFinite(c.cantidad) || c.cantidad <= 0) throw new Error('Revisa los consumos reales: cada cantidad debe ser positiva.');
        consumoDe(c.loteId, c.cantidad);
      }
      // Los lotes elegidos manualmente deben cubrir la cantidad prevista de
      // cada ingrediente de la orden; si falta alguno, se completa con el
      // reparto automático (FEFO/FIFO) solo para la parte que falta.
      for (const ing of orden.ingredientesPrevistos) {
        const yaElegido = [...consumosPorLote.values()]
          .filter(v => v.lote.materiaPrimaId === ing.materiaPrimaId)
          .reduce((s, v) => s + v.cantidad, 0);
        let restante = redondear(ing.cantidad - yaElegido);
        if (restante <= 0) continue;
        const aptos = ordenarLotes(
          lotes.filter(l => l.materiaPrimaId === ing.materiaPrimaId && l.establecimientoId === orden.establecimientoId && loteUtilizable(l)),
          orden.estrategia,
        );
        for (const lote of aptos) {
          if (restante <= 0) break;
          const yaReservado = consumosPorLote.get(lote.id)?.cantidad ?? 0;
          const disponible = redondear(lote.cantidadActual - yaReservado);
          if (disponible <= 0) continue;
          const cantidad = Math.min(restante, disponible);
          consumoDe(lote.id, cantidad);
          restante = redondear(restante - cantidad);
        }
        if (restante > 0) {
          const materia = materiasPorId.get(ing.materiaPrimaId);
          throw new Error(`Stock apto insuficiente de ${materia?.nombre ?? ing.nombre} para ejecutar la orden ${orden.codigo}: faltan ${restante} ${ing.unidad}. No se ha registrado la elaboración.`);
        }
      }
    } else {
      for (const ing of orden.ingredientesPrevistos) {
        const aptos = ordenarLotes(
          lotes.filter(l => l.materiaPrimaId === ing.materiaPrimaId && l.establecimientoId === orden.establecimientoId && loteUtilizable(l)),
          orden.estrategia,
        );
        let restante = ing.cantidad;
        for (const lote of aptos) {
          if (restante <= 0) break;
          const yaReservado = consumosPorLote.get(lote.id)?.cantidad ?? 0;
          const disponible = redondear(lote.cantidadActual - yaReservado);
          if (disponible <= 0) continue;
          const cantidad = Math.min(restante, disponible);
          consumoDe(lote.id, cantidad);
          restante = redondear(restante - cantidad);
        }
        if (restante > 0) {
          const materia = materiasPorId.get(ing.materiaPrimaId);
          throw new Error(`Stock apto insuficiente de ${materia?.nombre ?? ing.nombre} para ejecutar la orden ${orden.codigo}: faltan ${restante} ${ing.unidad}. No se ha registrado la elaboración.`);
        }
      }
    }

    // Bloqueo explícito de lotes no utilizables (caducados, rechazados,
    // bloqueados sanitariamente, agotados…): nunca se descuenta de ellos.
    for (const { lote, cantidad } of consumosPorLote.values()) {
      const motivo = motivoNoUtilizable(lote);
      if (motivo) throw new Error(`El lote ${lote.numeroLote} no es utilizable: ${motivo} No se ha registrado la elaboración.`);
      if (cantidad > lote.cantidadActual) throw new Error(`La cantidad real (${cantidad} ${lote.unidad}) supera el stock del lote ${lote.numeroLote} (${lote.cantidadActual} ${lote.unidad}).`);
    }

    const consumosReales: ConsumoRealOrden[] = [...consumosPorLote.values()].map(({ lote, cantidad }) => ({
      loteId: lote.id,
      numeroLote: lote.numeroLote,
      materiaPrimaId: lote.materiaPrimaId,
      nombre: materiasPorId.get(lote.materiaPrimaId)?.nombre ?? 'Materia prima',
      cantidad,
      unidad: lote.unidad,
    }));
    const ingredientesRealesMap = new Map<string, CantidadIngredienteOrden>();
    for (const c of consumosReales) {
      const previo = ingredientesRealesMap.get(c.materiaPrimaId);
      if (previo) previo.cantidad = redondear(previo.cantidad + c.cantidad);
      else ingredientesRealesMap.set(c.materiaPrimaId, { materiaPrimaId: c.materiaPrimaId, nombre: c.nombre, cantidad: c.cantidad, unidad: c.unidad });
    }

    // Copias inmutables de ESTA elaboración: nutrición con las cantidades
    // reales y el peso real, escandallo escalado a lo realmente producido y
    // alérgenos calculados desde las materias primas finales reales.
    const unidadReal = ejecucion.unidadReal ?? orden.unidadPrevista;
    const ingredientesNutricion = consumosReales.map(c => ({
      materiaPrimaId: c.materiaPrimaId, cantidad: c.cantidad, unidad: c.unidad,
    }));
    const nutricional: ResultadoNutricional = calcularNutricionReceta(ingredientesNutricion, materiasPorId, {
      pesoFinal: ejecucion.cantidadReal,
      unidadFinal: unidadReal === 'ml' ? 'ml' : 'g',
      pesoRacion: receta.pesoRacion,
      pesoUnidad: receta.pesoUnidad,
      raciones: receta.raciones,
      densidadFinalGml: receta.densidadFinalGml,
    });
    const calculoReceta = calcularRecetaMaestra(receta, recetasPorId, materiasPorId);
    const materiasFinalesMap = new Map<string, { materiaPrimaId: string; nombre: string; ruta: string[] }>();
    for (const d of calculoReceta.resolucion.detalle) {
      if (!materiasFinalesMap.has(d.materiaPrimaId)) {
        materiasFinalesMap.set(d.materiaPrimaId, { materiaPrimaId: d.materiaPrimaId, nombre: d.nombre, ruta: d.ruta });
      }
    }
    const alergenosSnapshot = {
      fecha: new Date().toISOString(),
      mapa: calculoReceta.alergenos,
      detalle: calculoReceta.alergenosDetalle,
      materiasFinales: [...materiasFinalesMap.values()],
    };

    let escandalloHistorico: Escandallo | undefined;
    try {
      const datosPrecios = await escandalloService.datosPrecios();
      const escalada = escalarReceta(receta, recetasPorId, materiasPorId, {
        pesoFinal: orden.cantidadPrevista, unidadFinal: orden.unidadPrevista as 'g' | 'ml',
      });
      const factorReal = orden.cantidadPrevista > 0 ? ejecucion.cantidadReal / orden.cantidadPrevista : 1;
      const recetaEscalada: Receta = {
        ...receta,
        economia: receta.economia ? {
          ...receta.economia,
          manoObra: receta.economia.manoObra !== undefined ? receta.economia.manoObra * factorReal : undefined,
          costeEnergetico: receta.economia.costeEnergetico !== undefined ? receta.economia.costeEnergetico * factorReal : undefined,
          costeEnvases: receta.economia.costeEnvases !== undefined ? receta.economia.costeEnvases * factorReal : undefined,
          otrosDirectos: receta.economia.otrosDirectos !== undefined ? receta.economia.otrosDirectos * factorReal : undefined,
          otrosIndirectos: receta.economia.otrosIndirectos !== undefined ? receta.economia.otrosIndirectos * factorReal : undefined,
          unidadesVendibles: receta.economia.unidadesVendibles !== undefined ? receta.economia.unidadesVendibles * factorReal : undefined,
        } : undefined,
      };
      escandalloHistorico = calcularEscandallo(recetaEscalada, escalada.resolucion, materiasPorId, datosPrecios, { pesoFinal: ejecucion.cantidadReal });
    } catch { escandalloHistorico = undefined; }

    const ingredientesStock = consumosReales.map(c => ({
      materiaPrimaId: c.materiaPrimaId,
      cantidad: c.cantidad,
      estrategia: orden.estrategia,
      loteId: c.loteId,
      cantidadReal: c.cantidad,
    }));

    const { elaboracion, producto } = await stockService.registrarElaboracionAmbito({
      establecimientoId: orden.establecimientoId,
      nombreProducto: receta.nombre,
      numeroLoteProducto: loteProductoTerminado,
      unidadProducto: unidadReal,
      cantidadProducida: ejecucion.cantidadReal,
      fechaCaducidadProducto: ejecucion.fechaCaducidadProducto || undefined,
      ingredientes: ingredientesStock,
      responsable: orden.responsable,
      fecha: ejecucion.fechaReal,
      observaciones: `Orden de elaboración ${orden.codigo} desde la receta maestra ${receta.codigo} v${receta.version} (rev. ${receta.fechaRevision}).${ejecucion.incidencias?.trim() ? ` Incidencias: ${ejecucion.incidencias.trim()}` : ''}`,
      recetaId: receta.id,
      recetaCodigo: receta.codigo,
      recetaVersion: receta.version,
      recetaFechaRevision: receta.fechaRevision,
      recetaSnapshot: JSON.parse(JSON.stringify(receta)) as unknown,
      escandalloSnapshot: escandalloHistorico ? JSON.parse(JSON.stringify(escandalloHistorico)) as unknown : undefined,
      alergenosSnapshot: JSON.parse(JSON.stringify(alergenosSnapshot)) as unknown,
      nutricionSnapshot: JSON.parse(JSON.stringify(nutricional)) as unknown,
      ordenElaboracionId: orden.id,
      ordenCodigo: orden.codigo,
      condicionesConservacion: ejecucion.condicionesConservacion?.trim() || orden.condicionesConservacion,
      tipoFechaProducto: ejecucion.tipoFechaProducto,
      justificacionVidaUtil: ejecucion.justificacionVidaUtil?.trim() || undefined,
      fuenteVidaUtil: ejecucion.fuenteVidaUtil?.trim() || undefined,
    });

    const ahora = new Date().toISOString();
    const completada: OrdenElaboracion = {
      ...orden,
      estado: 'completada',
      fechaReal: ejecucion.fechaReal ?? ahora,
      cantidadReal: ejecucion.cantidadReal,
      unidadReal,
      ingredientesReales: [...ingredientesRealesMap.values()],
      consumosReales,
      mermasReales: ejecucion.mermasReales,
      incidencias: ejecucion.incidencias?.trim() || undefined,
      controles: ejecucion.controles?.length ? ejecucion.controles : undefined,
      loteProductoTerminado,
      productoTerminadoId: producto.id,
      elaboracionId: elaboracion.id,
      fechaElaboracionProducto: elaboracion.fecha.slice(0, 10),
      fechaCaducidadProducto: ejecucion.fechaCaducidadProducto || undefined,
      tipoFechaProducto: ejecucion.tipoFechaProducto,
      justificacionVidaUtil: ejecucion.justificacionVidaUtil?.trim() || undefined,
      fuenteVidaUtil: ejecucion.fuenteVidaUtil?.trim() || undefined,
      condicionesConservacion: ejecucion.condicionesConservacion?.trim() || orden.condicionesConservacion,
      nutricionSnapshot: JSON.parse(JSON.stringify(nutricional)) as unknown,
      escandalloSnapshot: escandalloHistorico ? JSON.parse(JSON.stringify(escandalloHistorico)) as unknown : undefined,
      alergenosSnapshot: JSON.parse(JSON.stringify(alergenosSnapshot)) as unknown,
      updatedAt: ahora,
    };
    await guardarOrdenes(empresaId, ordenes.map(o => o.id === id ? completada : o));
    await registrarAccion({
      empresaId, establecimientoId: orden.establecimientoId, entidad: 'ordenElaboracion', entidadId: id,
      accion: 'update',
      motivo: `Orden ${orden.codigo} ejecutada: lote ${completada.loteProductoTerminado}, ${completada.cantidadReal} ${completada.unidadReal}`,
      responsable: orden.responsable,
      cambios: {
        estado: { anterior: orden.estado, posterior: 'completada' },
        cantidadReal: { anterior: null, posterior: `${completada.cantidadReal} ${completada.unidadReal}` },
        loteProductoTerminado: { anterior: null, posterior: completada.loteProductoTerminado },
      },
    });
    return { orden: completada, elaboracion };
  }

  /**
   * Disponibilidad de stock apto para las cantidades previstas de una orden
   * (o de unos ingredientes dados) en un establecimiento, descontando lo ya
   * comprometido por otras órdenes planificadas o en curso del mismo
   * establecimiento. Es un aviso de planificación: no bloquea la creación de
   * la orden, pero evita prometer dos veces el mismo lote. La comprobación
   * fuerte sigue siendo la de la ejecución.
   */
  async disponibilidadParaOrden(
    establecimientoId: string,
    ingredientes: CantidadIngredienteOrden[],
    excluirOrdenId?: string,
  ): Promise<DisponibilidadOrden[]> {
    const empresaId = await empresaIdActual();
    const db = await getDB();
    const [lotes, ordenes] = await Promise.all([
      db.getAllFromIndex('lotes', 'by-empresa', empresaId),
      leerOrdenes(empresaId),
    ]);
    const aptosPorMateria = new Map<string, number>();
    for (const l of lotes) {
      if (l.deletedAt || l.establecimientoId !== establecimientoId || !loteUtilizable(l)) continue;
      aptosPorMateria.set(l.materiaPrimaId, redondear((aptosPorMateria.get(l.materiaPrimaId) ?? 0) + l.cantidadActual));
    }
    const reservadoPorMateria = new Map<string, number>();
    for (const o of ordenes) {
      if (o.deletedAt || o.id === excluirOrdenId) continue;
      if (o.establecimientoId !== establecimientoId) continue;
      if (o.estado !== 'planificada' && o.estado !== 'en_curso') continue;
      for (const ing of o.ingredientesPrevistos) {
        reservadoPorMateria.set(ing.materiaPrimaId, redondear((reservadoPorMateria.get(ing.materiaPrimaId) ?? 0) + ing.cantidad));
      }
    }
    return ingredientes.map(ing => {
      const apta = aptosPorMateria.get(ing.materiaPrimaId) ?? 0;
      const reservada = reservadoPorMateria.get(ing.materiaPrimaId) ?? 0;
      const libre = redondear(Math.max(0, apta - reservada));
      const faltante = redondear(Math.max(0, ing.cantidad - libre));
      return {
        materiaPrimaId: ing.materiaPrimaId,
        nombre: ing.nombre,
        cantidadNecesaria: ing.cantidad,
        unidad: ing.unidad,
        cantidadApta: apta,
        cantidadReservadaOtrasOrdenes: reservada,
        cantidadLibre: libre,
        suficiente: faltante <= 0,
        faltante,
      };
    });
  }

  /** Órdenes vinculadas a una elaboración o producto terminado (trazabilidad). */
  async ordenDeElaboracion(elaboracionId: string): Promise<OrdenElaboracion | undefined> {
    const empresaId = await empresaIdActual();
    const ordenes = await leerOrdenes(empresaId);
    return ordenes.find(o => o.elaboracionId === elaboracionId);
  }
}

export const ordenElaboracionService = new OrdenElaboracionService();
