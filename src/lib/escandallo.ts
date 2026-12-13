import type { Entrada, Lote, MateriaPrima } from '@/db/schema';
import type { Receta, ResolucionReceta } from '@/lib/services/recetaService';

/**
 * Motor de escandallos económicos (módulo 23).
 *
 * Calcula, para una receta maestra (resuelta recursivamente hasta sus
 * materias primas finales, módulo 22):
 *
 * - Precio unitario de cada materia prima, con el método utilizado
 *   identificado: precio de compra real por lote (FEFO), último precio de
 *   compra, coste medio ponderado de las compras aprobadas o precio de ficha.
 * - Coste por ingrediente y coste de las subrecetas (sin duplicar: el coste
 *   de una subreceta es el de sus materias primas finales y ya está incluido
 *   en el coste de materias primas de la receta padre).
 * - Coste de materias primas, coste imputable a mermas (parte del anterior,
 *   no se suma de nuevo), mano de obra, coste energético, envases, otros
 *   costes directos e indirectos y coste total de elaboración.
 * - Coste por kilogramo, por unidad vendible y por ración.
 * - Precio de venta (sin y con IVA), importe del IVA, beneficio estimado,
 *   margen sobre ventas, recargo sobre costes y rentabilidad, diferenciando
 *   margen (beneficio ÷ ingreso sin IVA) de recargo (beneficio ÷ coste).
 *
 * Nunca se inventan precios: si una materia prima no tiene precio por el
 * método elegido ni precio de ficha, su coste queda sin calcular y el
 * escandallo se marca incompleto. Sin densidad documentada no se convierte
 * entre gramos y mililitros. Los importes se devuelven sin redondear; el
 * redondeo es solo de presentación.
 *
 * Este motor es puro (sin IndexedDB): los datos de lotes y entradas los
 * aporta `escandalloService`. El escandallo vigente se deriva siempre en
 * tiempo de cálculo, por lo que se actualiza automáticamente cuando cambian
 * los precios; el histórico de cada elaboración es una copia inmutable.
 */

/** Método de valoración del precio unitario de una materia prima. */
export type MetodoPrecio = 'lote' | 'ultimo' | 'medio' | 'ficha';

export const METODOS_PRECIO: { id: MetodoPrecio; etiqueta: string; descripcion: string }[] = [
  { id: 'lote', etiqueta: 'Precio de compra real por lote', descripcion: 'Coste del lote apto que se consumiría primero (FEFO), según su coste de compra registrado.' },
  { id: 'ultimo', etiqueta: 'Último precio de compra', descripcion: 'Precio unitario de la recepción aprobada más reciente con precio.' },
  { id: 'medio', etiqueta: 'Coste medio ponderado', descripcion: 'Media ponderada por cantidad de las recepciones aprobadas con precio.' },
  { id: 'ficha', etiqueta: 'Precio de ficha', descripcion: 'Precio unitario registrado en la ficha de la materia prima.' },
];

export const etiquetaMetodo = (metodo: MetodoPrecio): string =>
  METODOS_PRECIO.find(m => m.id === metodo)?.etiqueta ?? metodo;

/** Parámetros económicos guardados en la receta (versión a versión). */
export interface ParametrosEconomicos {
  /** Método de precio por defecto de la receta. */
  metodoPrecio?: MetodoPrecio;
  /** Método de precio por materia prima (sustituye al global). */
  metodosPorMateria?: Record<string, MetodoPrecio>;
  /** Mano de obra imputada a una elaboración completa (€). */
  manoObra?: number;
  /** Coste energético imputado a una elaboración completa (€). */
  costeEnergetico?: number;
  /** Coste de envases imputado a una elaboración completa (€). */
  costeEnvases?: number;
  /** Otros costes directos imputados a una elaboración completa (€). */
  otrosDirectos?: number;
  /** Otros costes indirectos imputados a una elaboración completa (€). */
  otrosIndirectos?: number;
  /** Precio de venta sin IVA por unidad vendible (€). */
  precioVentaSinIva?: number;
  /** Tipo de IVA aplicado al precio de venta (%). */
  ivaPorcentaje?: number;
  /** Número de unidades vendibles resultantes de una elaboración. */
  unidadesVendibles?: number;
  /** Notas del escandallo. */
  notas?: string;
}

