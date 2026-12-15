import ExcelJS from 'exceljs';
import type { MateriaPrima, Proveedor } from '@/db/schema';
import { materiaPrimaService, suministra, type DatosMateriaPrima } from './materiaPrimaService';

/**
 * Importación de materias primas desde Excel/CSV.
 *
 * Cada fila se identifica por código interno (MP-…), EAN o nombre exacto.
 * Si la materia prima ya existe, se actualizan SOLO los campos con valor en
 * el archivo: las celdas vacías conservan el valor actual (nunca se borra
 * nada por accidente). Si no existe, se crea una nueva con los campos
 * indicados (denominación, categoría y unidad son obligatorios).
 * La importación muestra primero una vista previa y solo aplica las filas
 * válidas tras confirmación expresa.
 */

export interface FilaImportacionMateria {
  numero: number;
  /** Materia existente localizada (undefined = se creará una nueva). */
  materiaPrimaId?: string;
  materiaPrimaNombre?: string;
  identificacion: string;
  accion: 'crear' | 'actualizar' | 'error';
  /** Campos que se rellenarán/actualizarán (etiquetas legibles). */
  campos: string[];
  errores: string[];
  advertencias: string[];
  /** Datos ya fusionados con la ficha existente, listos para guardar. */
  datos?: DatosMateriaPrima;
}

export interface VistaPreviaImportacionMaterias {
  filas: FilaImportacionMateria[];
  aCrear: number;
  aActualizar: number;
  conErrores: number;
  nombreArchivo: string;
}

type CampoTexto = 'nombre' | 'categoria' | 'unidad' | 'ean' | 'marca' | 'descripcion' | 'formatoComercial' | 'condicionesConservacion' | 'notas';
type CampoNumero = 'pesoNetoGramos' | 'precioUnitario' | 'iva' | 'stockMinimo' | 'stockMaximo' | 'temperaturaConservacion' | 'vidaUtilDias' | 'vidaUtilTrasAperturaDias' | 'diasAlertaCaducidad';

const ETIQUETAS: Record<string, string> = {
  nombre: 'Denominación', categoria: 'Categoría', unidad: 'Unidad', ean: 'EAN', marca: 'Marca',
  descripcion: 'Descripción', formatoComercial: 'Formato comercial', condicionesConservacion: 'Conservación',
  notas: 'Observaciones', pesoNetoGramos: 'Peso neto (g)', precioUnitario: 'Precio unitario', iva: 'IVA (%)',
  stockMinimo: 'Stock mínimo', stockMaximo: 'Stock máximo', temperaturaConservacion: 'Temperatura (°C)',
  vidaUtilDias: 'Vida útil (días)', vidaUtilTrasAperturaDias: 'Vida útil tras apertura (días)',
  diasAlertaCaducidad: 'Días de alerta', tipoFecha: 'Tipo de fecha', alergenos: 'Alérgenos', trazas: 'Trazas',
  proveedores: 'Proveedores', activa: 'Activa',
};

