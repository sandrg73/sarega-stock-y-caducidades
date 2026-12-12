import JSZip from 'jszip';
import { getDB } from '@/db/connection';
import { DB_NAME, DB_VERSION } from '@/db/schema';
import type { SaregaDBSchema } from '@/db/schema';
import { configuracionRepository, empresasRepository, auditLogRepository } from '@/db/repositories';
import { formatearTamano } from './documentoService';

/**
 * Seguridad y copias de respaldo (módulo 15).
 *
 * Exportación completa o por empresa en ZIP (datos + documentos adjuntos en
 * base64) o JSON, con manifiesto versionado y suma de verificación SHA-256.
 * La restauración valida la integridad antes de tocar los datos, exige
 * confirmación expresa y crea siempre una copia previa del estado actual.
 *
 * La exportación/importación es manual: no es sincronización automática
 * entre dispositivos.
 */

export const VERSION_FORMATO_COPIA = 2;
export const CLAVE_ULTIMA_COPIA = 'ultima_copia_completa';
export const CLAVE_ULTIMA_COPIA_EMPRESA = 'ultima_copia_empresa';
export const CLAVE_RECORDATORIO_COPIA = 'recordatorio_copia';
export const CLAVE_HISTORIAL_COPIAS = 'historial_copias';
export const MAX_HISTORIAL_COPIAS = 20;

type NombreStore = keyof SaregaDBSchema;

const ALMACENES: NombreStore[] = [
  'empresas', 'establecimientos', 'proveedores', 'materiasPrimas', 'lotes',
  'movimientos', 'documentos', 'auditLog', 'configuracion', 'alertasConfig',
  'entradas', 'productosTerminados', 'elaboraciones', 'documentosArchivo',
];

/** Almacenes sin empresaId propio: en una copia por empresa se excluyen salvo la propia empresa. */
const ALMACENES_GLOBALES: NombreStore[] = ['empresas', 'configuracion', 'alertasConfig'];

export interface ManifiestoCopia {
  aplicacion: 'sarega-stock-caducidades';
  versionFormato: number;
  versionEsquema: number;
  fecha: string; // ISO
  empresaId?: string; // ausente = copia completa
  empresaNombre?: string;
  almacenes: Record<string, number>;
  totalRegistros: number;
  documentosAdjuntos: number;
  tamanoDatosBytes: number;
  sha256: string;
}

export interface CopiaGenerada {
  blob: Blob;
  nombreArchivo: string;
  manifiesto: ManifiestoCopia;
}

export interface RegistroCopia {
  fecha: string;
  nombreArchivo: string;
  empresaId?: string;
  empresaNombre?: string;
  totalRegistros: number;
  documentosAdjuntos: number;
  tamanoBytes: number;
  versionFormato: number;
}

export interface ConfigRecordatorio {
  activo: boolean;
  dias: number; // cada cuántos días recordar (0 = desactivado)
}

export interface EstadoSeguridad {
  ultimaCopiaCompleta?: string;
  ultimaCopiaPorEmpresa: Record<string, string>;
  recordatorio: ConfigRecordatorio;
  historial: RegistroCopia[];
  persistente: boolean | null;
  persistenciaDisponible: boolean;
  usoBytes?: number;
  cuotaBytes?: number;
}

export interface ValidacionCopia {
  valido: boolean;
  errores: string[];
  avisos: string[];
  manifiesto?: ManifiestoCopia;
  nombreArchivo: string;
  tamanoBytes: number;
  esZip: boolean;
  datos?: Record<string, unknown[]>;
}

export interface ResultadoRestauracion {
  copiaPrevia: CopiaGenerada;
  registrosRestaurados: number;
  almacenes: Record<string, number>;
}

const esRegistro = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const slug = (s: string) =>
  s.toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

