import { getDB } from '@/db/connection';
import type { Elaboracion, MateriaPrima, ProductoTerminado } from '@/db/schema';
import {
  CLAVES_NUTRIENTES, energiaDesdeMacros, estadoNutricional, normalizarNutricion,
  validarComposicion,
} from '@/lib/nutricion';
import type {
  ComponenteNutricional, Nutriente, ProcedenciaNutricional, ValoracionNutricional,
} from '@/lib/nutricion';
import { ambitoInventario, getCurrentEmpresaId } from './empresaHelper';
import { materiaPrimaService } from './materiaPrimaService';
import { registrarAccion } from './auditoriaService';

/**
 * Valoración nutricional (módulo 21): composición de materias primas con
 * procedencia, importación CSV/Excel, motor de cálculo de recetas y
 * elaboraciones, y validaciones que bloquean la validación definitiva
 * cuando faltan datos esenciales. Todo local (IndexedDB), sin servicios
 * externos. Nunca se inventan valores ausentes.
 */

export {
  CLAVES_NUTRIENTES, energiaDesdeMacros, estadoNutricional, normalizarNutricion, validarComposicion,
};
export type {
  ComponenteNutricional, Nutriente, ProcedenciaNutricional, ValoracionNutricional,
};

/* ------------------------------ Recetas ------------------------------ */

/** Ingrediente de una receta (sin lote: la receta es la fórmula; el lote se elige al elaborar). */
export interface IngredienteReceta {
  materiaPrimaId: string;
  /** Cantidad bruta en la unidad de la materia prima (kg, L, ud…). */
  cantidad: number;
  unidad: string;
  /** Parte comestible (0–1) cuando difiere de 1 (huesos, piel, cáscara…). */
  fraccionComestible?: number;
  /** Factor de retención nutricional documentado (0–1); 1 = sin retención aplicada. */
  factorRetencion?: number;
  /** Fuente del factor de retención (documentada). */
  fuenteRetencion?: string;
}

/** Parámetros de elaboración de una receta. */
export interface ParametrosElaboracion {
  /** Peso final real del producto elaborado (g o ml según unidadFinal). */
  pesoFinal?: number;
  unidadFinal?: 'g' | 'ml';
  /** Densidad del producto final (g/ml) para expresar por 100 ml. */
  densidadFinalGml?: number;
  /** Pérdida de agua durante la elaboración (g). */
  perdidaAguaGramos?: number;
  /** Ganancia de agua durante la elaboración (g). */
  gananciaAguaGramos?: number;
  /** Número de raciones. */
  raciones?: number;
  /** Peso de una ración (g o ml según unidadFinal). */
  pesoRacion?: number;
  /** Peso de una unidad/envase (g o ml según unidadFinal). */
  pesoUnidad?: number;
  /** Peso del envase (g) — informativo, no forma parte del contenido. */
  pesoEnvaseGramos?: number;
  /** Energía declarada del producto final (para comparar con la calculada). */
  energiaDeclaradaKcal?: number;
  energiaDeclaradaKj?: number;
}