/** Precio unitario resuelto de una materia prima, con su método y fuente. */
export interface PrecioMateria {
  materiaPrimaId: string;
  nombre: string;
  /** Unidad a la que se refiere el precio (unidad de la materia prima). */
  unidad: string;
  /** Método realmente utilizado (puede diferir del pedido si hubo reserva de ficha). */
  metodo: MetodoPrecio;
  precioUnitario?: number;
  /** Descripción legible de la fuente (lote, recepción, cálculo…). */
  fuente: string;
  loteId?: string;
  numeroLote?: string;
  fechaPrecio?: string;
  entradasConsideradas?: number;
  aviso?: string;
}

/** Datos de compra necesarios para valorar precios (lotes y recepciones). */
export interface DatosPrecios {
  lotesPorMateria: Map<string, Lote[]>;
  entradasPorMateria: Map<string, Entrada[]>;
}

/** Línea de coste de una materia prima final dentro del escandallo. */
export interface LineaCosteMateria {
  materiaPrimaId: string;
  nombre: string;
  /** Cantidad en la unidad indicada en la receta. */
  cantidad: number;
  unidad: string;
  /** Cantidad expresada en la unidad del precio (unidad de la materia prima). */
  cantidadPrecio?: number;
  unidadPrecio?: string;
  precioUnitario?: number;
  metodo?: MetodoPrecio;
  fuentePrecio?: string;
  coste?: number;
  ruta: string[];
}

/** Coste de materias primas atribuible a una subreceta directa. */
export interface CosteSubreceta {
  recetaId: string;
  codigo: string;
  nombre: string;
  cantidad: number;
  unidad: string;
  costeMateriasPrimas?: number;
  completa: boolean;
}

/** Escandallo económico completo de una receta (vigente o histórico). */
export interface Escandallo {
  recetaId: string;
  codigo: string;
  nombre: string;
  version: number;
  fechaRevision: string;
  /** Momento del cálculo (ISO). En el histórico es el de la elaboración. */
  calculadoEn: string;
  metodoGlobal: MetodoPrecio;
  completo: boolean;
  lineas: LineaCosteMateria[];
  costeSubrecetas: CosteSubreceta[];
  /** Suma de los costes de todas las materias primas finales (incluye mermas). */
  costeMateriasPrimas?: number;
  /** Parte del coste de materias primas imputable a las mermas declaradas (no se suma de nuevo). */
  costeMermas?: number;
  costeManoObra?: number;
  costeEnergetico?: number;
  costeEnvases?: number;
  otrosDirectos?: number;
  otrosIndirectos?: number;
  /** Coste total de elaboración: materias primas + mano de obra + energía + envases + otros. */
  costeTotal?: number;
  pesoFinal: number;
  unidadFinal: 'g' | 'ml';
  costePorKg?: number;
  costePorUnidad?: number;
  costePorRacion?: number;
  unidadesVendibles?: number;
  raciones?: number;
  precioVentaSinIva?: number;
  ivaPorcentaje?: number;
  precioVentaConIva?: number;
  ingresoTotalSinIva?: number;
  importeIva?: number;
  ingresoTotalConIva?: number;
  /** Ingreso sin IVA − coste total. */
  beneficioEstimado?: number;
  /** Beneficio ÷ ingreso sin IVA (fracción 0–1). */
  margenSobreVentas?: number;
  /** Beneficio ÷ coste total (fracción 0–1). */
  recargoSobreCostes?: number;
  /** Rentabilidad sobre el coste total (beneficio ÷ coste total), igual al recargo sobre costes. */
  rentabilidad?: number;
  advertencias: string[];
}

/* ------------------------------ Conversión de unidades ------------------------------ */

