import { getDB } from '@/db/connection';
import type { ArchivoMateriaPrima, Elaboracion, MateriaPrima } from '@/db/schema';
import { ambitoInventario, getCurrentEmpresaId } from './empresaHelper';
import { materiaPrimaService } from './materiaPrimaService';
import { registrarAccion } from './auditoriaService';
import { agregarAlergenosReceta } from './alergenoService';
import type { DetalleGrupoAlergeno, MapaAlergenos } from './alergenoService';
import { calcularNutricionReceta } from './nutricionService';
import type { IngredienteReceta, ParametrosElaboracion, ResultadoNutricional } from './nutricionService';
import type { ParametrosEconomicos } from '@/lib/escandallo';

/**
 * Recetas maestras y subrecetas (módulo 22).
 *
 * Una receta maestra es la fórmula oficial de un producto elaborado: código
 * automático, categoría, ingredientes (materias primas) y subrecetas
 * (referencias a otras recetas maestras), cantidades, unidades, porcentajes,
 * peso inicial/final, rendimiento, mermas, raciones y gramaje, procedimiento,
 * equipos, tiempo y temperatura, conservación, vida útil, envasado,
 * instrucciones de utilización, fotografía, observaciones y versión con su
 * fecha de revisión.
 *
 * La composición es RECURSIVA: una subreceta se referencia por su id y se
 * resuelve en tiempo de cálculo (nutrición, coste y alérgenos se derivan de
 * las materias primas finales, sin duplicar esa información en la receta
 * padre). Las referencias circulares se detectan y bloquean al guardar y al
 * calcular. Las cantidades se recalculan automáticamente para otros pesos
 * finales o números de raciones. Cada guardado conserva una versión con la
 * composición exacta, y cada elaboración registra la copia inmutable
 * (snapshot) de la receta aplicada.
 *
 * Persistencia: mismo almacén `configuracion` del módulo 21 (clave
 * `recetas_nutricionales`), por empresa. Las recetas del módulo 21 se
 * migran en lectura (código, categoría, versión 1…) sin perder datos.
 */

/** Categorías habituales de receta maestra (texto libre permitido). */
export const CATEGORIAS_RECETA = [
  'Plato principal', 'Entrante', 'Postre', 'Salsa', 'Masa', 'Bebida', 'Conserva', 'Otro',
] as const;

/** Referencia a una subreceta dentro de otra receta. */
export interface SubrecetaRef {
  recetaId: string;
  /** Cantidad de subreceta necesaria, en la unidad de salida de la subreceta. */
  cantidad: number;
  unidad: string;
  /** Parte comestible de la subreceta (0–1); 1 = todo comestible. */
  fraccionComestible?: number;
  /** Factor de retención nutricional documentado (0–1). */
  factorRetencion?: number;
  fuenteRetencion?: string;
}

/** Mermas declaradas de la elaboración (cantidades en la unidad de salida). */
export interface MermasReceta {
  /** Merma en preparación (pelado, recorte, limpieza…) en la unidad de salida. */
  preparacion?: number;
  /** Merma en cocción/elaboración en la unidad de salida. */
  coccion?: number;
  /** Merma en envasado/porcionado en la unidad de salida. */
  envasado?: number;
  /** Otras mermas en la unidad de salida. */
  otras?: number;
  /** Observaciones sobre las mermas. */
  notas?: string;
}

/** Copia inmutable de una receta en un momento dado (historial de versiones). */
export interface VersionReceta {
  version: number;
  fechaRevision: string;
  /** ISO con hora del guardado. */
  guardadaEn: string;
  responsable?: string;
  motivo?: string;
  /** Composición exacta en ese momento (sin historial anidado). */
  snapshot: Omit<Receta, 'historial'>;
}