export interface Receta extends ParametrosElaboracion {
  id: string;
  empresaId: string;
  nombre: string;
  descripcion?: string;
  ingredientes: IngredienteReceta[];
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

export type DatosReceta = Omit<Receta, 'id' | 'empresaId' | 'createdAt' | 'updatedAt' | 'deletedAt'>;

/* ------------------------------ Motor de cálculo ------------------------------ */

export interface ResultadoIngrediente {
  materiaPrimaId: string;
  nombre: string;
  cantidadBruta: number;
  unidad: string;
  /** Cantidad neta comestible expresada en la base de la composición (g o ml). */
  cantidadBase: number;
  base: '100g' | '100ml';
  /** Aporte de cada nutriente (precisión completa, sin redondear). */
  aporte: Partial<Record<Nutriente, number>>;
  vitaminas: ComponenteNutricional[];
  minerales: ComponenteNutricional[];
  otrosComponentes: ComponenteNutricional[];
  /** Nutrientes desconocidos de este ingrediente (nunca se inventan). */
  desconocidos: Nutriente[];
  sinComposicion: boolean;
  advertencias: string[];
}

export interface ResultadoNutricional {
  /** Totales de la elaboración completa (precisión completa). */
  totales: Partial<Record<Nutriente, number>>;
  vitaminas: ComponenteNutricional[];
  minerales: ComponenteNutricional[];
  otrosComponentes: ComponenteNutricional[];
  /** Nutrientes que faltan en algún ingrediente: el total es parcial. */
  desconocidos: Nutriente[];
  ingredientes: ResultadoIngrediente[];
  /** Peso neto comestible total de los ingredientes (g). */
  pesoNetoGramos: number;
  /** Peso final real (g o ml según unidadFinal); si no se indica, el neto. */
  pesoFinal: number;
  unidadFinal: 'g' | 'ml';
  /** Rendimiento = peso final / peso neto (cuando el peso final es en g). */
  rendimiento?: number;
  por100g?: Partial<Record<Nutriente, number>>;
  por100ml?: Partial<Record<Nutriente, number>>;
  porRacion?: Partial<Record<Nutriente, number>>;
  porUnidad?: Partial<Record<Nutriente, number>>;
  porEnvase?: Partial<Record<Nutriente, number>>;
  /** Energía calculada desde los macronutrientes totales (Anexo XIV). */
  energiaCalculada?: { kj: number; kcal: number };
  advertencias: string[];
  bloqueantes: string[];
  completa: boolean;
}

const normalizarUnidad = (u: string) => u.trim().toLowerCase().replace(/\s+/g, '');

/** Factor para pasar una cantidad a gramos (o a ml) según la unidad declarada. */
function factorAMasa(unidad: string): { factor: number; tipo: 'masa' | 'volumen' } | null {
  const u = normalizarUnidad(unidad);
  const masa: Record<string, number> = { g: 1, gr: 1, gramos: 1, kg: 1000, mg: 0.001 };
  if (u in masa) return { factor: masa[u], tipo: 'masa' };
  const volumen: Record<string, number> = { ml: 1, cl: 10, l: 1000, litro: 1000, litros: 1000 };
  if (u in volumen) return { factor: volumen[u], tipo: 'volumen' };
  return null;
}

function sumarComponentes(destino: ComponenteNutricional[], origen: ComponenteNutricional[] | undefined, factor: number) {
  for (const c of origen ?? []) {
    const existente = destino.find(x => x.nombre === c.nombre && x.unidad === c.unidad);
    if (existente) existente.cantidad += c.cantidad * factor;
    else destino.push({ nombre: c.nombre, cantidad: c.cantidad * factor, unidad: c.unidad });
  }
}

/**
 * Convierte la cantidad de un ingrediente a la base de su composición
 * (100 g o 100 ml). Sin densidad documentada NO se convierte entre gramos
 * y mililitros: se devuelve null y se genera una advertencia.
 */
function cantidadEnBase(
  ing: IngredienteReceta,
  materia: MateriaPrima,
  advertencias: string[],
): { cantidadBase: number; base: '100g' | '100ml' } | null {
  const nutricion = materia.nutricion;
  if (!nutricion) return null;
  const base = nutricion.base;
  const comestible = ing.fraccionComestible ?? 1;
  const cantidad = ing.cantidad * comestible;
  const unidad = ing.unidad || materia.unidad;

  if (normalizarUnidad(unidad) === 'ud' || normalizarUnidad(unidad) === 'unidad' || normalizarUnidad(unidad) === 'unidades') {
    if (base === '100g' && nutricion.pesoUnidadGramos) return { cantidadBase: cantidad * nutricion.pesoUnidadGramos, base };
    if (base === '100ml' && nutricion.volumenUnidadMl) return { cantidadBase: cantidad * nutricion.volumenUnidadMl, base };
    if (base === '100g' && nutricion.volumenUnidadMl && nutricion.densidadGml) {
      return { cantidadBase: cantidad * nutricion.volumenUnidadMl * nutricion.densidadGml, base };
    }
    if (base === '100ml' && nutricion.pesoUnidadGramos && nutricion.densidadGml) {
      return { cantidadBase: (cantidad * nutricion.pesoUnidadGramos) / nutricion.densidadGml, base };
    }
    advertencias.push(`${materia.nombre}: la cantidad está en unidades y no consta el peso/volumen por unidad; no se puede calcular su aporte.`);
    return null;
  }

  const conversion = factorAMasa(unidad);
  if (!conversion) {
    advertencias.push(`${materia.nombre}: unidad «${unidad}» no reconocida para el cálculo nutricional.`);
    return null;
  }
  const enGramos = conversion.tipo === 'masa' ? cantidad * conversion.factor : null;
  const enMl = conversion.tipo === 'volumen' ? cantidad * conversion.factor : null;

  if (base === '100g') {
    if (enGramos !== null) return { cantidadBase: enGramos, base };
    if (nutricion.densidadGml) return { cantidadBase: enMl! * nutricion.densidadGml, base };
    advertencias.push(`${materia.nombre}: la composición está por 100 g y la cantidad en volumen; sin densidad documentada no se convierte.`);
    return null;
  }
  // base 100ml
  if (enMl !== null) return { cantidadBase: enMl, base };
  if (nutricion.densidadGml) return { cantidadBase: enGramos! / nutricion.densidadGml, base };
  advertencias.push(`${materia.nombre}: la composición está por 100 ml y la cantidad en peso; sin densidad documentada no se convierte.`);
  return null;
}

/**
 * Motor de cálculo nutricional: suma los aportes de cada ingrediente
 * (cantidad × parte comestible × factor de retención documentado),
 * aplica pérdidas/ganancias de agua y el peso final real, y expresa el
 * resultado por 100 g, por 100 ml (solo con densidad válida), por ración,
 * por unidad, por envase y por elaboración completa. Los cálculos
 * internos conservan precisión completa; el redondeo es solo de
 * presentación. Los nutrientes desconocidos nunca se inventan: se
 * listan como desconocidos y el total queda marcado como parcial.
 */
export function calcularNutricionReceta(
  ingredientes: IngredienteReceta[],
  materiasPorId: Map<string, MateriaPrima>,
  params: ParametrosElaboracion = {},
): ResultadoNutricional {
  const advertencias: string[] = [];
  const bloqueantes: string[] = [];
  const totales: Partial<Record<Nutriente, number>> = {};
  const desconocidosSet = new Set<Nutriente>();
  const vitaminas: ComponenteNutricional[] = [];
  const minerales: ComponenteNutricional[] = [];
  const otrosComponentes: ComponenteNutricional[] = [];
  const resultados: ResultadoIngrediente[] = [];
  let pesoNetoGramos = 0;

  for (const ing of ingredientes) {
    const materia = materiasPorId.get(ing.materiaPrimaId);
    const nombre = materia?.nombre ?? 'Ingrediente no disponible';
    const aporte: Partial<Record<Nutriente, number>> = {};
    const desconocidos: Nutriente[] = [];
    const advIng: string[] = [];
    let cantidadBase = 0;
    let base: '100g' | '100ml' = materia?.nutricion?.base ?? '100g';
    let sinComposicion = false;
    const vitIng: ComponenteNutricional[] = [];
    const minIng: ComponenteNutricional[] = [];
    const otrosIng: ComponenteNutricional[] = [];

    if (!materia) {
      bloqueantes.push(`${nombre}: materia prima no encontrada.`);
      sinComposicion = true;
    } else if (!materia.nutricion || Object.keys(materia.nutricion.valores).length === 0) {
      sinComposicion = true;
      advIng.push(`${nombre}: sin composición nutricional registrada.`);
      for (const clave of CLAVES_NUTRIENTES) desconocidos.push(clave);
    } else {
      const conversion = cantidadEnBase(ing, materia, advIng);
      if (!conversion) {
        for (const clave of CLAVES_NUTRIENTES) desconocidos.push(clave);
      } else {
        cantidadBase = conversion.cantidadBase;
        base = conversion.base;
        const factorBase = cantidadBase / 100;
        const retencion = ing.factorRetencion ?? 1;
        if (ing.factorRetencion !== undefined && (ing.factorRetencion < 0 || ing.factorRetencion > 1)) {
          advIng.push(`${nombre}: el factor de retención debe estar entre 0 y 1.`);
        }
        if (ing.factorRetencion !== undefined && ing.factorRetencion !== 1 && !ing.fuenteRetencion?.trim()) {
          advIng.push(`${nombre}: el factor de retención no está documentado (indica su fuente).`);
        }
        for (const clave of CLAVES_NUTRIENTES) {
          const valor = materia.nutricion.valores[clave];
          if (valor === undefined) { desconocidos.push(clave); continue; }
          aporte[clave] = valor * factorBase * retencion;
        }
        sumarComponentes(vitIng, materia.nutricion.vitaminas, factorBase * retencion);
        sumarComponentes(minIng, materia.nutricion.minerales, factorBase * retencion);
        sumarComponentes(otrosIng, materia.nutricion.otrosComponentes, factorBase * retencion);
        sumarComponentes(vitaminas, vitIng, 1);
        sumarComponentes(minerales, minIng, 1);
        sumarComponentes(otrosComponentes, otrosIng, 1);
        // Peso neto en gramos para el rendimiento (solo si la base es 100 g
        // o hay densidad para convertir el volumen a gramos).
        if (base === '100g') pesoNetoGramos += cantidadBase;
        else if (materia.nutricion.densidadGml) pesoNetoGramos += cantidadBase * materia.nutricion.densidadGml;
      }
    }

    for (const clave of CLAVES_NUTRIENTES) {
      if (aporte[clave] !== undefined) totales[clave] = (totales[clave] ?? 0) + aporte[clave]!;
      if (desconocidos.includes(clave)) desconocidosSet.add(clave);
    }
    advertencias.push(...advIng);
    resultados.push({
      materiaPrimaId: ing.materiaPrimaId, nombre, cantidadBruta: ing.cantidad, unidad: ing.unidad,
      cantidadBase, base, aporte,
      vitaminas: vitIng, minerales: minIng, otrosComponentes: otrosIng,
      desconocidos, sinComposicion, advertencias: advIng,
    });
  }

  // Sal desde sodio (factor 2,5) solo cuando la sal no se ha sumado directamente.
  if (totales.sal === undefined && totales.sodio !== undefined) {
    totales.sal = (totales.sodio / 1000) * 2.5;
  }

  // Energía: se conserva la declarada sumada; si falta, se calcula (Anexo XIV).
  const energiaCalculada = energiaDesdeMacros(totales) ?? undefined;
  if (totales.energiaKcal === undefined && energiaCalculada) totales.energiaKcal = energiaCalculada.kcal;
  if (totales.energiaKj === undefined && energiaCalculada) totales.energiaKj = energiaCalculada.kj;
  if (params.energiaDeclaradaKcal !== undefined && totales.energiaKcal !== undefined && totales.energiaKcal > 0) {
    const dif = Math.abs(params.energiaDeclaradaKcal - totales.energiaKcal) / totales.energiaKcal;
    if (dif > 0.2) advertencias.push(`La energía declarada del producto (${params.energiaDeclaradaKcal} kcal) difiere más de un 20 % de la calculada (${Math.round(totales.energiaKcal)} kcal).`);
  }

  // Peso final real: el indicado, o el neto ajustado por agua.
  const unidadFinal = params.unidadFinal ?? 'g';
  let pesoFinal = params.pesoFinal ?? pesoNetoGramos;
  if (params.pesoFinal === undefined) {
    pesoFinal = pesoNetoGramos - (params.perdidaAguaGramos ?? 0) + (params.gananciaAguaGramos ?? 0);
  }
  if (pesoFinal <= 0) bloqueantes.push('El peso final real debe ser mayor que cero para expresar los resultados por 100 g/ml.');
  const rendimiento = unidadFinal === 'g' && pesoNetoGramos > 0 && pesoFinal > 0 ? pesoFinal / pesoNetoGramos : undefined;

  const escalar = (factor: number): Partial<Record<Nutriente, number>> => {
    const salida: Partial<Record<Nutriente, number>> = {};
    for (const clave of CLAVES_NUTRIENTES) {
      if (totales[clave] !== undefined) salida[clave] = totales[clave]! * factor;
    }
    return salida;
  };

  const por100g = unidadFinal === 'g' && pesoFinal > 0 ? escalar(100 / pesoFinal) : undefined;
  let por100ml: Partial<Record<Nutriente, number>> | undefined;
  if (params.densidadFinalGml && params.densidadFinalGml > 0 && por100g) {
    por100ml = escalar(100 / (pesoFinal * params.densidadFinalGml));
  } else if (unidadFinal === 'ml' && pesoFinal > 0) {
    por100ml = escalar(100 / pesoFinal);
  }

  const porRacion = params.pesoRacion && params.pesoRacion > 0 && pesoFinal > 0
    ? escalar(params.pesoRacion / pesoFinal) : undefined;
  const porUnidad = params.pesoUnidad && params.pesoUnidad > 0 && pesoFinal > 0
    ? escalar(params.pesoUnidad / pesoFinal) : undefined;
  const porEnvase = params.raciones && params.raciones > 0 && pesoFinal > 0
    ? escalar(1) : undefined;

  if (desconocidosSet.size > 0) {
    bloqueantes.push(`Información nutricional incompleta: faltan ${desconocidosSet.size} nutriente(s) en algún ingrediente. El resultado es parcial y no puede validarse definitivamente.`);
  }
  if (resultados.some(r => r.sinComposicion)) {
    bloqueantes.push('Hay ingredientes sin composición nutricional: la receta no puede validarse definitivamente.');
  }

  return {
    totales, vitaminas, minerales, otrosComponentes,
    desconocidos: [...desconocidosSet],
    ingredientes: resultados,
    pesoNetoGramos, pesoFinal, unidadFinal, rendimiento,
    por100g, por100ml, porRacion, porUnidad, porEnvase,
    energiaCalculada, advertencias, bloqueantes,
    completa: bloqueantes.length === 0,
  };
}

/** Calcula la nutrición de una elaboración ya registrada (desde sus ingredientes y lotes). */
export function calcularNutricionElaboracion(
  elaboracion: Elaboracion,
  materiasPorId: Map<string, MateriaPrima>,
  params: ParametrosElaboracion = {},
): ResultadoNutricional {
  const ingredientes: IngredienteReceta[] = elaboracion.ingredientes.map(i => ({
    materiaPrimaId: i.materiaPrimaId, cantidad: i.cantidad, unidad: i.unidad,
  }));
  return calcularNutricionReceta(ingredientes, materiasPorId, params);
}

/* ------------------------------ Persistencia de recetas ------------------------------ */

const CLAVE_RECETAS = 'recetas_nutricionales';

async function leerRecetas(empresaId: string): Promise<Receta[]> {
  const db = await getDB();
  const todas = await db.getAllFromIndex('configuracion', 'by-empresa-clave', [empresaId, CLAVE_RECETAS]);
  const registro = todas.find(r => !r.deletedAt);
  if (!registro) return [];
  try {
    const parsed = JSON.parse(registro.valor) as Receta[];
    return Array.isArray(parsed) ? parsed.filter(r => !r.deletedAt) : [];
  } catch { return []; }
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
    descripcion: 'Recetas y productos elaborados (módulo 21)',
    createdAt: previo?.createdAt ?? ahora, updatedAt: ahora,
  };
  await db.put('configuracion', registro);
}

