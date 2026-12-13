/**
 * Valoración nutricional (módulo 21).
 *
 * Composición por 100 g o 100 ml de las materias primas, con procedencia
 * documentada (fuente, fecha, versión y responsable). Un valor ausente
 * (undefined) significa «desconocido / no disponible»; un 0 explícito solo
 * se guarda cuando la fuente lo declara. Nunca se inventan valores.
 *
 * Los cálculos internos se realizan con precisión completa; el redondeo
 * se aplica únicamente al presentar los resultados (formatearNutriente).
 */

export const NUTRIENTES = [
  ['energiaKj', 'Energía', 'kJ'], ['energiaKcal', 'Energía', 'kcal'],
  ['grasas', 'Grasas', 'g'], ['saturadas', 'Ácidos grasos saturados', 'g'],
  ['monoinsaturadas', 'Ácidos grasos monoinsaturados', 'g'], ['poliinsaturadas', 'Ácidos grasos poliinsaturados', 'g'],
  ['hidratos', 'Hidratos de carbono', 'g'], ['azucares', 'Azúcares', 'g'],
  ['polialcoholes', 'Polialcoholes', 'g'], ['almidon', 'Almidón', 'g'],
  ['fibra', 'Fibra alimentaria', 'g'], ['proteinas', 'Proteínas', 'g'],
  ['sal', 'Sal', 'g'], ['sodio', 'Sodio', 'mg'],
] as const;

export type Nutriente = typeof NUTRIENTES[number][0];

export const CLAVES_NUTRIENTES: Nutriente[] = NUTRIENTES.map(([clave]) => clave);

/** Procedencia admisible de los datos nutricionales. */
export type ProcedenciaNutricionalTipo =
  | 'ficha_tecnica_proveedor'
  | 'etiquetado_original'
  | 'analitico'
  | 'base_datos'
  | 'manual'
  | 'calculado';

export const PROCEDENCIAS_NUTRICIONALES: { valor: ProcedenciaNutricionalTipo; etiqueta: string }[] = [
  { valor: 'ficha_tecnica_proveedor', etiqueta: 'Ficha técnica del proveedor' },
  { valor: 'etiquetado_original', etiqueta: 'Etiquetado original' },
  { valor: 'analitico', etiqueta: 'Resultados analíticos' },
  { valor: 'base_datos', etiqueta: 'Base de datos de composición de alimentos' },
  { valor: 'manual', etiqueta: 'Introducción manual' },
  { valor: 'calculado', etiqueta: 'Valores calculados' },
];

export function etiquetaProcedencia(tipo?: ProcedenciaNutricionalTipo): string {
  return PROCEDENCIAS_NUTRICIONALES.find(p => p.valor === tipo)?.etiqueta ?? 'Sin especificar';
}

/** Procedencia documentada de una composición nutricional. */
export interface ProcedenciaNutricional {
  tipo?: ProcedenciaNutricionalTipo;
  detalle?: string; // documento, etiqueta, base de datos, informe analítico…
  fecha?: string; // ISO date de la fuente o de la revisión
  version?: string; // versión de la ficha técnica / base de datos
  responsable?: string; // responsable de la revisión
}

/** Vitaminas, minerales y otros componentes relevantes (nombre libre + cantidad + unidad). */
export interface ComponenteNutricional {
  nombre: string;
  cantidad: number;
  unidad: string;
}

export type ValoracionNutricional = {
  base: '100g' | '100ml';
  valores: Partial<Record<Nutriente, number>>;
  /** Detalle libre de la fuente (compatibilidad con registros anteriores). */
  fuente?: string;
  procedencia?: ProcedenciaNutricional;
  vitaminas?: ComponenteNutricional[];
  minerales?: ComponenteNutricional[];
  otrosComponentes?: ComponenteNutricional[];
  /** Densidad en g/ml: imprescindible para convertir entre gramos y mililitros. */
  densidadGml?: number;
  /** Peso de una unidad (g) cuando la unidad de la materia prima es «ud». */
  pesoUnidadGramos?: number;
  /** Volumen de una unidad (ml) cuando la unidad de la materia prima es «ud». */
  volumenUnidadMl?: number;
  /** Validación definitiva realizada (solo posible sin datos esenciales pendientes). */
  validada?: boolean;
  validadaPor?: string;
  fechaValidacion?: string;
};