export interface Receta extends ParametrosElaboracion {
  id: string;
  empresaId: string;
  /** Código automático único por empresa (REC-0001…). */
  codigo: string;
  nombre: string;
  categoria?: string;
  descripcion?: string;
  ingredientes: IngredienteReceta[];
  /** Subrecetas referenciadas (composición recursiva). */
  subrecetas: SubrecetaRef[];
  /** Peso inicial bruto total (suma de ingredientes y subrecetas en la unidad de salida). */
  pesoInicial?: number;
  /** Mermas declaradas. */
  mermas?: MermasReceta;
  /** Procedimiento de elaboración paso a paso. */
  procedimiento?: string;
  /** Equipos utilizados (texto libre, separado por comas o saltos de línea). */
  equipos?: string;
  /** Tiempo de elaboración (minutos). */
  tiempoMinutos?: number;
  /** Temperatura de elaboración (°C). */
  temperaturaCelsius?: number;
  /** Condiciones de conservación. */
  condicionesConservacion?: string;
  /** Vida útil (días) desde la elaboración. */
  vidaUtilDias?: number;
  /** Formato de envasado. */
  formatoEnvasado?: string;
  /** Instrucciones de utilización / consumo. */
  instruccionesUtilizacion?: string;
  /** Fotografía del producto (base64, como en materias primas). */
  fotografia?: ArchivoMateriaPrima;
  /** Observaciones. */
  observaciones?: string;
  /**
   * Datos manuales de la ficha técnica (módulo 26). Solo se muestran cuando
   * el responsable técnico los ha introducido y documentado; nunca se
   * inventan criterios microbiológicos, límites legales ni resultados
   * analíticos. Los datos calculados automáticamente (nutrición, coste,
   * alérgenos, porcentajes) se distinguen de estos en la ficha técnica.
   */
  fichaTecnicaManual?: {
    denominacionLegal?: string;
    descripcion?: string;
    /** Ingredientes compuestos declarados (nombre y composición documentada). */
    ingredientesCompuestos?: string;
    /** Características organolépticas documentadas (aspecto, olor, sabor, textura…). */
    caracteristicasOrganolepticas?: string;
    /** Características fisicoquímicas documentadas (pH, aw, °Brix… con su fuente). */
    caracteristicasFisicoquimicas?: string;
    /** Criterios microbiológicos aplicables Y documentados (con fuente). */
    criteriosMicrobiologicos?: string;
    /** Fuente documental de los criterios microbiológicos. */
    fuenteMicrobiologica?: string;
    /** Condiciones de transporte documentadas. */
    condicionesTransporte?: string;
    /** Población destinataria, cuando proceda. */
    poblacionDestinataria?: string;
    /** Identificación del responsable técnico (nombre y cargo). */
    responsableTecnico?: string;
    /** Firma del responsable técnico (texto de la firma o imagen base64). */
    firmaResponsableTecnico?: string;
    /** Fecha de revisión de la ficha técnica (YYYY-MM-DD). */
    fechaRevisionFicha?: string;
  };
  /** Parámetros del escandallo económico (módulo 23): método de precio, mano de obra, energía, envases, otros costes, precio de venta e IVA. */
  economia?: ParametrosEconomicos;
  /** Versión actual de la receta (entero ≥ 1). */
  version: number;
  /** Fecha de revisión de la versión actual (YYYY-MM-DD). */
  fechaRevision: string;
  /** Historial de versiones con la composición exacta de cada una. */
  historial: VersionReceta[];
  /** Producto terminado asociado (si la receta se elaboró). */
  productoTerminadoId?: string;
  elaboracionId?: string;
  validada?: boolean;
  validadaPor?: string;
  fechaValidacion?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

export type DatosRecetaMaestra = Omit<Receta, 'id' | 'empresaId' | 'codigo' | 'version' | 'fechaRevision' | 'historial' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'subrecetas'> & { subrecetas?: SubrecetaRef[] };

/* ------------------------------ Persistencia ------------------------------ */

const CLAVE_RECETAS = 'recetas_nutricionales';

async function leerRecetas(empresaId: string): Promise<Receta[]> {
  const db = await getDB();
  const todas = await db.getAllFromIndex('configuracion', 'by-empresa-clave', [empresaId, CLAVE_RECETAS]);
  const registro = todas.find(r => !r.deletedAt);
  if (!registro) return [];
  try {
    const parsed = JSON.parse(registro.valor) as Array<Record<string, unknown>>;
    if (!Array.isArray(parsed)) return [];
    const migradas = parsed.filter(r => !r.deletedAt).map(migrarReceta);
    // Código automático también para las recetas heredadas del módulo 21.
    const usados = new Set(migradas.map(r => r.codigo).filter(Boolean));
    let n = 1;
    for (const r of migradas) {
      if (!r.codigo) {
        let codigo = `REC-${String(n).padStart(4, '0')}`;
        while (usados.has(codigo)) { n += 1; codigo = `REC-${String(n).padStart(4, '0')}`; }
        r.codigo = codigo;
        usados.add(codigo);
        n += 1;
        for (const h of r.historial) if (!h.snapshot.codigo) h.snapshot.codigo = codigo;
      }
    }
    return migradas;
  } catch { return []; }
}

/** Migra en lectura las recetas del módulo 21 (sin código/categoría/versión). */
function migrarReceta(r: Record<string, unknown>): Receta {
  const base = r as unknown as Receta;
  const version = typeof base.version === 'number' && base.version >= 1 ? base.version : 1;
  const fechaRevision = base.fechaRevision ?? (base.updatedAt ? String(base.updatedAt).slice(0, 10) : new Date().toISOString().slice(0, 10));
  const migrada: Receta = {
    ...base,
    codigo: base.codigo ?? '',
    subrecetas: base.subrecetas ?? [],
    version,
    fechaRevision,
    historial: base.historial ?? [],
  };
  if (!migrada.historial.length) {
    const { historial: _h, ...sinHistorial } = migrada;
    migrada.historial = [{
      version, fechaRevision, guardadaEn: base.updatedAt ?? base.createdAt ?? new Date().toISOString(),
      motivo: 'Versión migrada desde el módulo 21', snapshot: sinHistorial,
    }];
  }
  return migrada;
}

async function guardarRecetas(empresaId: string, recetas: Receta[]): Promise<void> {
  const db = await getDB();
  const existentes = await db.getAllFromIndex('configuracion', 'by-empresa-clave', [empresaId, CLAVE_RECETAS]);
  const ahora = new Date().toISOString();
  const previo = existentes.find(r => !r.deletedAt);
  const registro = {
    id: previo?.id ?? crypto.randomUUID(),
    empresaId, clave: CLAVE_RECETAS,
    valor: JSON.stringify(recetas),
    descripcion: 'Recetas maestras y subrecetas (módulos 21 y 22)',
    createdAt: previo?.createdAt ?? ahora, updatedAt: ahora,
  };
  await db.put('configuracion', registro);
}

/** Siguiente código automático REC-#### libre en la empresa. */
function siguienteCodigo(recetas: Receta[]): string {
  const usados = new Set(recetas.map(r => r.codigo).filter(Boolean));
  let n = recetas.length + 1;
  let codigo = `REC-${String(n).padStart(4, '0')}`;
  while (usados.has(codigo)) { n += 1; codigo = `REC-${String(n).padStart(4, '0')}`; }
  return codigo;
}

/* ------------------------------ Ciclos ------------------------------ */

/**
 * Detecta si guardar `recetaId` con las subrecetas `refs` crearía una
 * referencia circular (directa o indirecta) en el grafo de recetas.
 * Devuelve el camino del ciclo (nombres) o null si no hay ciclo.
 */
export function detectarCiclo(
  recetas: Receta[],
  recetaId: string,
  refs: SubrecetaRef[],
  nombres?: Map<string, string>,
): string[] | null {
  const nombreDe = (id: string) => nombres?.get(id) ?? recetas.find(r => r.id === id)?.nombre ?? id;
  const visitando = new Set<string>([recetaId]);
  const camino: string[] = [recetaId];
  const dfs = (_actual: string, referencias: SubrecetaRef[]): string[] | null => {
    for (const ref of referencias) {
      if (visitando.has(ref.recetaId)) {
        return [...camino, ref.recetaId].map(nombreDe);
      }
      const sub = recetas.find(r => r.id === ref.recetaId);
      if (!sub) continue;
      visitando.add(ref.recetaId);
      camino.push(ref.recetaId);
      const encontrado = dfs(ref.recetaId, sub.subrecetas ?? []);
      if (encontrado) return encontrado;
      camino.pop();
      visitando.delete(ref.recetaId);
    }
    return null;
  };
  return dfs(recetaId, refs);
}

/** Valida que el grafo completo de recetas no tenga ciclos (datos heredados). */
export function validarGrafoRecetas(recetas: Receta[]): string[] {
  const errores: string[] = [];
  for (const r of recetas) {
    const ciclo = detectarCiclo(recetas, r.id, r.subrecetas ?? []);
    if (ciclo) errores.push(`Referencia circular en «${r.nombre}»: ${ciclo.join(' → ')}.`);
  }
  return errores;
}

/* ------------------------------ Resolución recursiva ------------------------------ */

export interface IngredienteResuelto {
  materiaPrimaId: string;
  nombre: string;
  cantidad: number;
  unidad: string;
  fraccionComestible?: number;
  factorRetencion?: number;
  fuenteRetencion?: string;
  /** Cadena de recetas por la que se llega a esta materia prima. */
  ruta: string[];
}

export interface ResolucionReceta {
  /** Ingredientes finales (materias primas) con cantidades ya escaladas a la raíz. */
  ingredientes: IngredienteReceta[];
  detalle: IngredienteResuelto[];
  /** Peso inicial bruto (suma en la unidad de salida de la raíz). */
  pesoInicial: number;
  unidadSalida: 'g' | 'ml';
  /** Porcentaje de cada ingrediente final sobre el peso inicial. */
  porcentajes: { materiaPrimaId: string; nombre: string; porcentaje: number; ruta: string[] }[];
  /** Subrecetas utilizadas (directas e indirectas) con su cantidad total en la raíz. */
  subrecetasUsadas: { recetaId: string; nombre: string; codigo: string; cantidad: number; unidad: string }[];
  advertencias: string[];
  bloqueantes: string[];
  completa: boolean;
}

const normalizarUnidad = (u: string) => u.trim().toLowerCase().replace(/\s+/g, '');

function factorAMasa(unidad: string): { factor: number; tipo: 'masa' | 'volumen' } | null {
  const u = normalizarUnidad(unidad);
  const masa: Record<string, number> = { g: 1, gr: 1, gramos: 1, kg: 1000, mg: 0.001 };
  if (u in masa) return { factor: masa[u], tipo: 'masa' };
  const volumen: Record<string, number> = { ml: 1, cl: 10, l: 1000, litro: 1000, litros: 1000 } as Record<string, number>;
  if (u in volumen) return { factor: volumen[u], tipo: 'volumen' };
  return null;
}

/** Convierte una cantidad entre unidades de la misma magnitud; null si no es posible. */
function convertirCantidad(cantidad: number, desde: string, hasta: string): number | null {
  const a = factorAMasa(desde);
  const b = factorAMasa(hasta);
  if (!a || !b || a.tipo !== b.tipo) return null;
  return (cantidad * a.factor) / b.factor;
}

/** Peso final de referencia de una receta (declarado o neto ± agua). */
function pesoFinalReferencia(receta: Receta, materiasPorId: Map<string, MateriaPrima>): number {
  if (receta.pesoFinal !== undefined && receta.pesoFinal > 0) return receta.pesoFinal;
  // Sin peso final declarado: suma de ingredientes directos en la unidad de salida.
  const unidadSalida = receta.unidadFinal ?? 'g';
  let total = 0;
  for (const ing of receta.ingredientes) {
    const materia = materiasPorId.get(ing.materiaPrimaId);
    const unidad = ing.unidad || materia?.unidad || unidadSalida;
    const conv = convertirCantidad(ing.cantidad * (ing.fraccionComestible ?? 1), unidad, unidadSalida);
    if (conv !== null) total += conv;
  }
  for (const sub of receta.subrecetas ?? []) {
    const conv = convertirCantidad(sub.cantidad * (sub.fraccionComestible ?? 1), sub.unidad, unidadSalida);
    if (conv !== null) total += conv;
  }
  return total - (receta.perdidaAguaGramos ?? 0) + (receta.gananciaAguaGramos ?? 0);
}

/**
 * Resuelve recursivamente una receta hasta sus materias primas finales,
 * escalando las cantidades de las subrecetas según la cantidad pedida en la
 * raíz. No copia nutrición, coste ni alérgenos: solo referencias; esos datos
 * se derivan siempre de las materias primas finales.
 */
export function resolverReceta(
  raiz: Receta,
  recetasPorId: Map<string, Receta>,
  materiasPorId: Map<string, MateriaPrima>,
  cantidadRaiz?: number,
  unidadRaiz?: string,
): ResolucionReceta {
  const advertencias: string[] = [];
  const bloqueantes: string[] = [];
  const detalle: IngredienteResuelto[] = [];
  const subrecetasUsadasMap = new Map<string, { recetaId: string; nombre: string; codigo: string; cantidad: number; unidad: string }>();
  const unidadSalida: 'g' | 'ml' = raiz.unidadFinal ?? 'g';

  const pesoRefRaiz = pesoFinalReferencia(raiz, materiasPorId);
  let factorRaiz = 1;
  if (cantidadRaiz !== undefined) {
    const unidadDestino = unidadRaiz ?? unidadSalida;
    const conv = convertirCantidad(cantidadRaiz, unidadDestino, unidadSalida);
    if (conv === null) {
      bloqueantes.push(`No se puede escalar: la unidad «${unidadDestino}» no es convertible a «${unidadSalida}» sin densidad documentada.`);
    } else if (pesoRefRaiz <= 0) {
      bloqueantes.push('No se puede escalar: la receta no tiene un peso final de referencia mayor que cero.');
    } else {
      factorRaiz = conv / pesoRefRaiz;
    }
  }

  const visitando = new Set<string>();

  const recorrer = (receta: Receta, factor: number, ruta: string[]) => {
    if (visitando.has(receta.id)) {
      bloqueantes.push(`Referencia circular detectada al resolver «${receta.nombre}» (${[...ruta, receta.nombre].join(' → ')}).`);
      return;
    }
    visitando.add(receta.id);

    for (const ing of receta.ingredientes) {
      const materia = materiasPorId.get(ing.materiaPrimaId);
      detalle.push({
        materiaPrimaId: ing.materiaPrimaId,
        nombre: materia?.nombre ?? 'Ingrediente no disponible',
        cantidad: ing.cantidad * factor,
        unidad: ing.unidad,
        fraccionComestible: ing.fraccionComestible,
        factorRetencion: ing.factorRetencion,
        fuenteRetencion: ing.fuenteRetencion,
        ruta: [...ruta],
      });
    }

    for (const sub of receta.subrecetas ?? []) {
      const subreceta = recetasPorId.get(sub.recetaId);
      if (!subreceta) {
        bloqueantes.push(`Subreceta no encontrada en «${receta.nombre}»: la referencia ya no existe.`);
        continue;
      }
      const unidadSubSalida = subreceta.unidadFinal ?? 'g';
      const pesoRefSub = pesoFinalReferencia(subreceta, materiasPorId);
      if (pesoRefSub <= 0) {
        bloqueantes.push(`La subreceta «${subreceta.nombre}» no tiene peso final de referencia: no se puede escalar su cantidad.`);
        continue;
      }
      const cantidadEnSalidaSub = convertirCantidad(sub.cantidad * (sub.fraccionComestible ?? 1), sub.unidad, unidadSubSalida);
      if (cantidadEnSalidaSub === null) {
        bloqueantes.push(`La cantidad de la subreceta «${subreceta.nombre}» está en «${sub.unidad}» y su salida en «${unidadSubSalida}»: sin densidad documentada no se convierte.`);
        continue;
      }
      const factorSub = (cantidadEnSalidaSub / pesoRefSub) * factor;
      const acumulado = subrecetasUsadasMap.get(subreceta.id) ?? {
        recetaId: subreceta.id, nombre: subreceta.nombre, codigo: subreceta.codigo,
        cantidad: 0, unidad: unidadSubSalida,
      };
      acumulado.cantidad += cantidadEnSalidaSub * factor;
      subrecetasUsadasMap.set(subreceta.id, acumulado);
      recorrer(subreceta, factorSub, [...ruta, subreceta.nombre]);
    }

    visitando.delete(receta.id);
  };

  recorrer(raiz, factorRaiz, [raiz.nombre]);

  // Peso inicial: suma de ingredientes finales en la unidad de salida de la raíz.
  let pesoInicial = 0;
  const porMateria = new Map<string, { nombre: string; gramos: number; ruta: string[] }>();
  for (const d of detalle) {
    const materia = materiasPorId.get(d.materiaPrimaId);
    const unidad = d.unidad || materia?.unidad || unidadSalida;
    const conv = convertirCantidad(d.cantidad * (d.fraccionComestible ?? 1), unidad, unidadSalida);
    if (conv === null) {
      advertencias.push(`${d.nombre}: la cantidad en «${unidad}» no se puede expresar en «${unidadSalida}» sin densidad; no computa en el peso inicial.`);
      continue;
    }
    pesoInicial += conv;
    const acc = porMateria.get(d.materiaPrimaId) ?? { nombre: d.nombre, gramos: 0, ruta: d.ruta };
    acc.gramos += conv;
    porMateria.set(d.materiaPrimaId, acc);
  }

  const porcentajes = [...porMateria.entries()].map(([materiaPrimaId, v]) => ({
    materiaPrimaId,
    nombre: v.nombre,
    porcentaje: pesoInicial > 0 ? (v.gramos / pesoInicial) * 100 : 0,
    ruta: v.ruta,
  })).sort((a, b) => b.porcentaje - a.porcentaje);

  const ingredientes: IngredienteReceta[] = detalle.map(d => ({
    materiaPrimaId: d.materiaPrimaId,
    cantidad: d.cantidad,
    unidad: d.unidad,
    fraccionComestible: d.fraccionComestible,
    factorRetencion: d.factorRetencion,
    fuenteRetencion: d.fuenteRetencion,
  }));

  return {
    ingredientes, detalle, pesoInicial, unidadSalida, porcentajes,
    subrecetasUsadas: [...subrecetasUsadasMap.values()],
    advertencias, bloqueantes, completa: bloqueantes.length === 0,
  };
}

/* ------------------------------ Escalado ------------------------------ */

export interface RecetaEscalada {
  factor: number;
  pesoFinalObjetivo: number;
  unidadFinal: 'g' | 'ml';
  racionesObjetivo?: number;
  ingredientes: IngredienteReceta[];
  subrecetas: SubrecetaRef[];
  pesoInicial: number;
  pesoFinal: number;
  rendimiento?: number;
  mermasTotales: number;
  gramajeRacion?: number;
  resolucion: ResolucionReceta;
}

/**
 * Recalcula las cantidades de una receta para un peso final objetivo o para
 * un número de raciones objetivo (con el gramaje de ración de la receta).
 * Devuelve las cantidades escaladas de ingredientes y subrecetas, el peso
 * inicial, el rendimiento y las mermas resultantes.
 */
export function escalarReceta(
  receta: Receta,
  recetasPorId: Map<string, Receta>,
  materiasPorId: Map<string, MateriaPrima>,
  objetivo: { pesoFinal?: number; unidadFinal?: 'g' | 'ml'; raciones?: number },
): RecetaEscalada {
  const unidadFinal: 'g' | 'ml' = objetivo.unidadFinal ?? receta.unidadFinal ?? 'g';
  const pesoRef = pesoFinalReferencia(receta, materiasPorId);
  if (pesoRef <= 0) throw new Error('La receta no tiene un peso final de referencia mayor que cero: indica el peso final para poder escalarla.');

  let pesoObjetivo: number;
  if (objetivo.pesoFinal !== undefined) {
    if (!Number.isFinite(objetivo.pesoFinal) || objetivo.pesoFinal <= 0) throw new Error('Indica un peso final objetivo mayor que cero.');
    pesoObjetivo = objetivo.pesoFinal;
  } else if (objetivo.raciones !== undefined) {
    if (!Number.isFinite(objetivo.raciones) || objetivo.raciones <= 0) throw new Error('Indica un número de raciones mayor que cero.');
    if (!receta.pesoRacion || receta.pesoRacion <= 0) throw new Error('La receta no tiene gramaje de ración: indícalo para escalar por raciones.');
    pesoObjetivo = objetivo.raciones * receta.pesoRacion;
  } else {
    throw new Error('Indica un peso final objetivo o un número de raciones objetivo.');
  }

  const factor = pesoObjetivo / pesoRef;
  const resolucion = resolverReceta(receta, recetasPorId, materiasPorId, pesoObjetivo, unidadFinal);
  if (!resolucion.completa) throw new Error(resolucion.bloqueantes.join(' '));

  const ingredientes = receta.ingredientes.map(i => ({ ...i, cantidad: i.cantidad * factor }));
  const subrecetas = (receta.subrecetas ?? []).map(s => ({ ...s, cantidad: s.cantidad * factor }));
  const pesoInicial = resolucion.pesoInicial;
  const rendimiento = pesoInicial > 0 ? pesoObjetivo / pesoInicial : undefined;
  const mermasDeclaradas = receta.mermas
    ? (receta.mermas.preparacion ?? 0) + (receta.mermas.coccion ?? 0) + (receta.mermas.envasado ?? 0) + (receta.mermas.otras ?? 0)
    : 0;
  const mermasTotales = mermasDeclaradas * factor;

  return {
    factor,
    pesoFinalObjetivo: pesoObjetivo,
    unidadFinal,
    racionesObjetivo: objetivo.raciones,
    ingredientes,
    subrecetas,
    pesoInicial,
    pesoFinal: pesoObjetivo,
    rendimiento,
    mermasTotales,
    gramajeRacion: objetivo.raciones !== undefined ? receta.pesoRacion : undefined,
    resolucion,
  };
}

/* ------------------------------ Nutrición, coste y alérgenos recursivos ------------------------------ */

export interface ResultadoRecetaMaestra {
  resolucion: ResolucionReceta;
  nutricional: ResultadoNutricional;
  /** Coste estimado desde el precio unitario de las materias primas (undefined si falta algún precio). */
  coste?: { total: number; porRacion?: number; por100g?: number; detalle: { materiaPrimaId: string; nombre: string; cantidad: number; unidad: string; precioUnitario?: number; coste?: number }[] };
  /** Mapa de alérgenos derivado recursivamente de las materias primas finales. */
  alergenos: MapaAlergenos;
  /**
   * Detalle por grupo de alérgenos (módulo 24): estado agregado y qué
   * materias primas finales aportan cada estado, con fuente documental y
   * ruta de subrecetas. La ausencia solo se afirma si todas las materias
   * primas finales la declaran documentalmente.
   */
  alergenosDetalle: DetalleGrupoAlergeno[];
  /** Peso inicial bruto en la unidad de salida. */
  pesoInicial: number;
  unidadSalida: 'g' | 'ml';
  /** Rendimiento = peso final / peso inicial. */
  rendimiento?: number;
  /** Mermas totales declaradas (en la unidad de salida). */
  mermasTotales: number;
  /** Porcentaje de merma sobre el peso inicial. */
  porcentajeMerma?: number;
  advertencias: string[];
  bloqueantes: string[];
  completa: boolean;
}

/**
 * Calcula nutrición, coste y alérgenos de una receta maestra resolviendo
 * recursivamente sus subrecetas hasta las materias primas finales. La
 * información nutricional, económica y de alérgenos NO se duplica en la
 * receta padre: se deriva siempre de las materias primas.
 */
export function calcularRecetaMaestra(
  receta: Receta,
  recetasPorId: Map<string, Receta>,
  materiasPorId: Map<string, MateriaPrima>,
  params?: ParametrosElaboracion,
): ResultadoRecetaMaestra {
  const resolucion = resolverReceta(receta, recetasPorId, materiasPorId);
  const parametros: ParametrosElaboracion = { ...receta, ...params };
  const nutricional = calcularNutricionReceta(resolucion.ingredientes, materiasPorId, parametros);

  const advertencias = [...resolucion.advertencias, ...nutricional.advertencias];
  const bloqueantes = [...resolucion.bloqueantes, ...nutricional.bloqueantes];

  // Coste: precio unitario de cada materia prima final (sin duplicar en la padre).
  let costeTotal = 0;
  let costeCompleto = resolucion.detalle.length > 0;
  const detalleCoste = resolucion.detalle.map(d => {
    const materia = materiasPorId.get(d.materiaPrimaId);
    const precio = materia?.precioUnitario;
    if (precio === undefined) {
      costeCompleto = false;
      advertencias.push(`${d.nombre}: sin precio unitario registrado; el coste queda incompleto.`);
      return { materiaPrimaId: d.materiaPrimaId, nombre: d.nombre, cantidad: d.cantidad, unidad: d.unidad, precioUnitario: undefined, coste: undefined };
    }
    const coste = d.cantidad * precio;
    costeTotal += coste;
    return { materiaPrimaId: d.materiaPrimaId, nombre: d.nombre, cantidad: d.cantidad, unidad: d.unidad, precioUnitario: precio, coste };
  });
  const coste = costeCompleto
    ? {
        total: costeTotal,
        porRacion: receta.raciones && receta.raciones > 0 ? costeTotal / receta.raciones : undefined,
        por100g: nutricional.unidadFinal === 'g' && nutricional.pesoFinal > 0 ? (costeTotal / nutricional.pesoFinal) * 100 : undefined,
        detalle: detalleCoste,
      }
    : undefined;

  // Alérgenos: herencia automática recursiva desde las materias primas
  // finales (módulo 24), con detalle por grupo, fuentes y rutas. La ausencia
  // solo se afirma si todas las materias primas finales la declaran
  // documentalmente; cualquier grupo sin declarar queda como desconocido.
  const { mapa: alergenos, detalle: alergenosDetalle } = agregarAlergenosReceta(
    resolucion.detalle.map(d => ({
      materiaPrimaId: d.materiaPrimaId,
      nombre: d.nombre,
      ruta: d.ruta,
      materia: materiasPorId.get(d.materiaPrimaId),
    })),
  );

  const pesoInicial = resolucion.pesoInicial;
  const rendimiento = pesoInicial > 0 && nutricional.pesoFinal > 0 ? nutricional.pesoFinal / pesoInicial : undefined;
  const mermasTotales = receta.mermas
    ? (receta.mermas.preparacion ?? 0) + (receta.mermas.coccion ?? 0) + (receta.mermas.envasado ?? 0) + (receta.mermas.otras ?? 0)
    : 0;
  const porcentajeMerma = pesoInicial > 0 && mermasTotales > 0 ? (mermasTotales / pesoInicial) * 100 : undefined;

  return {
    resolucion, nutricional, coste, alergenos, alergenosDetalle,
    pesoInicial, unidadSalida: resolucion.unidadSalida,
    rendimiento, mermasTotales, porcentajeMerma,
    advertencias, bloqueantes, completa: bloqueantes.length === 0,
  };
}

/* ------------------------------ Validación ------------------------------ */

function validarDatosReceta(datos: DatosRecetaMaestra, recetas: Receta[], recetaId?: string): DatosRecetaMaestra {
  if (!datos.nombre?.trim()) throw new Error('Indica la denominación de la receta.');
  const ingredientes = datos.ingredientes ?? [];
  const subrecetas = datos.subrecetas ?? [];
  if (!ingredientes.length && !subrecetas.length) throw new Error('Añade al menos un ingrediente o una subreceta.');
  for (const ing of ingredientes) {
    if (!ing.materiaPrimaId) throw new Error('Selecciona la materia prima de cada ingrediente.');
    if (!Number.isFinite(ing.cantidad) || ing.cantidad <= 0) throw new Error('La cantidad de cada ingrediente debe ser positiva.');
    if (ing.fraccionComestible !== undefined && (ing.fraccionComestible <= 0 || ing.fraccionComestible > 1)) {
      throw new Error('La parte comestible debe estar entre 0 y 1 (1 = todo comestible).');
    }
    if (ing.factorRetencion !== undefined && (ing.factorRetencion < 0 || ing.factorRetencion > 1)) {
      throw new Error('El factor de retención debe estar entre 0 y 1.');
    }
  }
  for (const sub of subrecetas) {
    if (!sub.recetaId) throw new Error('Selecciona la subreceta de cada referencia.');
    if (!Number.isFinite(sub.cantidad) || sub.cantidad <= 0) throw new Error('La cantidad de cada subreceta debe ser positiva.');
    if (!sub.unidad?.trim()) throw new Error('Indica la unidad de cada subreceta.');
    if (sub.fraccionComestible !== undefined && (sub.fraccionComestible <= 0 || sub.fraccionComestible > 1)) {
      throw new Error('La parte comestible de la subreceta debe estar entre 0 y 1.');
    }
    if (sub.factorRetencion !== undefined && (sub.factorRetencion < 0 || sub.factorRetencion > 1)) {
      throw new Error('El factor de retención de la subreceta debe estar entre 0 y 1.');
    }
    if (!recetas.some(r => r.id === sub.recetaId)) throw new Error('Una de las subrecetas seleccionadas ya no existe.');
  }
  // Referencias circulares: bloqueadas siempre.
  const idPropio = recetaId ?? '__nueva__';
  const ciclo = detectarCiclo(recetas, idPropio, subrecetas);
  if (ciclo) {
    throw new Error(`Referencia circular bloqueada: ${ciclo.join(' → ')}. Una receta no puede contenerse a sí misma, ni directa ni indirectamente.`);
  }
  const numeros: Array<[number | undefined, string]> = [
    [datos.pesoFinal, 'Peso final'], [datos.pesoInicial, 'Peso inicial'], [datos.pesoRacion, 'Gramaje de la ración'],
    [datos.pesoUnidad, 'Peso por unidad'], [datos.pesoEnvaseGramos, 'Peso del envase'],
    [datos.perdidaAguaGramos, 'Pérdida de agua'], [datos.gananciaAguaGramos, 'Ganancia de agua'],
    [datos.densidadFinalGml, 'Densidad final'], [datos.energiaDeclaradaKcal, 'Energía declarada (kcal)'],
    [datos.energiaDeclaradaKj, 'Energía declarada (kJ)'], [datos.tiempoMinutos, 'Tiempo de elaboración'],
    [datos.temperaturaCelsius, 'Temperatura de elaboración'], [datos.vidaUtilDias, 'Vida útil'],
  ];
  for (const [valor, etiqueta] of numeros) {
    if (valor !== undefined && (!Number.isFinite(valor) || valor < 0)) throw new Error(`${etiqueta}: introduce un número igual o mayor que cero.`);
  }
  if (datos.raciones !== undefined && (!Number.isFinite(datos.raciones) || datos.raciones <= 0)) {
    throw new Error('El número de raciones debe ser mayor que cero.');
  }
  if (datos.mermas) {
    for (const [clave, etiqueta] of [['preparacion', 'Merma en preparación'], ['coccion', 'Merma en cocción'], ['envasado', 'Merma en envasado'], ['otras', 'Otras mermas']] as const) {
      const valor = datos.mermas[clave];
      if (valor !== undefined && (!Number.isFinite(valor) || valor < 0)) throw new Error(`${etiqueta}: introduce un número igual o mayor que cero.`);
    }
  }
  if (datos.fotografia && datos.fotografia.datos.length > 7_000_000) {
    throw new Error('La fotografía no puede superar aproximadamente 5 MB.');
  }
  // Ficha técnica manual (módulo 26): los criterios microbiológicos solo se
  // conservan con fuente documental; nunca se inventan límites ni resultados.
  if (datos.fichaTecnicaManual?.criteriosMicrobiologicos?.trim() && !datos.fichaTecnicaManual.fuenteMicrobiologica?.trim()) {
    throw new Error('Los criterios microbiológicos exigen indicar la fuente documental que los respalda. Si no dispones de ella, deja el campo en blanco.');
  }
  // Escandallo económico (módulo 23): importes no negativos y métodos válidos.
  if (datos.economia) {
    const eco = datos.economia;
    const metodosValidos = ['lote', 'ultimo', 'medio', 'ficha'];
    if (eco.metodoPrecio !== undefined && !metodosValidos.includes(eco.metodoPrecio)) {
      throw new Error('El método de precio del escandallo no es válido.');
    }
    for (const [materiaId, metodo] of Object.entries(eco.metodosPorMateria ?? {})) {
      if (!metodosValidos.includes(metodo)) throw new Error(`El método de precio de la materia prima ${materiaId} no es válido.`);
    }
    const importes: Array<[number | undefined, string]> = [
      [eco.manoObra, 'Mano de obra'], [eco.costeEnergetico, 'Coste energético'], [eco.costeEnvases, 'Coste de envases'],
      [eco.otrosDirectos, 'Otros costes directos'], [eco.otrosIndirectos, 'Otros costes indirectos'],
      [eco.precioVentaSinIva, 'Precio de venta sin IVA'],
    ];
    for (const [valor, etiqueta] of importes) {
      if (valor !== undefined && (!Number.isFinite(valor) || valor < 0)) throw new Error(`${etiqueta}: introduce un importe igual o mayor que cero.`);
    }
    if (eco.ivaPorcentaje !== undefined && (!Number.isFinite(eco.ivaPorcentaje) || eco.ivaPorcentaje < 0 || eco.ivaPorcentaje > 100)) {
      throw new Error('El tipo de IVA debe estar entre el 0 % y el 100 %.');
    }
    if (eco.unidadesVendibles !== undefined && (!Number.isFinite(eco.unidadesVendibles) || eco.unidadesVendibles <= 0)) {
      throw new Error('El número de unidades vendibles debe ser mayor que cero.');
    }
  }
  return {
    ...datos,
    nombre: datos.nombre.trim(),
    categoria: datos.categoria?.trim() || undefined,
    ingredientes,
    subrecetas,
  };
}

/** Copia de la receta sin el historial (para guardar en una versión). */
function snapshotDe(receta: Receta): Omit<Receta, 'historial'> {
  const { historial: _h, ...resto } = receta;
  return JSON.parse(JSON.stringify(resto)) as Omit<Receta, 'historial'>;
}

/* ------------------------------ Servicio ------------------------------ */

export class RecetaService {
  private async empresaId(): Promise<string> {
    const id = await getCurrentEmpresaId();
    if (!id) throw new Error('Crea o selecciona una empresa en Empresas y establecimientos.');
    return id;
  }