function validarReceta(datos: DatosReceta): DatosReceta {
  if (!datos.nombre?.trim()) throw new Error('Indica el nombre de la receta o producto elaborado.');
  if (!datos.ingredientes?.length) throw new Error('Añade al menos un ingrediente a la receta.');
  for (const ing of datos.ingredientes) {
    if (!ing.materiaPrimaId) throw new Error('Selecciona la materia prima de cada ingrediente.');
    if (!Number.isFinite(ing.cantidad) || ing.cantidad <= 0) throw new Error('La cantidad de cada ingrediente debe ser positiva.');
    if (ing.fraccionComestible !== undefined && (ing.fraccionComestible <= 0 || ing.fraccionComestible > 1)) {
      throw new Error('La parte comestible debe estar entre 0 y 1 (1 = todo comestible).');
    }
    if (ing.factorRetencion !== undefined && (ing.factorRetencion < 0 || ing.factorRetencion > 1)) {
      throw new Error('El factor de retención debe estar entre 0 y 1.');
    }
  }
  const numeros: Array<[number | undefined, string]> = [
    [datos.pesoFinal, 'Peso final'], [datos.pesoRacion, 'Peso de la ración'], [datos.pesoUnidad, 'Peso por unidad'],
    [datos.pesoEnvaseGramos, 'Peso del envase'], [datos.perdidaAguaGramos, 'Pérdida de agua'], [datos.gananciaAguaGramos, 'Ganancia de agua'],
    [datos.densidadFinalGml, 'Densidad final'], [datos.energiaDeclaradaKcal, 'Energía declarada (kcal)'], [datos.energiaDeclaradaKj, 'Energía declarada (kJ)'],
  ];
  for (const [valor, etiqueta] of numeros) {
    if (valor !== undefined && (!Number.isFinite(valor) || valor < 0)) throw new Error(`${etiqueta}: introduce un número igual o mayor que cero.`);
  }
  if (datos.raciones !== undefined && (!Number.isFinite(datos.raciones) || datos.raciones <= 0)) {
    throw new Error('El número de raciones debe ser mayor que cero.');
  }
  return { ...datos, nombre: datos.nombre.trim() };
}