const normalizarUnidad = (u: string) => u.trim().toLowerCase().replace(/\s+/g, '');

function factorAMagnitud(unidad: string): { factor: number; tipo: 'masa' | 'volumen' } | null {
  const u = normalizarUnidad(unidad);
  const masa: Record<string, number> = { g: 1, gr: 1, gramos: 1, kg: 1000, mg: 0.001 };
  if (u in masa) return { factor: masa[u], tipo: 'masa' };
  const volumen: Record<string, number> = { ml: 1, cl: 10, l: 1000, litro: 1000, litros: 1000 };
  if (u in volumen) return { factor: volumen[u], tipo: 'volumen' };
  return null;
}

/** Convierte entre unidades de la misma magnitud; null si no es posible sin densidad. */
function convertirCantidad(cantidad: number, desde: string, hasta: string): number | null {
  if (normalizarUnidad(desde) === normalizarUnidad(hasta)) return cantidad;
  const a = factorAMagnitud(desde);
  const b = factorAMagnitud(hasta);
  if (!a || !b || a.tipo !== b.tipo) return null;
  return (cantidad * a.factor) / b.factor;
}

/* ------------------------------ Resolución de precios ------------------------------ */

/** Lote apto y con coste registrado, en orden FEFO (primero en caducar). */
function loteValorable(lotes: Lote[]): Lote | undefined {
  return lotes
    .filter(l => !l.deletedAt && l.cantidadActual > 0 && (l.estadoSanitario ?? 'apto') === 'apto'
      && (l.estado === 'disponible' || String(l.estado) === 'alerta') && l.costeUnitario !== undefined)
    .sort((a, b) => a.fechaCaducidad.localeCompare(b.fechaCaducidad)
      || a.fechaEntrada.localeCompare(b.fechaEntrada) || a.createdAt.localeCompare(b.createdAt))[0];
}

/** Recepciones aprobadas con precio, de la más reciente a la más antigua. */
function entradasConPrecio(entradas: Entrada[]): Entrada[] {
  return entradas
    .filter(e => !e.deletedAt && e.resultadoControl === 'aprobado' && e.precioUnitario !== undefined)
    .sort((a, b) => b.fechaEntrada.localeCompare(a.fechaEntrada) || b.createdAt.localeCompare(a.createdAt));
}

/**
 * Resuelve el precio unitario de una materia prima por el método indicado.
 * Si el método no tiene datos y la materia prima tiene precio de ficha, se
 * usa este último identificándolo como método «ficha» con aviso expreso.
 * Si no hay ningún precio, el precio queda sin definir (nunca se inventa).
 */