const ALIAS: Record<string, string> = {
  codigo: 'codigo', 'codigo interno': 'codigo', cod: 'codigo', mp: 'codigo',
  ean: 'ean', 'codigo de barras': 'ean', 'codigo barras': 'ean',
  nombre: 'nombre', denominacion: 'nombre', producto: 'nombre', 'materia prima': 'nombre', articulo: 'nombre',
  categoria: 'categoria', familia: 'categoria', grupo: 'categoria',
  unidad: 'unidad', 'unidad de medida': 'unidad', ud: 'unidad',
  marca: 'marca',
  descripcion: 'descripcion', detalle: 'descripcion',
  formatocomercial: 'formatoComercial', formato: 'formatoComercial', presentacion: 'formatoComercial',
  pesoneto: 'pesoNetoGramos', 'peso neto': 'pesoNetoGramos', 'peso neto (g)': 'pesoNetoGramos', pesonetogramos: 'pesoNetoGramos',
  preciounitario: 'precioUnitario', precio: 'precioUnitario', 'precio (€)': 'precioUnitario', 'precio unitario (€)': 'precioUnitario',
  iva: 'iva', 'iva (%)': 'iva',
  stockminimo: 'stockMinimo', 'stock minimo': 'stockMinimo', 'stock mínimo': 'stockMinimo',
  stockmaximo: 'stockMaximo', 'stock maximo': 'stockMaximo', 'stock máximo': 'stockMaximo',
  condicionesconservacion: 'condicionesConservacion', conservacion: 'condicionesConservacion', 'condiciones de conservacion': 'condicionesConservacion',
  temperatura: 'temperaturaConservacion', 'temperatura (°c)': 'temperaturaConservacion', 'temperatura conservacion': 'temperaturaConservacion',
  tipodefecha: 'tipoFecha', 'tipo de fecha': 'tipoFecha',
  vidautil: 'vidaUtilDias', 'vida util (dias)': 'vidaUtilDias', 'vida útil (días)': 'vidaUtilDias', 'vida util dias': 'vidaUtilDias',
  vidautiltrasapertura: 'vidaUtilTrasAperturaDias', 'vida util tras apertura (dias)': 'vidaUtilTrasAperturaDias', 'vida útil tras apertura (días)': 'vidaUtilTrasAperturaDias',
  diasalerta: 'diasAlertaCaducidad', 'dias de alerta': 'diasAlertaCaducidad', 'dias alerta caducidad': 'diasAlertaCaducidad',
  alergenos: 'alergenos', alergeno: 'alergenos',
  trazas: 'trazas', traza: 'trazas',
  proveedores: 'proveedores', proveedor: 'proveedores', suministradores: 'proveedores',
  observaciones: 'notas', notas: 'notas', nota: 'notas',
  activa: 'activa', activo: 'activa',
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

function parsearTipoFecha(texto: string): 'caducidad' | 'consumo_preferente' | undefined {
  const clave = normalizarCabecera(texto).replace(/[\s_()]/g, '');
  if (clave === 'caducidad') return 'caducidad';
  if (clave === 'consumopreferente' || clave === 'consumopreferencia') return 'consumo_preferente';
  return undefined;
}

function parsearLista(texto: string): string[] | undefined {
  const partes = texto.split(/[;,]/).map(p => p.trim()).filter(Boolean);
  return partes.length ? partes : undefined;
}

function parsearActiva(texto: string): boolean | undefined {
  const clave = normalizarCabecera(texto);
  if (['si', 'sí', 'true', '1', 'activa', 'activo'].includes(clave)) return true;
  if (['no', 'false', '0', 'inactiva', 'inactivo'].includes(clave)) return false;
  return undefined;
}

/** Lee el archivo y construye la vista previa (sin modificar ningún dato). */
export async function previsualizarImportacionMaterias(archivo: File): Promise<VistaPreviaImportacionMaterias> {
  if (archivo.size > 10 * 1024 * 1024) throw new Error('El archivo no puede superar 10 MB.');
  const filasCrudas = await leerFilas(archivo);
  if (filasCrudas.length < 2) throw new Error('El archivo debe contener una cabecera y al menos una fila de datos.');
  const cabeceras = filasCrudas[0].map(claveCabecera);
  if (!cabeceras.some(c => c === 'codigo' || c === 'ean' || c === 'nombre')) {
    throw new Error('El archivo debe incluir una columna de identificación: código interno, EAN o nombre de la materia prima.');
  }
  const [materias, proveedores] = await Promise.all([
    materiaPrimaService.getAll(),
    materiaPrimaService.getProveedores(),
  ]);
  const vistos = new Set<string>();
  const filas: FilaImportacionMateria[] = [];

  for (let i = 1; i < filasCrudas.length; i++) {
    const registro: Record<string, string> = {};
    cabeceras.forEach((clave, idx) => {
      if (clave) registro[clave] = filasCrudas[i][idx] ?? '';
    });
    const { materia, identificacion } = identificarMateria(registro, materias);
    const errores: string[] = [];
    const advertencias: string[] = [];
    const campos: string[] = [];

    if (materia) {
      if (vistos.has(materia.id)) errores.push('Materia prima duplicada en el archivo: solo se aplicará la primera fila.');
      vistos.add(materia.id);
    }

    // Valores con contenido en el archivo (las celdas vacías no se tocan).
    const parcial: Partial<DatosMateriaPrima> = {};
    const camposTexto: CampoTexto[] = ['nombre', 'categoria', 'unidad', 'ean', 'marca', 'descripcion', 'formatoComercial', 'condicionesConservacion', 'notas'];
    for (const campo of camposTexto) {
      const texto = registro[campo]?.trim();
      if (texto) { parcial[campo] = texto; campos.push(ETIQUETAS[campo]); }
    }
    const camposNumero: CampoNumero[] = ['pesoNetoGramos', 'precioUnitario', 'iva', 'stockMinimo', 'stockMaximo', 'temperaturaConservacion', 'vidaUtilDias', 'vidaUtilTrasAperturaDias', 'diasAlertaCaducidad'];
    for (const campo of camposNumero) {
      const texto = registro[campo]?.trim();
      if (!texto) continue;
      const numero = parsearNumero(texto);
      if (numero === undefined) errores.push(`Valor no numérico en «${ETIQUETAS[campo]}»: ${texto}.`);
      else { parcial[campo] = numero; campos.push(ETIQUETAS[campo]); }
    }
    if (registro.tipoFecha?.trim()) {
      const tipoFecha = parsearTipoFecha(registro.tipoFecha);
      if (tipoFecha) { parcial.tipoFecha = tipoFecha; campos.push(ETIQUETAS.tipoFecha); }
      else errores.push(`Tipo de fecha no reconocido: ${registro.tipoFecha}. Usa «caducidad» o «consumo preferente».`);
    }
    if (registro.alergenos?.trim()) {
      const lista = parsearLista(registro.alergenos);
      if (lista) { parcial.alergenos = lista; campos.push(ETIQUETAS.alergenos); }
    }
    if (registro.trazas?.trim()) {
      const lista = parsearLista(registro.trazas);
      if (lista) { parcial.trazas = lista; campos.push(ETIQUETAS.trazas); }
    }
    if (registro.activa?.trim()) {
      const activa = parsearActiva(registro.activa);
      if (activa !== undefined) { parcial.activa = activa; campos.push(ETIQUETAS.activa); }
      else errores.push(`Valor no reconocido en «Activa»: ${registro.activa}. Usa sí/no.`);
    }

    // Proveedores por nombre (separados por ; o ,). Los desconocidos se avisan y se omiten.
    let proveedoresIds: string[] | undefined;
    if (registro.proveedores?.trim()) {
      const nombres = parsearLista(registro.proveedores) ?? [];
      const ids: string[] = [];
      for (const nombreProv of nombres) {
        const p = proveedores.find(x => x.nombre.toLowerCase() === nombreProv.toLowerCase());
        if (p) ids.push(p.id);
        else advertencias.push(`Proveedor «${nombreProv}» no existe en el catálogo: se omite (créalo antes en Proveedores).`);
      }
      if (ids.length) { proveedoresIds = ids; campos.push(ETIQUETAS.proveedores); }
    }

    // Fusión con la ficha existente: lo vacío del archivo conserva lo actual.
    let datos: DatosMateriaPrima | undefined;
    if (materia) {
      const actuales = proveedores.filter(p => suministra(p, materia)).map(p => p.id);
      datos = {
        nombre: materia.nombre, categoria: materia.categoria, unidad: materia.unidad,
        activa: materia.activa, diasAlertaCaducidad: materia.diasAlertaCaducidad,
        ean: materia.ean, marca: materia.marca, descripcion: materia.descripcion,
        formatoComercial: materia.formatoComercial, pesoNetoGramos: materia.pesoNetoGramos,
        precioUnitario: materia.precioUnitario, iva: materia.iva,
        stockMinimo: materia.stockMinimo, stockMaximo: materia.stockMaximo,
        condicionesConservacion: materia.condicionesConservacion,
        temperaturaConservacion: materia.temperaturaConservacion,
        tipoFecha: materia.tipoFecha, vidaUtilDias: materia.vidaUtilDias,
        vidaUtilTrasAperturaDias: materia.vidaUtilTrasAperturaDias,
        alergenos: materia.alergenos, trazas: materia.trazas,
        declaracionesAlergenos: materia.declaracionesAlergenos,
        fichaTecnica: materia.fichaTecnica, fotografia: materia.fotografia, notas: materia.notas,
        proveedorPreferidoId: materia.proveedorPreferidoId,
        proveedoresIds: proveedoresIds ?? actuales,
        ...parcial,
      };
      if (!campos.length) advertencias.push('La fila no aporta ningún campo con valor: no se modificará nada.');
    } else {
      // Nueva materia prima: denominación, categoría y unidad son obligatorios.
      const nombre = registro.nombre?.trim();
      if (!nombre) errores.push('Falta la denominación para crear la materia prima nueva.');
      if (!registro.categoria?.trim()) errores.push('Falta la categoría para crear la materia prima nueva.');
      if (!registro.unidad?.trim()) errores.push('Falta la unidad de medida para crear la materia prima nueva.');
      if (nombre && registro.categoria?.trim() && registro.unidad?.trim()) {
        datos = {
          nombre, categoria: registro.categoria.trim(), unidad: registro.unidad.trim(),
          activa: parcial.activa ?? true, diasAlertaCaducidad: parcial.diasAlertaCaducidad ?? 7,
          ...parcial, proveedoresIds: proveedoresIds ?? [],
        };
      }
    }

    const accion: FilaImportacionMateria['accion'] = errores.length ? 'error' : materia ? 'actualizar' : 'crear';
    filas.push({
      numero: i + 1,
      materiaPrimaId: materia?.id,
      materiaPrimaNombre: materia?.nombre ?? registro.nombre?.trim() ?? undefined,
      identificacion,
      accion,
      campos,
      errores,
      advertencias,
      datos: accion === 'error' ? undefined : datos,
    });
  }

  return {
    filas,
    aCrear: filas.filter(f => f.accion === 'crear').length,
    aActualizar: filas.filter(f => f.accion === 'actualizar').length,
    conErrores: filas.filter(f => f.accion === 'error').length,
    nombreArchivo: archivo.name,
  };
}

/** Aplica las filas válidas de la vista previa (tras confirmación expresa). */
export async function aplicarImportacionMaterias(
  vista: VistaPreviaImportacionMaterias,
): Promise<{ creadas: number; actualizadas: number; omitidas: number }> {
  let creadas = 0;
  let actualizadas = 0;
  let omitidas = 0;
  for (const fila of vista.filas) {
    if (fila.accion === 'error' || !fila.datos) { omitidas++; continue; }
    if (fila.accion === 'crear') {
      await materiaPrimaService.create(fila.datos);
      creadas++;
    } else if (fila.materiaPrimaId) {
      await materiaPrimaService.update(fila.materiaPrimaId, fila.datos);
      actualizadas++;
    } else omitidas++;
  }
  return { creadas, actualizadas, omitidas };
}

/** Plantilla CSV descargable con las cabeceras admitidas. */
export function plantillaMateriasCSV(): string {
  const cabeceras = [
    'codigo', 'ean', 'nombre', 'categoria', 'unidad', 'marca', 'descripcion', 'formatoComercial',
    'pesoNetoGramos', 'precioUnitario', 'iva', 'stockMinimo', 'stockMaximo',
    'condicionesConservacion', 'temperaturaConservacion', 'tipoFecha',
    'vidaUtilDias', 'vidaUtilTrasAperturaDias', 'diasAlertaCaducidad',
    'alergenos', 'trazas', 'proveedores', 'observaciones', 'activa',
  ];
  const ejemplo = [
    'MP-0001', '', 'Harina de trigo', 'Harinas', 'kg', 'Marca ejemplo', 'Harina de trigo tipo 00', 'Saco 25 kg',
    '25000', '0,85', '10', '50', '500',
    'Conservar en lugar fresco y seco', '18', 'caducidad',
    '180', '30', '7',
    'gluten', '', 'Proveedor ejemplo', 'Ejemplo: deja en blanco lo que no quieras tocar', 'si',
  ];
  const ejemploNueva = [
    '', '', 'Azúcar blanco', 'Azúcares', 'kg', '', '', 'Saco 25 kg',
    '25000', '1,10', '10', '', '',
    'Conservar en lugar fresco y seco', '', 'consumo preferente',
    '365', '', '7',
    '', '', '', '', 'si',
  ];
  return [cabeceras.join(','), ejemplo.join(','), ejemploNueva.join(',')].join('\n');
}