const normalizarTexto = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();

export function normalizarComponentes(
  lista: ComponenteNutricional[] | undefined,
  etiqueta: string,
): ComponenteNutricional[] | undefined {
  if (!lista?.length) return undefined;
  const vistos = new Set<string>();
  const resultado: ComponenteNutricional[] = [];
  for (const item of lista) {
    const nombre = item.nombre?.trim();
    const unidad = item.unidad?.trim();
    if (!nombre && item.cantidad === undefined) continue;
    if (!nombre) throw new Error(`${etiqueta}: indica el nombre del componente.`);
    if (!Number.isFinite(item.cantidad) || item.cantidad < 0) {
      throw new Error(`${etiqueta} «${nombre}»: introduce una cantidad igual o mayor que cero.`);
    }
    if (!unidad) throw new Error(`${etiqueta} «${nombre}»: indica la unidad (mg, µg, g…).`);
    const clave = `${normalizarTexto(nombre)}|${normalizarTexto(unidad)}`;
    if (vistos.has(clave)) throw new Error(`${etiqueta}: componente duplicado «${nombre}» (${unidad}).`);
    vistos.add(clave);
    resultado.push({ nombre, cantidad: item.cantidad, unidad });
  }
  return resultado.length ? resultado : undefined;
}

function numeroOpcional(valor: number | undefined, etiqueta: string, maximo: number): number | undefined {
  if (valor === undefined) return undefined;
  if (!Number.isFinite(valor) || valor < 0) throw new Error(`${etiqueta}: introduce un número igual o mayor que cero.`);
  if (valor > maximo) throw new Error(`${etiqueta}: el valor supera el máximo plausible (${maximo}). Revisa la unidad.`);
  return valor;
}

export function normalizarNutricion(datos: ValoracionNutricional | undefined): ValoracionNutricional | undefined {
  if (!datos) return undefined;
  if (datos.base !== '100g' && datos.base !== '100ml') throw new Error('Selecciona una base nutricional válida (100 g o 100 ml).');
  const valores: ValoracionNutricional['valores'] = {};
  for (const [clave, etiqueta, unidad] of NUTRIENTES) {
    const valor = datos.valores[clave];
    if (valor === undefined) continue;
    if (!Number.isFinite(valor) || valor < 0) throw new Error(`${etiqueta} (${unidad}): introduce un número igual o mayor que cero.`);
    if (datos.base === '100g' && unidad === 'g' && valor > 100) {
      throw new Error(`${etiqueta} (${unidad}): el valor no puede superar el peso de referencia de 100 g.`);
    }
    if (clave === 'sodio' && valor > 100_000) throw new Error('Sodio (mg): el valor no es plausible. Revisa la unidad.');
    if (clave === 'energiaKj' && valor > 10_000) throw new Error('Energía (kJ): el valor no es plausible. Revisa la unidad.');
    if (clave === 'energiaKcal' && valor > 2_500) throw new Error('Energía (kcal): el valor no es plausible. Revisa la unidad.');
    valores[clave] = valor;
  }

  const densidadGml = numeroOpcional(datos.densidadGml, 'Densidad (g/ml)', 25);
  if (densidadGml === 0) throw new Error('Densidad (g/ml): debe ser mayor que cero.');
  const pesoUnidadGramos = numeroOpcional(datos.pesoUnidadGramos, 'Peso por unidad (g)', 1_000_000);
  const volumenUnidadMl = numeroOpcional(datos.volumenUnidadMl, 'Volumen por unidad (ml)', 1_000_000);

  const vitaminas = normalizarComponentes(datos.vitaminas, 'Vitaminas');
  const minerales = normalizarComponentes(datos.minerales, 'Minerales');
  const otrosComponentes = normalizarComponentes(datos.otrosComponentes, 'Otros componentes');

  let procedencia: ProcedenciaNutricional | undefined;
  if (datos.procedencia) {
    const p = datos.procedencia;
    if (p.tipo !== undefined && !PROCEDENCIAS_NUTRICIONALES.some(x => x.valor === p.tipo)) {
      throw new Error('Procedencia nutricional: selecciona un tipo válido.');
    }
    if (p.fecha && Number.isNaN(Date.parse(p.fecha))) throw new Error('Procedencia nutricional: la fecha no es válida.');
    procedencia = {
      tipo: p.tipo,
      detalle: p.detalle?.trim() || undefined,
      fecha: p.fecha?.trim() || undefined,
      version: p.version?.trim() || undefined,
      responsable: p.responsable?.trim() || undefined,
    };
    if (!procedencia.tipo && !procedencia.detalle && !procedencia.fecha && !procedencia.version && !procedencia.responsable) {
      procedencia = undefined;
    }
  }

  const fuente = procedencia?.detalle ?? datos.fuente?.trim() ?? undefined;
  if (fuente && procedencia) procedencia.detalle = fuente;
  else if (fuente && !procedencia) procedencia = { detalle: fuente };

  const hayDatos = Object.keys(valores).length > 0 || !!vitaminas || !!minerales || !!otrosComponentes || densidadGml !== undefined;
  if (!hayDatos) return undefined;

  return {
    base: datos.base,
    valores,
    fuente,
    procedencia,
    vitaminas,
    minerales,
    otrosComponentes,
    densidadGml,
    pesoUnidadGramos,
    volumenUnidadMl,
    validada: datos.validada || undefined,
    validadaPor: datos.validada ? datos.validadaPor?.trim() || undefined : undefined,
    fechaValidacion: datos.validada ? datos.fechaValidacion?.trim() || undefined : undefined,
  };
}