export function resolverPrecioMateria(
  materia: MateriaPrima,
  metodo: MetodoPrecio,
  datos: DatosPrecios,
): PrecioMateria {
  const base: Omit<PrecioMateria, 'metodo' | 'precioUnitario' | 'fuente'> = {
    materiaPrimaId: materia.id, nombre: materia.nombre, unidad: materia.unidad,
  };

  if (metodo === 'lote') {
    const lote = loteValorable(datos.lotesPorMateria.get(materia.id) ?? []);
    if (lote) {
      return {
        ...base, metodo: 'lote', precioUnitario: lote.costeUnitario,
        fuente: `Lote ${lote.numeroLote}${lote.codigoInterno ? ` (${lote.codigoInterno})` : ''} · coste de compra registrado`,
        loteId: lote.id, numeroLote: lote.numeroLote, fechaPrecio: lote.fechaEntrada,
      };
    }
  } else if (metodo === 'ultimo') {
    const entrada = entradasConPrecio(datos.entradasPorMateria.get(materia.id) ?? [])[0];
    if (entrada) {
      return {
        ...base, metodo: 'ultimo', precioUnitario: entrada.precioUnitario,
        fuente: `Recepción ${entrada.loteInterno || '—'} · factura/albarán ${entrada.numeroFacturaAlbaran} · ${entrada.fechaEntrada.slice(0, 10)}`,
        fechaPrecio: entrada.fechaEntrada, entradasConsideradas: 1,
      };
    }
  } else if (metodo === 'medio') {
    const entradas = entradasConPrecio(datos.entradasPorMateria.get(materia.id) ?? []);
    if (entradas.length) {
      const cantidadTotal = entradas.reduce((s, e) => s + e.cantidadRecibida, 0);
      if (cantidadTotal > 0) {
        const costeTotal = entradas.reduce((s, e) => s + e.cantidadRecibida * (e.precioUnitario ?? 0), 0);
        return {
          ...base, metodo: 'medio', precioUnitario: costeTotal / cantidadTotal,
          fuente: `Coste medio ponderado de ${entradas.length} recepción(es) aprobada(s) con precio`,
          fechaPrecio: entradas[0].fechaEntrada, entradasConsideradas: entradas.length,
        };
      }
    }
  } else {
    // ficha
    if (materia.precioUnitario !== undefined) {
      return { ...base, metodo: 'ficha', precioUnitario: materia.precioUnitario, fuente: 'Precio de ficha de la materia prima' };
    }
  }

  // Reserva: precio de ficha cuando el método elegido no tiene datos.
  if (metodo !== 'ficha' && materia.precioUnitario !== undefined) {
    return {
      ...base, metodo: 'ficha', precioUnitario: materia.precioUnitario,
      fuente: 'Precio de ficha de la materia prima',
      aviso: `${materia.nombre}: sin datos para el método «${etiquetaMetodo(metodo)}»; se usa el precio de ficha.`,
    };
  }

  return {
    ...base, metodo, precioUnitario: undefined,
    fuente: 'Sin precio registrado',
    aviso: `${materia.nombre}: sin precio por el método «${etiquetaMetodo(metodo)}» ni precio de ficha; su coste no se puede calcular.`,
  };
}

/* ------------------------------ Cálculo del escandallo ------------------------------ */

export interface OpcionesEscandallo {
  /** Método global (sustituye al de la receta). */
  metodoGlobal?: MetodoPrecio;
  /** Métodos por materia prima (sustituyen a los de la receta). */
  metodosPorMateria?: Record<string, MetodoPrecio>;
  /** Peso final de referencia (si se omite: el declarado o el peso inicial). */
  pesoFinal?: number;
  /** Momento del cálculo (por defecto, ahora). */
  ahora?: string;
}

/**
 * Calcula el escandallo económico de una receta a partir de su resolución
 * recursiva (materias primas finales) y de los datos de compra.
 */