  /** Materias primas del ámbito actual (para resolver ingredientes). */
  async materias(): Promise<MateriaPrima[]> {
    return materiaPrimaService.getAll();
  }

  /** Lista las recetas maestras de la empresa actual (con migración del módulo 21). */
  async listarRecetas(): Promise<Receta[]> {
    const empresaId = await this.empresaId();
    return leerRecetas(empresaId);
  }

  /**
   * Crea o actualiza una receta maestra. Al guardar se conserva una nueva
   * versión con la composición exacta (historial), se actualiza la fecha de
   * revisión y se bloquean las referencias circulares.
   */
  async guardarReceta(datos: DatosRecetaMaestra, id?: string, meta?: { responsable?: string; motivo?: string }): Promise<Receta> {
    const empresaId = await this.empresaId();
    const recetas = await leerRecetas(empresaId);
    const anterior = id ? recetas.find(r => r.id === id) : undefined;
    if (id && !anterior) throw new Error('No se encontró la receta.');
    const validados = validarDatosReceta(datos, recetas, id);
    // La edición rápida (Nutrición) no incluye subrecetas: se conservan las existentes.
    if (datos.subrecetas === undefined && anterior) validados.subrecetas = anterior.subrecetas ?? [];
    // La edición rápida tampoco incluye la economía: se conserva la existente.
    if (datos.economia === undefined && anterior) validados.economia = anterior.economia;
    const ahora = new Date().toISOString();

    const version = anterior ? anterior.version + 1 : 1;
    const fechaRevision = ahora.slice(0, 10);
    const receta: Receta = {
      ...anterior, ...validados, empresaId,
      id: anterior?.id ?? crypto.randomUUID(),
      codigo: anterior?.codigo || siguienteCodigo(recetas),
      version,
      fechaRevision,
      historial: anterior?.historial ?? [],
      createdAt: anterior?.createdAt ?? ahora, updatedAt: ahora,
    };
    const entradaHistorial: VersionReceta = {
      version,
      fechaRevision,
      guardadaEn: ahora,
      responsable: meta?.responsable?.trim() || undefined,
      motivo: meta?.motivo?.trim() || (anterior ? 'Modificación de la receta' : 'Alta de la receta'),
      snapshot: snapshotDe(receta),
    };
    receta.historial = [...(anterior?.historial ?? []), entradaHistorial];

    const siguientes = anterior ? recetas.map(r => r.id === id ? receta : r) : [...recetas, receta];
    await guardarRecetas(empresaId, siguientes);
    await registrarAccion({
      empresaId, entidad: 'receta', entidadId: receta.id, accion: anterior ? 'update' : 'create',
      motivo: entradaHistorial.motivo, responsable: meta?.responsable,
      cambios: {
        nombre: { anterior: anterior?.nombre ?? null, posterior: receta.nombre },
        codigo: { anterior: anterior?.codigo ?? null, posterior: receta.codigo },
        version: { anterior: anterior?.version ?? null, posterior: version },
      },
    });
    return receta;
  }