/**
 * Energía calculada con los factores de conversión del Anexo XIV del
 * Reglamento (UE) 1169/2011 (kJ/g y kcal/g): grasas 37/9, hidratos de
 * carbono (excepto polialcoholes) 17/4, polialcoholes 10/2,4, proteínas
 * 17/4, fibra 8/2. Devuelve null si faltan grasas, hidratos o proteínas.
 */
export function energiaDesdeMacros(
  valores: Partial<Record<Nutriente, number>>,
): { kj: number; kcal: number } | null {
  const { grasas, hidratos, proteinas, polialcoholes, fibra } = valores;
  if (grasas === undefined || hidratos === undefined || proteinas === undefined) return null;
  const polialcoholesVal = polialcoholes ?? 0;
  const hidratosExcluidos = Math.max(0, hidratos - polialcoholesVal);
  const kj = grasas * 37 + hidratosExcluidos * 17 + polialcoholesVal * 10 + proteinas * 17 + (fibra ?? 0) * 8;
  const kcal = grasas * 9 + hidratosExcluidos * 4 + polialcoholesVal * 2.4 + proteinas * 4 + (fibra ?? 0) * 2;
  return { kj, kcal };
}

export interface ValidacionComposicion {
  /** Impiden la validación definitiva (datos esenciales ausentes o incoherencias). */
  bloqueantes: string[];
  /** Avisos que conviene revisar, pero que no bloquean por sí solos. */
  advertencias: string[];
  completa: boolean;
}

/**
 * Validación automática de una composición nutricional: detecta valores
 * negativos, incoherencias (azúcares > hidratos, saturadas > grasas…),
 * duplicidades, diferencias relevantes entre la energía declarada y la
 * calculada, y datos esenciales ausentes. Nunca inventa valores: lo que
 * falta se señala como desconocido.
 */
