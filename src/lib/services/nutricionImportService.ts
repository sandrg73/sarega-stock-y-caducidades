import ExcelJS from 'exceljs';
import type { MateriaPrima } from '@/db/schema';
import {
  CLAVES_NUTRIENTES, normalizarNutricion, validarComposicion,
} from '@/lib/nutricion';
import type {
  ComponenteNutricional, Nutriente, ProcedenciaNutricionalTipo, ValoracionNutricional,
} from '@/lib/nutricion';
import { nutricionService } from './nutricionService';

/**
 * Importación de composiciones nutricionales desde CSV y Excel (módulo 21).
 *
 * Cada fila se identifica por código interno (MP-…), EAN o nombre exacto de
 * la materia prima. Las celdas vacías significan «desconocido» (nunca se
 * inventan valores); un 0 solo se importa si la celda contiene 0. La
 * importación muestra primero una vista previa con errores y advertencias
 * y solo aplica las filas válidas tras confirmación expresa.
 */

export interface FilaImportacionNutricional {
  numero: number;
  materiaPrimaId?: string;
  materiaPrimaNombre?: string;
  identificacion: string;
  nutricion?: ValoracionNutricional;
  errores: string[];
  advertencias: string[];
  duplicada: boolean;
}

export interface VistaPreviaImportacion {
  filas: FilaImportacionNutricional[];
  validas: number;
  conErrores: number;
  duplicadas: number;
  nombreArchivo: string;
}

const ALIAS: Record<string, string> = {
  codigo: 'codigo', 'codigo interno': 'codigo', 'cod': 'codigo', 'mp': 'codigo',
  ean: 'ean', 'codigo de barras': 'ean',
  nombre: 'nombre', denominacion: 'nombre', producto: 'nombre', 'materia prima': 'nombre',
  base: 'base', 'base de referencia': 'base',
  energiakj: 'energiaKj', energia_kj: 'energiaKj', kj: 'energiaKj', 'energia (kj)': 'energiaKj',
  energiakcal: 'energiaKcal', energia_kcal: 'energiaKcal', kcal: 'energiaKcal', 'energia (kcal)': 'energiaKcal',
  grasas: 'grasas', grasa: 'grasas', 'grasas totales': 'grasas', 'grasas (g)': 'grasas',
  saturadas: 'saturadas', 'acidos grasos saturados': 'saturadas', 'grasas saturadas': 'saturadas',
  monoinsaturadas: 'monoinsaturadas', 'acidos grasos monoinsaturados': 'monoinsaturadas',
  poliinsaturadas: 'poliinsaturadas', 'acidos grasos poliinsaturados': 'poliinsaturadas',
  hidratos: 'hidratos', 'hidratos de carbono': 'hidratos', carbohidratos: 'hidratos',
  azucares: 'azucares', azucar: 'azucares', azucares_totales: 'azucares',
  polialcoholes: 'polialcoholes',
  almidon: 'almidon',
  fibra: 'fibra', 'fibra alimentaria': 'fibra',
  proteinas: 'proteinas', proteina: 'proteinas',
  sal: 'sal',
  sodio: 'sodio',
  densidad: 'densidad', 'densidad (g/ml)': 'densidad',
  pesounidad: 'pesoUnidad', 'peso por unidad': 'pesoUnidad', 'peso unidad (g)': 'pesoUnidad',
  volumenunidad: 'volumenUnidad', 'volumen por unidad': 'volumenUnidad', 'volumen unidad (ml)': 'volumenUnidad',
  procedencia: 'procedencia', 'tipo de procedencia': 'procedencia', origen: 'procedencia',
  fuente: 'fuente', detalle: 'fuente', documento: 'fuente',
  fecha: 'fecha', fechafuente: 'fecha', 'fecha de la fuente': 'fecha',
  version: 'version',
  responsable: 'responsable', revisado: 'responsable', 'responsable de revision': 'responsable',
  vitaminas: 'vitaminas',
  minerales: 'minerales',
  otros: 'otros', 'otros componentes': 'otros',
};