export class NutricionService {
  private async empresaId(): Promise<string> {
    const id = await getCurrentEmpresaId();
    if (!id) throw new Error('Crea o selecciona una empresa en Empresas y establecimientos.');
    return id;
  }

  /** Materias primas del ámbito actual con su composición (para el motor de cálculo). */
  async materias(): Promise<MateriaPrima[]> {
    return materiaPrimaService.getAll();
  }

  /** Guarda (crea o actualiza) la composición nutricional de una materia prima. */
  async guardarComposicion(materiaPrimaId: string, nutricion: ValoracionNutricional | undefined): Promise<MateriaPrima> {
    const empresaId = await this.empresaId();
    const db = await getDB();
    const materia = await db.get('materiasPrimas', materiaPrimaId);
    if (!materia || materia.deletedAt || materia.empresaId !== empresaId) throw new Error('No se encontró la materia prima en esta empresa.');
    const normalizada = normalizarNutricion(nutricion);
    const anterior = materia.nutricion;
    const actualizada: MateriaPrima = { ...materia, nutricion: normalizada, updatedAt: new Date().toISOString() };
    await db.put('materiasPrimas', actualizada);
    await registrarAccion({
      empresaId, entidad: 'materiaPrima', entidadId: materiaPrimaId, accion: 'update',
      motivo: 'Actualización de la composición nutricional',
      responsable: normalizada?.procedencia?.responsable,
      cambios: { nutricion: { anterior: anterior ?? null, posterior: normalizada ?? null } },
    });
    return actualizada;
  }