export function validarComposicion(nutricion: ValoracionNutricional | undefined): ValidacionComposicion {
  const bloqueantes: string[] = [];
  const advertencias: string[] = [];
  if (!nutricion || (Object.keys(nutricion.valores).length === 0 && !nutricion.vitaminas?.length && !nutricion.minerales?.length)) {
    return { bloqueantes: ['Sin composición nutricional registrada.'], advertencias, completa: false };
  }
  const v = nutricion.valores;

  for (const [clave, etiqueta, unidad] of NUTRIENTES) {
    const valor = v[clave];
    if (valor === undefined) continue;
    if (!Number.isFinite(valor) || valor < 0) bloqueantes.push(`${etiqueta} (${unidad}): valor negativo o no válido.`);
    else if (nutricion.base === '100g' && unidad === 'g' && valor > 100) bloqueantes.push(`${etiqueta} (${unidad}): supera los 100 g de referencia.`);
  }

  // Datos esenciales para poder validar definitivamente.
  const energiaCalculable = energiaDesdeMacros(v);
  if (v.energiaKj === undefined && v.energiaKcal === undefined && !energiaCalculable) {
    bloqueantes.push('Falta el valor energético (kJ/kcal) y no puede calcularse desde los macronutrientes.');
  }
  if (v.grasas === undefined) bloqueantes.push('Faltan las grasas totales.');
  if (v.hidratos === undefined) bloqueantes.push('Faltan los hidratos de carbono.');
  if (v.proteinas === undefined) bloqueantes.push('Faltan las proteínas.');
  if (v.sal === undefined && v.sodio === undefined) bloqueantes.push('Faltan la sal y el sodio.');

  // Incoherencias entre nutrientes.
  if (v.azucares !== undefined && v.hidratos !== undefined && v.azucares > v.hidratos) {
    bloqueantes.push(`Los azúcares (${v.azucares} g) superan los hidratos de carbono (${v.hidratos} g).`);
  }
  if (v.saturadas !== undefined && v.grasas !== undefined && v.saturadas > v.grasas) {
    bloqueantes.push(`Los ácidos grasos saturados (${v.saturadas} g) superan las grasas totales (${v.grasas} g).`);
  }
  if (v.monoinsaturadas !== undefined && v.grasas !== undefined && v.monoinsaturadas > v.grasas) {
    bloqueantes.push(`Los ácidos grasos monoinsaturados (${v.monoinsaturadas} g) superan las grasas totales (${v.grasas} g).`);
  }
  if (v.poliinsaturadas !== undefined && v.grasas !== undefined && v.poliinsaturadas > v.grasas) {
    bloqueantes.push(`Los ácidos grasos poliinsaturados (${v.poliinsaturadas} g) superan las grasas totales (${v.grasas} g).`);
  }
  const fracciones = [v.saturadas, v.monoinsaturadas, v.poliinsaturadas].filter((x): x is number => x !== undefined);
  if (v.grasas !== undefined && fracciones.length === 3 && fracciones.reduce((s, x) => s + x, 0) > v.grasas + 0.05) {
    bloqueantes.push('La suma de ácidos grasos saturados, monoinsaturados y poliinsaturados supera las grasas totales.');
  } else if (v.grasas !== undefined && fracciones.length > 0 && v.grasas > 0 && fracciones.reduce((s, x) => s + x, 0) < v.grasas - 0.05) {
    advertencias.push('Las fracciones de ácidos grasos declaradas no suman el total de grasas (puede deberse a fracciones no declaradas).');
  }
  if (v.polialcoholes !== undefined && v.hidratos !== undefined && v.polialcoholes > v.hidratos) {
    bloqueantes.push(`Los polialcoholes (${v.polialcoholes} g) superan los hidratos de carbono (${v.hidratos} g).`);
  }
  if (v.almidon !== undefined && v.hidratos !== undefined && v.almidon > v.hidratos) {
    bloqueantes.push(`El almidón (${v.almidon} g) supera los hidratos de carbono (${v.hidratos} g).`);
  }
  const sumaHidratos = [v.azucares, v.almidon, v.polialcoholes].filter((x): x is number => x !== undefined);
  if (v.hidratos !== undefined && sumaHidratos.length === 3 && sumaHidratos.reduce((s, x) => s + x, 0) > v.hidratos + 0.05) {
    advertencias.push('La suma de azúcares, almidón y polialcoholes supera los hidratos de carbono declarados.');
  }

  // Energía declarada frente a calculada (Anexo XIV) y coherencia kJ/kcal.
  if (v.energiaKj !== undefined && v.energiaKcal !== undefined && v.energiaKcal > 0) {
    const esperado = v.energiaKcal * 4.184;
    if (Math.abs(v.energiaKj - esperado) / esperado > 0.05) {
      advertencias.push('La energía declarada en kJ no coincide con la declarada en kcal (factor 4,184).');
    }
  }
  if (energiaCalculable) {
    const declaradaKcal = v.energiaKcal ?? (v.energiaKj !== undefined ? v.energiaKj / 4.184 : undefined);
    if (declaradaKcal !== undefined && declaradaKcal > 0 && Math.abs(energiaCalculable.kcal - declaradaKcal) / declaradaKcal > 0.2) {
      advertencias.push(`La energía declarada (${Math.round(declaradaKcal)} kcal) difiere más de un 20 % de la calculada desde los macronutrientes (${Math.round(energiaCalculable.kcal)} kcal).`);
    }
  }

  // Sal y sodio: la sal se calcula desde el sodio con el factor 2,5.
  if (v.sal !== undefined && v.sodio !== undefined) {
    const salEsperada = (v.sodio / 1000) * 2.5;
    const referencia = Math.max(v.sal, salEsperada);
    if (referencia > 0 && Math.abs(v.sal - salEsperada) / referencia > 0.2) {
      advertencias.push('La sal declarada no coincide con el sodio declarado (sal = sodio × 2,5).');
    }
  }

  // Duplicidades en vitaminas, minerales y otros componentes.
  for (const [lista, etiqueta] of [[nutricion.vitaminas, 'Vitaminas'], [nutricion.minerales, 'Minerales'], [nutricion.otrosComponentes, 'Otros componentes']] as const) {
    if (!lista) continue;
    const vistos = new Set<string>();
    for (const c of lista) {
      const clave = `${normalizarTexto(c.nombre)}|${normalizarTexto(c.unidad)}`;
      if (vistos.has(clave)) bloqueantes.push(`${etiqueta}: componente duplicado «${c.nombre}» (${c.unidad}).`);
      vistos.add(clave);
      if (!Number.isFinite(c.cantidad) || c.cantidad < 0) bloqueantes.push(`${etiqueta} «${c.nombre}»: cantidad negativa o no válida.`);
    }
  }

  if (nutricion.densidadGml !== undefined && !(nutricion.densidadGml > 0)) {
    bloqueantes.push('La densidad debe ser mayor que cero para poder convertir entre gramos y mililitros.');
  }

  return { bloqueantes, advertencias, completa: bloqueantes.length === 0 };
}