const normalizarCabecera = (s: string) =>
  s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim().replace(/\s+/g, ' ');

function claveCabecera(cabecera: string): string | undefined {
  const limpia = normalizarCabecera(cabecera);
  if (ALIAS[limpia]) return ALIAS[limpia];
  const sinEspacios = limpia.replace(/[\s_()]/g, '');
  return ALIAS[sinEspacios];
}

function parsearNumero(texto: string): number | undefined {
  const limpio = texto.trim().replace(/\s/g, '').replace(',', '.');
  if (!limpio) return undefined;
  const n = Number(limpio);
  return Number.isFinite(n) ? n : undefined;
}

function parsearComponentes(texto: string): ComponenteNutricional[] | undefined {
  const partes = texto.split(';').map(p => p.trim()).filter(Boolean);
  if (!partes.length) return undefined;
  const resultado: ComponenteNutricional[] = [];
  for (const parte of partes) {
    const m = parte.match(/^(.+?)\s*[:=]\s*([0-9]+(?:[.,][0-9]+)?)\s*([^\s:;]+)$/);
    if (!m) continue;
    resultado.push({ nombre: m[1].trim(), cantidad: Number(m[2].replace(',', '.')), unidad: m[3].trim() });
  }
  return resultado.length ? resultado : undefined;
}

const PROCEDENCIA_POR_TEXTO: Record<string, ProcedenciaNutricionalTipo> = {
  fichatecnicaproveedor: 'ficha_tecnica_proveedor',
  ficha_tecnica: 'ficha_tecnica_proveedor',
  fichatecnica: 'ficha_tecnica_proveedor',
  etiquetado: 'etiquetado_original',
  etiquetadooriginal: 'etiquetado_original',
  analitico: 'analitico',
  analiticos: 'analitico',
  basededatos: 'base_datos',
  manual: 'manual',
  calculado: 'calculado',
  calculados: 'calculado',
};

function parsearProcedencia(texto: string): ProcedenciaNutricionalTipo | undefined {
  const clave = normalizarCabecera(texto).replace(/[\s_()]/g, '');
  return PROCEDENCIA_POR_TEXTO[clave];
}

function dividirCSV(texto: string): string[][] {
  const filas: string[][] = [];
  let fila: string[] = [];
  let celda = '';
  let entreComillas = false;
  const separador = texto.includes(';') && !texto.includes(',') ? ';' : ',';
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (entreComillas) {
      if (c === '"') {
        if (texto[i + 1] === '"') { celda += '"'; i++; }
        else entreComillas = false;
      } else celda += c;
    } else if (c === '"') entreComillas = true;
    else if (c === separador) { fila.push(celda); celda = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i++;
      fila.push(celda); celda = '';
      if (fila.some(x => x.trim() !== '')) filas.push(fila);
      fila = [];
    } else celda += c;
  }
  fila.push(celda);
  if (fila.some(x => x.trim() !== '')) filas.push(fila);
  return filas;
}

async function leerFilas(archivo: File): Promise<string[][]> {
  const nombre = archivo.name.toLowerCase();
  if (nombre.endsWith('.xlsx') || nombre.endsWith('.xls')) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await archivo.arrayBuffer());
    const hoja = workbook.worksheets[0];
    if (!hoja) throw new Error('El archivo Excel no contiene hojas.');
    const filas: string[][] = [];
    hoja.eachRow(row => {
      const valores = (row.values as unknown[]).slice(1).map(v => {
        if (v === null || v === undefined) return '';
        if (typeof v === 'object') {
          const obj = v as { text?: string; result?: unknown; richText?: { text: string }[] };
          if (typeof obj.text === 'string') return obj.text;
          if (Array.isArray(obj.richText)) return obj.richText.map(r => r.text).join('');
          if (obj.result !== undefined) return String(obj.result);
          return '';
        }
        return String(v);
      });
      if (valores.some(x => x.trim() !== '')) filas.push(valores);
    });
    return filas;
  }
  const texto = await archivo.text();
  return dividirCSV(texto.replace(/^\uFEFF/, ''));
}