export function calcularEscandallo(
  receta: Receta,
  resolucion: ResolucionReceta,
  materiasPorId: Map<string, MateriaPrima>,
  datos: DatosPrecios,
  opciones: OpcionesEscandallo = {},
): Escandallo {
  const eco = receta.economia ?? {};
  const metodoGlobal: MetodoPrecio = opciones.metodoGlobal ?? eco.metodoPrecio ?? 'ficha';
  const metodosPorMateria = opciones.metodosPorMateria ?? eco.metodosPorMateria ?? {};
  const advertencias: string[] = [...resolucion.advertencias];

  // Precio unitario de cada materia prima final y coste por ingrediente.
  const precios = new Map<string, PrecioMateria>();
  const precioDe = (materia: MateriaPrima): PrecioMateria => {
    const metodo = metodosPorMateria[materia.id] ?? metodoGlobal;
    const clave = `${materia.id}|${metodo}`;
    const previo = precios.get(clave);
    if (previo) return previo;
    const resuelto = resolverPrecioMateria(materia, metodo, datos);
    precios.set(clave, resuelto);
    if (resuelto.aviso) advertencias.push(resuelto.aviso);
    return resuelto;
  };

  let costeMateriasPrimas = 0;
  let completo = resolucion.detalle.length > 0;
  const lineas: LineaCosteMateria[] = resolucion.detalle.map(d => {
    const materia = materiasPorId.get(d.materiaPrimaId);
    if (!materia) {
      completo = false;
      return { materiaPrimaId: d.materiaPrimaId, nombre: d.nombre, cantidad: d.cantidad, unidad: d.unidad, ruta: d.ruta };
    }
    const precio = precioDe(materia);
    const cantidadPrecio = convertirCantidad(d.cantidad, d.unidad || materia.unidad, materia.unidad);
    if (precio.precioUnitario === undefined || cantidadPrecio === null) {
      completo = false;
      if (precio.precioUnitario !== undefined && cantidadPrecio === null) {
        advertencias.push(`${d.nombre}: la cantidad en «${d.unidad}» no se puede expresar en «${materia.unidad}» (unidad del precio) sin densidad documentada; su coste no se calcula.`);
      }
      return {
        materiaPrimaId: d.materiaPrimaId, nombre: d.nombre, cantidad: d.cantidad, unidad: d.unidad,
        precioUnitario: precio.precioUnitario, metodo: precio.metodo, fuentePrecio: precio.fuente, ruta: d.ruta,
      };
    }
    const coste = cantidadPrecio * precio.precioUnitario;
    costeMateriasPrimas += coste;
    return {
      materiaPrimaId: d.materiaPrimaId, nombre: d.nombre, cantidad: d.cantidad, unidad: d.unidad,
      cantidadPrecio, unidadPrecio: materia.unidad,
      precioUnitario: precio.precioUnitario, metodo: precio.metodo, fuentePrecio: precio.fuente,
      coste, ruta: d.ruta,
    };
  });

  // Coste de las subrecetas directas: coste de sus materias primas finales
  // (ya incluido en el total; se muestra desglosado, sin duplicar).
  const costeSubrecetas: CosteSubreceta[] = (receta.subrecetas ?? []).map(sub => {
    const usada = resolucion.subrecetasUsadas.find(u => u.recetaId === sub.recetaId);
    const nombreSub = usada?.nombre ?? sub.recetaId;
    const propias = lineas.filter(l => l.ruta.length > 1 && l.ruta[1] === nombreSub);
    const subCompleta = propias.length > 0 && propias.every(l => l.coste !== undefined);
    return {
      recetaId: sub.recetaId,
      codigo: usada?.codigo ?? '',
      nombre: nombreSub,
      cantidad: usada?.cantidad ?? sub.cantidad,
      unidad: usada?.unidad ?? sub.unidad,
      costeMateriasPrimas: subCompleta ? propias.reduce((s, l) => s + (l.coste ?? 0), 0) : undefined,
      completa: subCompleta,
    };
  });

  // Coste imputable a mermas: parte del coste de materias primas que se pierde.
  const mermasTotales = receta.mermas
    ? (receta.mermas.preparacion ?? 0) + (receta.mermas.coccion ?? 0) + (receta.mermas.envasado ?? 0) + (receta.mermas.otras ?? 0)
    : 0;
  const costeMermas = completo && resolucion.pesoInicial > 0 && mermasTotales > 0
    ? costeMateriasPrimas * (mermasTotales / resolucion.pesoInicial)
    : undefined;

  // Otros costes de elaboración (parámetros de la receta).
  const costeManoObra = eco.manoObra;
  const costeEnergetico = eco.costeEnergetico;
  const costeEnvases = eco.costeEnvases;
  const otrosDirectos = eco.otrosDirectos;
  const otrosIndirectos = eco.otrosIndirectos;
  if (costeManoObra === undefined && costeEnergetico === undefined && costeEnvases === undefined
    && otrosDirectos === undefined && otrosIndirectos === undefined) {
    advertencias.push('Sin mano de obra, energía, envases ni otros costes registrados en la receta: el coste total solo incluye las materias primas.');
  }

  const costeTotal = completo
    ? costeMateriasPrimas + (costeManoObra ?? 0) + (costeEnergetico ?? 0) + (costeEnvases ?? 0)
      + (otrosDirectos ?? 0) + (otrosIndirectos ?? 0)
    : undefined;

  // Peso final y costes unitarios.
  const pesoFinal = opciones.pesoFinal !== undefined && opciones.pesoFinal > 0
    ? opciones.pesoFinal
    : (receta.pesoFinal !== undefined && receta.pesoFinal > 0 ? receta.pesoFinal : resolucion.pesoInicial);
  const unidadFinal = receta.unidadFinal ?? resolucion.unidadSalida;

  let costePorKg: number | undefined;
  if (costeTotal !== undefined && pesoFinal > 0) {
    if (unidadFinal === 'g') {
      costePorKg = costeTotal / (pesoFinal / 1000);
    } else if (receta.densidadFinalGml !== undefined && receta.densidadFinalGml > 0) {
      costePorKg = costeTotal / ((pesoFinal * receta.densidadFinalGml) / 1000);
    } else {
      advertencias.push('Coste por kilogramo no calculado: el peso final está en mililitros y no hay densidad documentada.');
    }
  }

  const raciones = receta.raciones !== undefined && receta.raciones > 0 ? receta.raciones : undefined;
  const unidadesVendibles = eco.unidadesVendibles !== undefined && eco.unidadesVendibles > 0
    ? eco.unidadesVendibles
    : (receta.pesoUnidad !== undefined && receta.pesoUnidad > 0 && pesoFinal > 0
      ? pesoFinal / receta.pesoUnidad
      : (raciones ?? 1));
  const costePorUnidad = costeTotal !== undefined ? costeTotal / unidadesVendibles : undefined;
  const costePorRacion = costeTotal !== undefined && raciones !== undefined ? costeTotal / raciones : undefined;

  // Precio de venta, IVA, beneficio y rentabilidad.
  let precioVentaConIva: number | undefined;
  let ingresoTotalSinIva: number | undefined;
  let importeIva: number | undefined;
  let ingresoTotalConIva: number | undefined;
  let beneficioEstimado: number | undefined;
  let margenSobreVentas: number | undefined;
  let recargoSobreCostes: number | undefined;
  if (eco.precioVentaSinIva !== undefined) {
    const iva = eco.ivaPorcentaje ?? 0;
    if (eco.ivaPorcentaje === undefined) {
      advertencias.push('Precio de venta sin tipo de IVA registrado: se aplica un 0 %.');
    }
    precioVentaConIva = eco.precioVentaSinIva * (1 + iva / 100);
    ingresoTotalSinIva = eco.precioVentaSinIva * unidadesVendibles;
    importeIva = ingresoTotalSinIva * (iva / 100);
    ingresoTotalConIva = ingresoTotalSinIva + importeIva;
    if (costeTotal !== undefined) {
      beneficioEstimado = ingresoTotalSinIva - costeTotal;
      margenSobreVentas = ingresoTotalSinIva > 0 ? beneficioEstimado / ingresoTotalSinIva : undefined;
      recargoSobreCostes = costeTotal > 0 ? beneficioEstimado / costeTotal : undefined;
    }
  }

  return {
    recetaId: receta.id,
    codigo: receta.codigo,
    nombre: receta.nombre,
    version: receta.version,
    fechaRevision: receta.fechaRevision,
    calculadoEn: opciones.ahora ?? new Date().toISOString(),
    metodoGlobal,
    completo,
    lineas,
    costeSubrecetas,
    costeMateriasPrimas: completo ? costeMateriasPrimas : undefined,
    costeMermas,
    costeManoObra, costeEnergetico, costeEnvases, otrosDirectos, otrosIndirectos,
    costeTotal,
    pesoFinal, unidadFinal,
    costePorKg, costePorUnidad, costePorRacion,
    unidadesVendibles,
    raciones,
    precioVentaSinIva: eco.precioVentaSinIva,
    ivaPorcentaje: eco.ivaPorcentaje,
    precioVentaConIva, ingresoTotalSinIva, importeIva, ingresoTotalConIva,
    beneficioEstimado, margenSobreVentas, recargoSobreCostes,
    rentabilidad: recargoSobreCostes,
    advertencias,
  };
}