  /** Archiva una receta (no se borra físicamente). Bloquea si otras recetas la usan como subreceta. */
  async eliminarReceta(id: string): Promise<boolean> {
    const empresaId = await this.empresaId();
    const recetas = await leerRecetas(empresaId);
    const receta = recetas.find(r => r.id === id);
    if (!receta) return false;
    const dependientes = recetas.filter(r => r.id !== id && (r.subrecetas ?? []).some(s => s.recetaId === id));
    if (dependientes.length) {
      throw new Error(`No se puede archivar «${receta.nombre}»: es subreceta de ${dependientes.map(d => `«${d.nombre}»`).join(', ')}. Retírala primero de esas recetas.`);
    }
    const siguientes = recetas.filter(r => r.id !== id);
    await guardarRecetas(empresaId, siguientes);
    await registrarAccion({
      empresaId, entidad: 'receta', entidadId: id, accion: 'delete',
      motivo: 'Receta archivada', cambios: { nombre: { anterior: receta.nombre, posterior: null } },
    });
    return true;
  }

  /** Valida definitivamente una receta: bloquea si falta información esencial. */
  async validarReceta(id: string, responsable: string): Promise<Receta> {
    if (!responsable.trim()) throw new Error('Indica el responsable de la validación.');
    const empresaId = await this.empresaId();
    const recetas = await leerRecetas(empresaId);
    const receta = recetas.find(r => r.id === id);
    if (!receta) throw new Error('No se encontró la receta.');
    const materias = await this.materias();
    const resultado = calcularRecetaMaestra(
      receta,
      new Map(recetas.map(r => [r.id, r])),
      new Map(materias.map(m => [m.id, m])),
    );
    if (!resultado.completa) {
      throw new Error(`No se puede validar definitivamente: ${resultado.bloqueantes.join(' ')}`);
    }
    const validada: Receta = {
      ...receta, validada: true, validadaPor: responsable.trim(),
      fechaValidacion: new Date().toISOString().slice(0, 10), updatedAt: new Date().toISOString(),
    };
    await guardarRecetas(empresaId, recetas.map(r => r.id === id ? validada : r));
    await registrarAccion({
      empresaId, entidad: 'receta', entidadId: id, accion: 'update',
      motivo: 'Validación definitiva de la receta maestra', responsable: responsable.trim(),
      cambios: { validada: { anterior: false, posterior: true } },
    });
    return validada;
  }

  /** Historial de versiones de una receta (composición exacta de cada una). */
  async historialReceta(id: string): Promise<VersionReceta[]> {
    const recetas = await this.listarRecetas();
    const receta = recetas.find(r => r.id === id);
    if (!receta) throw new Error('No se encontró la receta.');
    return [...receta.historial].sort((a, b) => b.version - a.version);
  }

  /** Recetas que usan la indicada como subreceta (dependencias inversas). */
  async dependientesDe(id: string): Promise<Receta[]> {
    const recetas = await this.listarRecetas();
    return recetas.filter(r => r.id !== id && (r.subrecetas ?? []).some(s => s.recetaId === id));
  }

  /** Elaboraciones del ámbito actual vinculadas a recetas maestras. */
  async elaboraciones(): Promise<Elaboracion[]> {
    const { empresa, incluye } = await ambitoInventario();
    if (!empresa) return [];
    const db = await getDB();
    const todas = await db.getAllFromIndex('elaboraciones', 'by-empresa', empresa.id);
    return todas.filter(e => !e.deletedAt && incluye(e)).sort((a, b) => b.fecha.localeCompare(a.fecha));
  }
}

export const recetaService = new RecetaService();