function identificarMateria(
  fila: Record<string, string>,
  materias: MateriaPrima[],
): { materia?: MateriaPrima; identificacion: string } {
  const codigo = fila.codigo?.trim();
  const ean = fila.ean?.trim();
  const nombre = fila.nombre?.trim();
  if (codigo) {
    const m = materias.find(x => x.codigo?.toUpperCase() === codigo.toUpperCase());
    return { materia: m, identificacion: `Código ${codigo}` };
  }
  if (ean) {
    const m = materias.find(x => x.ean === ean);
    return { materia: m, identificacion: `EAN ${ean}` };
  }
  if (nombre) {
    const m = materias.find(x => x.nombre.toLowerCase() === nombre.toLowerCase());
    return { materia: m, identificacion: nombre };
  }
  return { identificacion: 'Sin identificación' };
}

/** Lee el archivo y construye la vista previa (sin modificar ningún dato). */
export async function previsualizarImportacionNutricional(archivo: File): Promise<VistaPreviaImportacion> {
  if (archivo.size > 10 * 1024 * 1024) throw new Error('El archivo no puede superar 10 MB.');
  const filasCrudas = await leerFilas(archivo);
  if (filasCrudas.length < 2) throw new Error('El archivo debe contener una cabecera y al menos una fila de datos.');
  const cabeceras = filasCrudas[0].map(claveCabecera);
  if (!cabeceras.some(c => c === 'codigo' || c === 'ean' || c === 'nombre')) {
    throw new Error('El archivo debe incluir una columna de identificación: código interno, EAN o nombre de la materia prima.');
  }
  const materias = await nutricionService.materias();
  const vistos = new Set<string>();
  const filas: FilaImportacionNutricional[] = [];

  for (let i = 1; i < filasCrudas.length; i++) {
    const registro: Record<string, string> = {};
    cabeceras.forEach((clave, idx) => {
      if (clave) registro[clave] = filasCrudas[i][idx] ?? '';
    });
    const { materia, identificacion } = identificarMateria(registro, materias);
    const errores: string[] = [];
    const advertencias: string[] = [];
    let duplicada = false;
    if (materia) {
      if (vistos.has(materia.id)) { duplicada = true; errores.push('Materia prima duplicada en el archivo: solo se aplicará la primera fila.'); }
      vistos.add(materia.id);
    } else {
      errores.push(`No se encontró ninguna materia prima con ${identificacion}.`);
    }

    const valores: Partial<Record<Nutriente, number>> = {};
    for (const clave of CLAVES_NUTRIENTES) {
      const texto = registro[clave]?.trim();
      if (!texto) continue; // vacío = desconocido (nunca se inventa)
      const numero = parsearNumero(texto);
      if (numero === undefined) errores.push(`Valor no numérico en «${clave}»: ${texto}.`);
      else valores[clave] = numero;
    }

    const baseTexto = registro.base?.trim().toLowerCase();
    const base: '100g' | '100ml' = baseTexto && (baseTexto.includes('ml')) ? '100ml' : '100g';
    const procedenciaTipo = registro.procedencia ? parsearProcedencia(registro.procedencia) : undefined;
    if (registro.procedencia && !procedenciaTipo) {
      advertencias.push(`Procedencia «${registro.procedencia}» no reconocida: se guardará como detalle de la fuente.`);
    }
    const fechaTexto = registro.fecha?.trim();
    let fecha: string | undefined;
    if (fechaTexto) {
      const d = new Date(fechaTexto);
      if (Number.isNaN(d.getTime())) errores.push(`Fecha no válida: ${fechaTexto}.`);
      else fecha = d.toISOString().slice(0, 10);
    }

    let nutricion: ValoracionNutricional | undefined;
    try {
      nutricion = normalizarNutricion({
        base,
        valores,
        fuente: registro.fuente?.trim() || undefined,
        procedencia: {
          tipo: procedenciaTipo,
          detalle: registro.fuente?.trim() || undefined,
          fecha,
          version: registro.version?.trim() || undefined,
          responsable: registro.responsable?.trim() || undefined,
        },
        vitaminas: registro.vitaminas ? parsearComponentes(registro.vitaminas) : undefined,
        minerales: registro.minerales ? parsearComponentes(registro.minerales) : undefined,
        otrosComponentes: registro.otros ? parsearComponentes(registro.otros) : undefined,
        densidadGml: registro.densidad ? parsearNumero(registro.densidad) : undefined,
        pesoUnidadGramos: registro.pesoUnidad ? parsearNumero(registro.pesoUnidad) : undefined,
        volumenUnidadMl: registro.volumenUnidad ? parsearNumero(registro.volumenUnidad) : undefined,
      });
    } catch (e) {
      errores.push(e instanceof Error ? e.message : 'Composición no válida.');
    }
    if (nutricion && !errores.length) {
      const validacion = validarComposicion(nutricion);
      advertencias.push(...validacion.advertencias);
      if (validacion.bloqueantes.length) {
        advertencias.push(`Incompleta: ${validacion.bloqueantes.join(' ')}`);
      }
    }
    if (!nutricion && !errores.length) errores.push('La fila no contiene valores nutricionales.');

    filas.push({
      numero: i + 1,
      materiaPrimaId: materia?.id,
      materiaPrimaNombre: materia?.nombre,
      identificacion,
      nutricion,
      errores,
      advertencias,
      duplicada,
    });
  }

  return {
    filas,
    validas: filas.filter(f => !f.errores.length && f.nutricion).length,
    conErrores: filas.filter(f => f.errores.length).length,
    duplicadas: filas.filter(f => f.duplicada).length,
    nombreArchivo: archivo.name,
  };
}