  /** Marca la composición como validada solo si no hay bloqueantes. */
  async validarComposicionMateria(materiaPrimaId: string, responsable: string): Promise<MateriaPrima> {
    if (!responsable.trim()) throw new Error('Indica el responsable de la validación nutricional.');
    const empresaId = await this.empresaId();
    const db = await getDB();
    const materia = await db.get('materiasPrimas', materiaPrimaId);
    if (!materia || materia.deletedAt || materia.empresaId !== empresaId) throw new Error('No se encontró la materia prima en esta empresa.');
    const validacion = validarComposicion(materia.nutricion);
    if (!validacion.completa) {
      throw new Error(`No se puede validar definitivamente: ${validacion.bloqueantes.join(' ')}`);
    }
    const nutricion = normalizarNutricion({
      ...materia.nutricion!,
      validada: true, validadaPor: responsable.trim(), fechaValidacion: new Date().toISOString().slice(0, 10),
    });
    const actualizada: MateriaPrima = { ...materia, nutricion, updatedAt: new Date().toISOString() };
    await db.put('materiasPrimas', actualizada);
    await registrarAccion({
      empresaId, entidad: 'materiaPrima', entidadId: materiaPrimaId, accion: 'update',
      motivo: 'Validación definitiva de la composición nutricional',
      responsable: responsable.trim(),
      cambios: { 'nutricion.validada': { anterior: false, posterior: true } },
    });
    return actualizada;
  }