async function sha256Hex(texto: string): Promise<string> {
  const bytes = new TextEncoder().encode(texto);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function descargarBlob(blob: Blob, nombre: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function perteneceAEmpresa(store: NombreStore, item: Record<string, unknown>, empresaId: string): boolean {
  if (store === 'empresas') return item.id === empresaId;
  if (ALMACENES_GLOBALES.includes(store)) return item.empresaId === '' || item.empresaId === empresaId;
  return item.empresaId === empresaId;
}

/** Lee todos los almacenes (o solo los de una empresa) en una transacción de lectura. */
async function leerDatos(empresaId?: string): Promise<Record<string, unknown[]>> {
  const db = await getDB();
  const tx = db.transaction(ALMACENES, 'readonly');
  const datos: Record<string, unknown[]> = {};
  await Promise.all(ALMACENES.map(async store => {
    const items = await tx.objectStore(store).getAll();
    datos[store] = empresaId
      ? items.filter(item => perteneceAEmpresa(store, item as unknown as Record<string, unknown>, empresaId))
      : items;
  }));
  await tx.done;
  return datos;
}

function contarDocumentos(datos: Record<string, unknown[]>): number {
  const docs = (datos.documentosArchivo ?? []).length;
  let adjuntos = 0;
  for (const p of (datos.proveedores ?? []) as Record<string, unknown>[]) {
    if (Array.isArray(p.adjuntos)) adjuntos += p.adjuntos.length;
  }
  for (const m of (datos.materiasPrimas ?? []) as Record<string, unknown>[]) {
    if (m.fichaTecnica) adjuntos += 1;
    if (m.fotografia) adjuntos += 1;
  }
  for (const e of (datos.entradas ?? []) as Record<string, unknown>[]) {
    if (Array.isArray(e.adjuntos)) adjuntos += e.adjuntos.length;
  }
  return docs + adjuntos;
}

/**
 * Genera la copia (ZIP o JSON) sin descargarla. El ZIP contiene
 * `manifiesto.json`, `datos.json` y `LEEME.txt`.
 */
export async function generarCopia(opciones: { empresaId?: string; formato: 'zip' | 'json' }): Promise<CopiaGenerada> {
  const { empresaId, formato } = opciones;
  const datos = await leerDatos(empresaId);
  const datosJson = JSON.stringify(datos);
  const almacenes = Object.fromEntries(Object.entries(datos).map(([k, v]) => [k, v.length]));
  const totalRegistros = Object.values(almacenes).reduce((s, n) => s + n, 0);

  let empresaNombre: string | undefined;
  if (empresaId) {
    const empresa = await empresasRepository.findById(empresaId);
    empresaNombre = empresa?.nombre;
  }

  const manifiesto: ManifiestoCopia = {
    aplicacion: 'sarega-stock-caducidades',
    versionFormato: VERSION_FORMATO_COPIA,
    versionEsquema: DB_VERSION,
    fecha: new Date().toISOString(),
    empresaId,
    empresaNombre,
    almacenes,
    totalRegistros,
    documentosAdjuntos: contarDocumentos(datos),
    tamanoDatosBytes: new TextEncoder().encode(datosJson).length,
    sha256: await sha256Hex(datosJson),
  };

  const fechaArchivo = manifiesto.fecha.slice(0, 10);
  const horaArchivo = manifiesto.fecha.slice(11, 19).replace(/:/g, '');
  const nombreArchivo = empresaId
    ? `sarega-copia-${slug(empresaNombre ?? 'empresa')}-${fechaArchivo}-${horaArchivo}.${formato}`
    : `sarega-copia-completa-${fechaArchivo}-${horaArchivo}.${formato}`;

  if (formato === 'json') {
    const contenido = JSON.stringify({ manifiesto, datos }, null, 2);
    return { blob: new Blob([contenido], { type: 'application/json' }), nombreArchivo, manifiesto };
  }

  const zip = new JSZip();
  zip.file('manifiesto.json', JSON.stringify(manifiesto, null, 2));
  zip.file('datos.json', datosJson);
  zip.file('LEEME.txt', [
    'COPIA DE SEGURIDAD DE SAREGA STOCK Y CADUCIDADES',
    '================================================',
    `Fecha: ${manifiesto.fecha}`,
    `Ámbito: ${empresaId ? `Empresa ${empresaNombre ?? empresaId}` : 'Copia completa (todas las empresas)'}`,
    `Registros: ${totalRegistros} · Documentos adjuntos: ${manifiesto.documentosAdjuntos}`,
    `SHA-256 de datos.json: ${manifiesto.sha256}`,
    '',
    'Para restaurar: abre la aplicación, ve a «Seguridad y copias de respaldo»,',
    'selecciona este archivo ZIP y sigue los pasos de validación y confirmación.',
    'La restauración crea siempre una copia previa del estado actual.',
    '',
    'La exportación/importación manual NO es sincronización automática:',
    'cada dispositivo conserva su propia copia local.',
  ].join('\n'));
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  return { blob, nombreArchivo, manifiesto };
}

/** Genera la copia, la descarga y registra la fecha/historial. */
export async function exportarCopia(opciones: { empresaId?: string; formato: 'zip' | 'json' }): Promise<CopiaGenerada> {
  const copia = await generarCopia(opciones);
  descargarBlob(copia.blob, copia.nombreArchivo);
  await registrarCopia(copia);
  return copia;
}

async function registrarCopia(copia: CopiaGenerada): Promise<void> {
  const m = copia.manifiesto;
  const registro: RegistroCopia = {
    fecha: m.fecha,
    nombreArchivo: copia.nombreArchivo,
    empresaId: m.empresaId,
    empresaNombre: m.empresaNombre,
    totalRegistros: m.totalRegistros,
    documentosAdjuntos: m.documentosAdjuntos,
    tamanoBytes: copia.blob.size,
    versionFormato: m.versionFormato,
  };
  try {
    if (!m.empresaId) {
      await configuracionRepository.set('', CLAVE_ULTIMA_COPIA, m.fecha);
    } else {
      const previas = (await configuracionRepository.getJSON<Record<string, string>>('', CLAVE_ULTIMA_COPIA_EMPRESA)) ?? {};
      previas[m.empresaId] = m.fecha;
      await configuracionRepository.set('', CLAVE_ULTIMA_COPIA_EMPRESA, previas);
    }
    const historial = (await configuracionRepository.getJSON<RegistroCopia[]>('', CLAVE_HISTORIAL_COPIAS)) ?? [];
    historial.unshift(registro);
    await configuracionRepository.set('', CLAVE_HISTORIAL_COPIAS, historial.slice(0, MAX_HISTORIAL_COPIAS));
  } catch { /* el registro es informativo; la copia ya se ha descargado */ }
  try {
    await auditLogRepository.log({
      empresaId: m.empresaId ?? '',
      entidad: 'copia_seguridad',
      entidadId: copia.nombreArchivo,
      accion: 'create',
      cambios: { registros: { anterior: undefined, posterior: m.totalRegistros } },
    });
  } catch { /* auditoría opcional */ }
}

/** Lee el estado de seguridad: última copia, recordatorio, historial y persistencia. */
export async function obtenerEstadoSeguridad(): Promise<EstadoSeguridad> {
  const [ultimaCopiaCompleta, porEmpresa, recordatorioRaw, historial] = await Promise.all([
    configuracionRepository.get('', CLAVE_ULTIMA_COPIA),
    configuracionRepository.getJSON<Record<string, string>>('', CLAVE_ULTIMA_COPIA_EMPRESA),
    configuracionRepository.getJSON<ConfigRecordatorio>('', CLAVE_RECORDATORIO_COPIA),
    configuracionRepository.getJSON<RegistroCopia[]>('', CLAVE_HISTORIAL_COPIAS),
  ]);

  let persistente: boolean | null = null;
  let persistenciaDisponible = false;
  let usoBytes: number | undefined;
  let cuotaBytes: number | undefined;
  try {
    if (navigator.storage?.persisted) {
      persistenciaDisponible = true;
      persistente = await navigator.storage.persisted();
    }
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      usoBytes = est.usage;
      cuotaBytes = est.quota;
    }
  } catch { /* API no disponible */ }

  return {
    ultimaCopiaCompleta,
    ultimaCopiaPorEmpresa: porEmpresa ?? {},
    recordatorio: recordatorioRaw ?? { activo: false, dias: 7 },
    historial: historial ?? [],
    persistente,
    persistenciaDisponible,
    usoBytes,
    cuotaBytes,
  };
}

/** Guarda la configuración del recordatorio de copias. */
export async function guardarRecordatorio(config: ConfigRecordatorio): Promise<void> {
  const dias = Math.max(0, Math.min(365, Math.round(config.dias) || 0));
  await configuracionRepository.set('', CLAVE_RECORDATORIO_COPIA, { activo: config.activo && dias > 0, dias });
}

/** Días transcurridos desde la última copia completa (null si nunca se hizo). */
export function diasDesdeUltimaCopia(estado: EstadoSeguridad): number | null {
  if (!estado.ultimaCopiaCompleta) return null;
  const ms = Date.now() - Date.parse(estado.ultimaCopiaCompleta);
  return Number.isFinite(ms) ? Math.floor(ms / 86_400_000) : null;
}

/** Solicita almacenamiento persistente al navegador (si lo permite). */
export async function solicitarPersistencia(): Promise<boolean> {
  if (!navigator.storage?.persist) throw new Error('Este navegador no permite solicitar almacenamiento persistente.');
  return navigator.storage.persist();
}

/* ------------------------------ Validación ------------------------------ */

function validarManifiesto(m: unknown, errores: string[], avisos: string[]): ManifiestoCopia | undefined {
  if (!esRegistro(m)) { errores.push('El manifiesto de la copia no es válido.'); return undefined; }
  const man = m as unknown as ManifiestoCopia;
  if (man.aplicacion !== 'sarega-stock-caducidades') errores.push('El archivo no es una copia de SAREGA Stock y Caducidades.');
  if (typeof man.versionFormato !== 'number') errores.push('Falta la versión del formato de la copia.');
  else if (man.versionFormato > VERSION_FORMATO_COPIA) errores.push(`La copia usa un formato más reciente (v${man.versionFormato}) que esta aplicación no puede restaurar.`);
  else if (man.versionFormato < VERSION_FORMATO_COPIA) avisos.push(`Copia de un formato anterior (v${man.versionFormato}); se restaurará con compatibilidad.`);
  if (typeof man.versionEsquema !== 'number') errores.push('Falta la versión del esquema de la base de datos.');
  else if (man.versionEsquema > DB_VERSION) errores.push(`La copia procede de un esquema más reciente (v${man.versionEsquema}) que el actual (v${DB_VERSION}).`);
  if (!man.fecha || Number.isNaN(Date.parse(man.fecha))) errores.push('La fecha de la copia no es válida.');
  if (!esRegistro(man.almacenes)) errores.push('El manifiesto no incluye el recuento de almacenes.');
  if (typeof man.sha256 !== 'string' || man.sha256.length !== 64) errores.push('Falta la suma de verificación SHA-256.');
  return errores.length ? undefined : man;
}

function validarDatos(datos: unknown, manifiesto: ManifiestoCopia, errores: string[], avisos: string[]): Record<string, unknown[]> | undefined {
  if (!esRegistro(datos)) { errores.push('Los datos de la copia no son válidos.'); return undefined; }
  const resultado: Record<string, unknown[]> = {};
  for (const [store, valor] of Object.entries(datos)) {
    if (!(ALMACENES as string[]).includes(store)) { avisos.push(`Se ignorará el almacén desconocido «${store}».`); continue; }
    if (!Array.isArray(valor)) { errores.push(`El almacén «${store}» no contiene una lista de registros.`); continue; }
    const ids = new Set<string>();
    let invalidos = 0;
    for (const item of valor) {
      if (!esRegistro(item) || typeof item.id !== 'string' || !item.id) invalidos += 1;
      else if (ids.has(item.id)) invalidos += 1;
      else ids.add(item.id);
    }
    if (invalidos > 0) errores.push(`El almacén «${store}» contiene ${invalidos} registro(s) sin id válido o duplicado(s).`);
    const esperado = manifiesto.almacenes[store];
    if (typeof esperado === 'number' && esperado !== valor.length) {
      errores.push(`El almacén «${store}» tiene ${valor.length} registros y el manifiesto declara ${esperado}.`);
    }
    resultado[store] = valor;
  }
  for (const store of ALMACENES) {
    if (!(store in resultado) && typeof manifiesto.almacenes[store] === 'number' && manifiesto.almacenes[store] > 0) {
      errores.push(`Falta el almacén «${store}» con ${manifiesto.almacenes[store]} registros declarados.`);
    }
  }
  return errores.length ? undefined : resultado;
}

/**
 * Lee y valida un archivo de copia (ZIP o JSON) SIN modificar los datos:
 * estructura, versión, recuentos y suma SHA-256 de los datos.
 */
export async function validarArchivoCopia(archivo: File): Promise<ValidacionCopia> {
  const errores: string[] = [];
  const avisos: string[] = [];
  const esZip = archivo.name.toLocaleLowerCase('es').endsWith('.zip');
  const base: Omit<ValidacionCopia, 'valido' | 'errores' | 'avisos' | 'manifiesto' | 'datos'> = {
    nombreArchivo: archivo.name,
    tamanoBytes: archivo.size,
    esZip,
  };

  try {
    let manifiestoRaw: unknown;
    let datosRaw: unknown;
    let datosJson: string | undefined;

    if (esZip) {
      const zip = await JSZip.loadAsync(archivo);
      const manifiestoFile = zip.file('manifiesto.json');
      const datosFile = zip.file('datos.json');
      if (!manifiestoFile) errores.push('El ZIP no contiene manifiesto.json.');
      if (!datosFile) errores.push('El ZIP no contiene datos.json.');
      if (errores.length) return { ...base, valido: false, errores, avisos };
      manifiestoRaw = JSON.parse(await manifiestoFile!.async('string'));
      datosJson = await datosFile!.async('string');
      datosRaw = JSON.parse(datosJson);
    } else {
      const texto = await archivo.text();
      const parsed = JSON.parse(texto) as { manifiesto?: unknown; datos?: unknown };
      manifiestoRaw = parsed.manifiesto;
      datosRaw = parsed.datos;
      datosJson = esRegistro(datosRaw) ? JSON.stringify(datosRaw) : undefined;
    }

    const manifiesto = validarManifiesto(manifiestoRaw, errores, avisos);
    if (!manifiesto) return { ...base, valido: false, errores, avisos };

    if (manifiesto.versionEsquema < DB_VERSION) {
      avisos.push(`La copia usa el esquema v${manifiesto.versionEsquema} y la aplicación actual es v${DB_VERSION}; los almacenes nuevos quedarán vacíos.`);
    }
    if (manifiesto.empresaId) {
      avisos.push('Copia de una sola empresa: la restauración afectará solo a esa empresa y no borrará las demás.');
    }

    const datos = validarDatos(datosRaw, manifiesto, errores, avisos);
    if (!datos) return { ...base, valido: false, errores, avisos, manifiesto };

    if (datosJson !== undefined) {
      const suma = await sha256Hex(datosJson);
      if (suma !== manifiesto.sha256) {
        errores.push('La suma de verificación no coincide: el archivo está dañado o ha sido modificado.');
        return { ...base, valido: false, errores, avisos, manifiesto };
      }
    }

    return { ...base, valido: errores.length === 0, errores, avisos, manifiesto, datos };
  } catch (e) {
    errores.push(e instanceof Error ? `No se pudo leer el archivo: ${e.message}` : 'No se pudo leer el archivo de copia.');
    return { ...base, valido: false, errores, avisos };
  }
}

/* ------------------------------ Restauración ------------------------------ */

/**
 * Restaura una copia previamente validada. Antes de sobrescribir crea y
 * descarga una copia del estado actual (completa o de la empresa afectada)
 * y la devuelve en el resultado. Nunca se llama sin confirmación expresa.
 */
export async function restaurarCopia(validacion: ValidacionCopia): Promise<ResultadoRestauracion> {
  if (!validacion.valido || !validacion.datos || !validacion.manifiesto) {
    throw new Error('La copia no ha superado la validación de integridad.');
  }
  const manifiesto = validacion.manifiesto;
  const datos = validacion.datos;

  // 1) Copia previa del estado actual (se descarga automáticamente).
  const copiaPrevia = await generarCopia({ empresaId: manifiesto.empresaId, formato: 'zip' });
  descargarBlob(copiaPrevia.blob, copiaPrevia.nombreArchivo);

  // 2) Restauración en una única transacción.
  const db = await getDB();
  const stores = Object.keys(datos) as NombreStore[];
  const tx = db.transaction(stores, 'readwrite');
  const restaurados: Record<string, number> = {};
  for (const store of stores) {
    const items = datos[store];
    const storeTx = tx.objectStore(store);
    if (!manifiesto.empresaId) {
      await storeTx.clear();
    } else if (store === 'empresas') {
      for (const item of items) await storeTx.put(item);
    } else if (ALMACENES_GLOBALES.includes(store)) {
      for (const item of items) await storeTx.put(item);
    } else {
      const existentes = await storeTx.index('by-empresa').getAll(manifiesto.empresaId);
      for (const previo of existentes) await storeTx.delete((previo as { id: string }).id);
      for (const item of items) await storeTx.put(item);
    }
    restaurados[store] = items.length;
  }
  await tx.done;

  try {
    await auditLogRepository.log({
      empresaId: manifiesto.empresaId ?? '',
      entidad: 'copia_seguridad',
      entidadId: validacion.nombreArchivo,
      accion: 'restore',
      cambios: {
        copiaPrevia: { anterior: undefined, posterior: copiaPrevia.nombreArchivo },
        registros: { anterior: undefined, posterior: manifiesto.totalRegistros },
      },
    });
  } catch { /* auditoría opcional */ }

  return {
    copiaPrevia,
    registrosRestaurados: manifiesto.totalRegistros,
    almacenes: restaurados,
  };
}

export { formatearTamano };
export { DB_NAME };