/** Aplica las filas válidas de la vista previa (tras confirmación expresa). */
export async function aplicarImportacionNutricional(
  vista: VistaPreviaImportacion,
): Promise<{ aplicadas: number; omitidas: number }> {
  let aplicadas = 0;
  let omitidas = 0;
  for (const fila of vista.filas) {
    if (!fila.materiaPrimaId || !fila.nutricion || fila.errores.length) { omitidas++; continue; }
    await nutricionService.guardarComposicion(fila.materiaPrimaId, fila.nutricion);
    aplicadas++;
  }
  return { aplicadas, omitidas };
}

/** Plantilla CSV descargable con las cabeceras admitidas. */
export function plantillaCSV(): string {
  const cabeceras = [
    'codigo', 'ean', 'nombre', 'base',
    'energiaKj', 'energiaKcal', 'grasas', 'saturadas', 'monoinsaturadas', 'poliinsaturadas',
    'hidratos', 'azucares', 'polialcoholes', 'almidon', 'fibra', 'proteinas', 'sal', 'sodio',
    'densidad', 'pesoUnidad', 'volumenUnidad',
    'procedencia', 'fuente', 'fecha', 'version', 'responsable',
    'vitaminas', 'minerales', 'otros',
  ];
  const ejemplo = [
    'MP-0001', '', 'Ejemplo de materia prima', '100g',
    '1500', '360', '12', '4', '5', '2', '45', '10', '0', '30', '3', '8', '0,5', '200',
    '', '', '',
    'ficha_tecnica_proveedor', 'Ficha técnica del proveedor (ejemplo)', '2026-01-15', 'Rev. 3', 'Responsable de calidad',
    'Vitamina C: 12 mg', 'Calcio: 120 mg', '',
  ];
  return [cabeceras.join(','), ejemplo.join(',')].join('\n');
}