  /** Lista las recetas de la empresa actual. */
  async listarRecetas(): Promise<Receta[]> {
    const empresaId = await this.empresaId();
    return leerRecetas(empresaId);
  }

  /** Crea o actualiza una receta. */
  async guardarReceta(datos: DatosReceta, id?: string): Promise<Receta> {
    const empresaId = await this.empresaId();
    const validados = validarReceta(datos);
    const recetas = await leerRecetas(empresaId);
    const ahora = new Date().toISOString();
    const anterior = id ? recetas.find(r => r.id === id) : undefined;
    if (id && !anterior) throw new Error('No se encontró la receta.');
    const receta: Receta = {
      ...anterior, ...validados, empresaId,
      id: anterior?.id ?? crypto.randomUUID(),
      createdAt: anterior?.createdAt ?? ahora, updatedAt: ahora,
    };
    const siguientes = anterior ? recetas.map(r => r.id === id ? receta : r) : [...recetas, receta];
    await guardarRecetas(empresaId, siguientes);
    await registrarAccion({
      empresaId, entidad: 'receta', entidadId: receta.id, accion: anterior ? 'update' : 'create',
      motivo: anterior ? 'Modificación de receta' : 'Alta de receta',
      cambios: { nombre: { anterior: anterior?.nombre ?? null, posterior: receta.nombre } },
    });
    return receta;
  }