export type EstadoNutricional = 'sin_datos' | 'incompleta' | 'completa';

/** Estado resumido de la composición de una materia prima. */
export function estadoNutricional(nutricion: ValoracionNutricional | undefined): EstadoNutricional {
  if (!nutricion || Object.keys(nutricion.valores).length === 0) return 'sin_datos';
  return validarComposicion(nutricion).completa ? 'completa' : 'incompleta';
}

/**
 * Redondeo únicamente para presentar resultados (los cálculos internos
 * conservan precisión completa): energía y sodio sin decimales; el resto,
 * un decimal.
 */
export function formatearNutriente(clave: Nutriente, valor: number): string {
  const decimales = clave === 'energiaKj' || clave === 'energiaKcal' || clave === 'sodio' ? 0 : 1;
  return new Intl.NumberFormat('es-ES', { maximumFractionDigits: decimales, minimumFractionDigits: 0 }).format(valor);
}

/** Valor redondeado para exportación (presentación), sin perder el 0 declarado. */
export function redondearNutriente(clave: Nutriente, valor: number): number {
  const decimales = clave === 'energiaKj' || clave === 'energiaKcal' || clave === 'sodio' ? 0 : 1;
  const factor = 10 ** decimales;
  return Math.round(valor * factor) / factor;
}