  /** Archiva una receta (no se borra físicamente). */
  async eliminarReceta(id: string): Promise<boolean> {
    const empresaId = await this.empresaId();
    const recetas = await leerRecetas(empresaId);
    const receta = recetas.find(r => r.id === id);
    if (!receta) return false;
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
    if (!responsable.trim()) throw new Error('Indica el responsable de la validación nutricional.');
    const empresaId = await this.empresaId();
    const recetas = await leerRecetas(empresaId);
    const receta = recetas.find(r => r.id === id);
    if (!receta) throw new Error('No se encontró la receta.');
    const materias = await this.materias();
    const resultado = calcularNutricionReceta(receta.ingredientes, new Map(materias.map(m => [m.id, m])), receta);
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
      motivo: 'Validación definitiva de la receta', responsable: responsable.trim(),
      cambios: { validada: { anterior: false, posterior: true } },
    });
    return validada;
  }

  /** Elaboraciones del ámbito actual (para calcular su nutrición). */
  async elaboraciones(): Promise<Elaboracion[]> {
    const { empresa, incluye } = await ambitoInventario();
    if (!empresa) return [];
    const db = await getDB();
    const todas = await db.getAllFromIndex('elaboraciones', 'by-empresa', empresa.id);
    return todas.filter(e => !e.deletedAt && incluye(e)).sort((a, b) => b.fecha.localeCompare(a.fecha));
  }

  /** Productos terminados del ámbito actual. */
  async productosTerminados(): Promise<ProductoTerminado[]> {
    const { empresa, incluye } = await ambitoInventario();
    if (!empresa) return [];
    const db = await getDB();
    const todos = await db.getAllFromIndex('productosTerminados', 'by-empresa', empresa.id);
    return todos.filter(p => !p.deletedAt && incluye(p)).sort((a, b) => b.fechaElaboracion.localeCompare(a.fechaElaboracion));
  }

  /** Resumen de cobertura nutricional del catálogo. */
  async resumenCobertura(): Promise<{
    total: number; completas: number; incompletas: number; sinDatos: number;
    validadas: number;
  }> {
    const materias = await this.materias();
    let completas = 0, incompletas = 0, sinDatos = 0, validadas = 0;
    for (const m of materias) {
      const estado = estadoNutricional(m.nutricion);
      if (estado === 'completa') completas++;
      else if (estado === 'incompleta') incompletas++;
      else sinDatos++;
      if (m.nutricion?.validada) validadas++;
    }
    return { total: materias.length, completas, incompletas, sinDatos, validadas };
  }
}

export const nutricionService = new NutricionService();
