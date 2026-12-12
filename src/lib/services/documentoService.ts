import { getDB } from '@/db/connection';
import type {
  CategoriaDocumentoArchivo, DocumentoArchivo, Entrada,
} from '@/db/schema';
import { documentosArchivoRepository } from '@/db/repositories';
import { ambitoInventario } from './empresaHelper';

/**
 * Gestión documental (módulo 13).
 *
 * Los archivos se guardan localmente en IndexedDB (almacén `documentosArchivo`)
 * en base64, igual que el resto de adjuntos, para que la copia de seguridad
 * existente los incluya sin cambios. Cada documento puede relacionarse con
 * proveedores, materias primas, productos terminados y lotes.
 */

export const CATEGORIAS_DOCUMENTO: { codigo: CategoriaDocumentoArchivo; etiqueta: string }[] = [
  { codigo: 'factura', etiqueta: 'Factura' },
  { codigo: 'albaran', etiqueta: 'Albarán' },
  { codigo: 'ficha_tecnica', etiqueta: 'Ficha técnica' },
  { codigo: 'certificado', etiqueta: 'Certificado' },
  { codigo: 'documentacion_proveedor', etiqueta: 'Documentación de proveedor' },
  { codigo: 'fotografia', etiqueta: 'Fotografía' },
  { codigo: 'informe_analitico', etiqueta: 'Informe analítico' },
  { codigo: 'incidencia', etiqueta: 'Incidencia' },
  { codigo: 'documento_retirada', etiqueta: 'Documento de retirada' },
  { codigo: 'otro', etiqueta: 'Otro' },
];

export const ETIQUETA_CATEGORIA: Record<CategoriaDocumentoArchivo, string> =
  Object.fromEntries(CATEGORIAS_DOCUMENTO.map(c => [c.codigo, c.etiqueta])) as Record<CategoriaDocumentoArchivo, string>;

/** Tamaño máximo por archivo (10 MB). */
export const MAX_BYTES_DOCUMENTO = 10 * 1024 * 1024;

export interface DocumentoEnriquecido extends DocumentoArchivo {
  proveedoresNombres: string[];
  materiasNombres: string[];
  productosNombres: string[];
  lotesEtiquetas: string[];
  establecimientoNombre?: string;
}

export interface FiltrosDocumentos {
  texto?: string;
  categoria?: CategoriaDocumentoArchivo | '';
  proveedorId?: string;
  materiaPrimaId?: string;
  loteId?: string;
}

export interface EspacioInfo {
  usoBytes: number;
  cuotaBytes?: number;
  libreBytes?: number;
  documentosBytes: number;
  totalDocumentos: number;
}

const sinAcentos = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function formatearTamano(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace('.', ',')} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2).replace('.', ',')} GB`;
}

/** Lee un File a base64 (sin prefijo data:) conservando su tipo MIME. */
export function leerArchivoBase64(file: File): Promise<{ contenidoBase64: string; tipoMime: string; tamanoBytes: number }> {
  return new Promise((resolve, reject) => {
    const lector = new FileReader();
    lector.onerror = () => reject(new Error(`No se pudo leer ${file.name}.`));
    lector.onload = () => resolve({
      contenidoBase64: String(lector.result).split(',')[1] ?? '',
      tipoMime: file.type || 'application/octet-stream',
      tamanoBytes: file.size,
    });
    lector.readAsDataURL(file);
  });
}

/** Deduce la categoría por la extensión/nombre del archivo. */
export function inferirCategoria(nombre: string, tipoMime = ''): CategoriaDocumentoArchivo {
  const n = sinAcentos(nombre);
  if (tipoMime.startsWith('image/') || /\.(jpe?g|png|webp|gif|heic)$/.test(n)) return 'fotografia';
  if (/factura/.test(n)) return 'factura';
  if (/albaran/.test(n)) return 'albaran';
  if (/ficha/.test(n)) return 'ficha_tecnica';
  if (/certificado/.test(n)) return 'certificado';
  if (/analitico|informe/.test(n)) return 'informe_analitico';
  if (/incidencia/.test(n)) return 'incidencia';
  if (/retirada/.test(n)) return 'documento_retirada';
  return 'otro';
}

async function ambito() {
  const a = await ambitoInventario();
  if (!a.empresa) throw new Error('Crea o selecciona una empresa en Empresas y establecimientos.');
  return { ...a, empresaId: a.empresa.id };
}

async function nombresRelacionados(empresaId: string) {
  const db = await getDB();
  const [proveedores, materias, productos, lotes, establecimientos] = await Promise.all([
    db.getAllFromIndex('proveedores', 'by-empresa', empresaId),
    db.getAllFromIndex('materiasPrimas', 'by-empresa', empresaId),
    db.getAllFromIndex('productosTerminados', 'by-empresa', empresaId),
    db.getAllFromIndex('lotes', 'by-empresa', empresaId),
    db.getAllFromIndex('establecimientos', 'by-empresa', empresaId),
  ]);
  const materiaPorId = new Map(materias.map(m => [m.id, m]));
  return {
    proveedores: new Map(proveedores.map(p => [p.id, p.nombre])),
    materias: new Map(materias.map(m => [m.id, m.nombre])),
    productos: new Map(productos.map(p => [p.id, p.nombre])),
    lotes: new Map(lotes.map(l => [l.id, `${l.numeroLote}${l.codigoInterno ? ` · ${l.codigoInterno}` : ''} — ${materiaPorId.get(l.materiaPrimaId)?.nombre ?? 'Producto fuera del catálogo'}`])),
    establecimientos: new Map(establecimientos.map(e => [e.id, e.nombre])),
    crudos: { proveedores, materias, productos, lotes },
  };
}

function enriquecer(doc: DocumentoArchivo, nombres: Awaited<ReturnType<typeof nombresRelacionados>>): DocumentoEnriquecido {
  return {
    ...doc,
    proveedoresNombres: doc.proveedorIds.map(id => nombres.proveedores.get(id) ?? 'Proveedor fuera del catálogo'),
    materiasNombres: doc.materiaPrimaIds.map(id => nombres.materias.get(id) ?? 'Materia prima fuera del catálogo'),
    productosNombres: doc.productoTerminadoIds.map(id => nombres.productos.get(id) ?? 'Producto fuera del catálogo'),
    lotesEtiquetas: doc.loteIds.map(id => nombres.lotes.get(id) ?? 'Lote fuera del catálogo'),
    establecimientoNombre: doc.establecimientoId ? nombres.establecimientos.get(doc.establecimientoId) : undefined,
  };
}

/** Documentos del ámbito actual (empresa y, si aplica, establecimiento), enriquecidos y ordenados por fecha descendente. */
export async function listarDocumentos(filtros: FiltrosDocumentos = {}): Promise<DocumentoEnriquecido[]> {
  const { empresaId, establecimientos } = await ambito();
  const idsEstablecimiento = new Set(establecimientos.map(e => e.id));
  const [docs, nombres] = await Promise.all([
    documentosArchivoRepository.findByEmpresa(empresaId),
    nombresRelacionados(empresaId),
  ]);
  const texto = filtros.texto?.trim() ? sinAcentos(filtros.texto.trim()) : '';
  return docs
    .filter(d => !d.deletedAt)
    .filter(d => !d.establecimientoId || idsEstablecimiento.has(d.establecimientoId))
    .filter(d => !filtros.categoria || d.categoria === filtros.categoria)
    .filter(d => !filtros.proveedorId || d.proveedorIds.includes(filtros.proveedorId))
    .filter(d => !filtros.materiaPrimaId || d.materiaPrimaIds.includes(filtros.materiaPrimaId))
    .filter(d => !filtros.loteId || d.loteIds.includes(filtros.loteId))
    .map(d => enriquecer(d, nombres))
    .filter(d => !texto || sinAcentos([
      d.nombre, d.descripcion ?? '', ETIQUETA_CATEGORIA[d.categoria],
      ...d.proveedoresNombres, ...d.materiasNombres, ...d.productosNombres, ...d.lotesEtiquetas,
    ].join(' ')).includes(texto))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Catálogos para los selectores de relaciones del diálogo de subida. */
export async function catalogoRelaciones() {
  const { empresaId } = await ambito();
  const nombres = await nombresRelacionados(empresaId);
  const { proveedores, materias, productos, lotes } = nombres.crudos;
  const activos = <T extends { deletedAt?: string }>(arr: T[]) => arr.filter(x => !x.deletedAt);
  return {
    proveedores: activos(proveedores).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
    materiasPrimas: activos(materias).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
    productosTerminados: activos(productos).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
    lotes: activos(lotes)
      .map(l => ({ id: l.id, etiqueta: nombres.lotes.get(l.id) ?? l.numeroLote }))
      .sort((a, b) => a.etiqueta.localeCompare(b.etiqueta, 'es')),
  };
}

/** Espacio usado por los documentos y espacio libre estimado del navegador. */
export async function espacioDocumentos(): Promise<EspacioInfo> {
  const { empresaId } = await ambito();
  const docs = (await documentosArchivoRepository.findByEmpresa(empresaId)).filter(d => !d.deletedAt);
  const documentosBytes = docs.reduce((acc, d) => acc + d.tamanoBytes, 0);
  let usoBytes = documentosBytes;
  let cuotaBytes: number | undefined;
  let libreBytes: number | undefined;
  try {
    const est = await navigator.storage?.estimate?.();
    if (est) {
      usoBytes = est.usage ?? documentosBytes;
      cuotaBytes = est.quota;
      libreBytes = est.quota !== undefined && est.usage !== undefined ? Math.max(0, est.quota - est.usage) : undefined;
    }
  } catch { /* la estimación no está disponible en todos los navegadores */ }
  return { usoBytes, cuotaBytes, libreBytes, documentosBytes, totalDocumentos: docs.length };
}

export interface DatosSubida {
  nombre: string;
  contenidoBase64: string;
  tipoMime: string;
  tamanoBytes: number;
  categoria: CategoriaDocumentoArchivo;
  descripcion?: string;
  fechaDocumento?: string;
  establecimientoId?: string;
  proveedorIds?: string[];
  materiaPrimaIds?: string[];
  productoTerminadoIds?: string[];
  loteIds?: string[];
  entradaId?: string;
  documentoId?: string;
  origen?: DocumentoArchivo['origen'];
  origenId?: string;
  subidoPor?: string;
}

/** Sube un archivo al almacén documental (con control de espacio y auditoría). */
export async function subirDocumento(datos: DatosSubida): Promise<DocumentoArchivo> {
  const { empresaId } = await ambito();
  if (!datos.nombre.trim()) throw new Error('El documento necesita un nombre.');
  if (!datos.contenidoBase64) throw new Error('El archivo está vacío.');
  if (datos.tamanoBytes > MAX_BYTES_DOCUMENTO) {
    throw new Error(`«${datos.nombre}» supera el máximo de ${formatearTamano(MAX_BYTES_DOCUMENTO)} por archivo.`);
  }
  const espacio = await espacioDocumentos();
  if (espacio.libreBytes !== undefined && datos.tamanoBytes > espacio.libreBytes) {
    throw new Error(`No hay espacio suficiente: quedan ${formatearTamano(espacio.libreBytes)} libres y el archivo ocupa ${formatearTamano(datos.tamanoBytes)}. Elimina documentos o haz una copia de respaldo.`);
  }
  const ahora = new Date().toISOString();
  const doc: DocumentoArchivo = {
    id: crypto.randomUUID(),
    empresaId,
    establecimientoId: datos.establecimientoId || undefined,
    categoria: datos.categoria,
    nombre: datos.nombre.trim(),
    tipoMime: datos.tipoMime || 'application/octet-stream',
    tamanoBytes: datos.tamanoBytes,
    contenidoBase64: datos.contenidoBase64,
    descripcion: datos.descripcion?.trim() || undefined,
    fechaDocumento: datos.fechaDocumento || undefined,
    proveedorIds: [...new Set(datos.proveedorIds ?? [])],
    materiaPrimaIds: [...new Set(datos.materiaPrimaIds ?? [])],
    productoTerminadoIds: [...new Set(datos.productoTerminadoIds ?? [])],
    loteIds: [...new Set(datos.loteIds ?? [])],
    entradaId: datos.entradaId,
    documentoId: datos.documentoId,
    origen: datos.origen ?? 'subida',
    origenId: datos.origenId,
    subidoPor: datos.subidoPor?.trim() || undefined,
    createdAt: ahora,
    updatedAt: ahora,
  };
  const db = await getDB();
  const tx = db.transaction(['documentosArchivo', 'auditLog'] as const, 'readwrite');
  const tarea = (async () => {
    await tx.objectStore('documentosArchivo').add(doc);
    await tx.objectStore('auditLog').add({
      id: crypto.randomUUID(), empresaId, establecimientoId: doc.establecimientoId,
      entidad: 'documentoArchivo', entidadId: doc.id, accion: 'create',
      usuarioId: doc.subidoPor, createdAt: ahora, updatedAt: ahora,
      cambios: { nombre: { anterior: null, posterior: doc.nombre }, categoria: { anterior: null, posterior: doc.categoria } },
    });
    return doc;
  })();
  const [resultado] = await Promise.all([tarea, tx.done]);
  return resultado;
}

/** Sube uno o varios File aplicando la categoría indicada (o inferida por nombre). */
export async function subirArchivos(
  files: File[],
  opciones: Omit<DatosSubida, 'nombre' | 'contenidoBase64' | 'tipoMime' | 'tamanoBytes' | 'categoria'> & { categoria?: CategoriaDocumentoArchivo },
): Promise<DocumentoArchivo[]> {
  const creados: DocumentoArchivo[] = [];
  for (const file of files) {
    const leido = await leerArchivoBase64(file);
    creados.push(await subirDocumento({
      ...opciones,
      nombre: file.name,
      categoria: opciones.categoria ?? inferirCategoria(file.name, file.type),
      ...leido,
    }));
  }
  return creados;
}

/** Actualiza las relaciones y datos descriptivos de un documento (con auditoría). */
export async function actualizarDocumento(
  id: string,
  cambios: Partial<Pick<DocumentoArchivo, 'categoria' | 'descripcion' | 'fechaDocumento' | 'proveedorIds' | 'materiaPrimaIds' | 'productoTerminadoIds' | 'loteIds'>>,
  responsable?: string,
): Promise<DocumentoArchivo> {
  const { empresaId } = await ambito();
  const db = await getDB();
  const tx = db.transaction(['documentosArchivo', 'auditLog'] as const, 'readwrite');
  const tarea = (async () => {
    const anterior = await tx.objectStore('documentosArchivo').get(id);
    if (!anterior || anterior.deletedAt || anterior.empresaId !== empresaId) throw new Error('No se encontró el documento en esta empresa.');
    const ahora = new Date().toISOString();
    const actualizado: DocumentoArchivo = {
      ...anterior,
      ...cambios,
      descripcion: cambios.descripcion?.trim() || undefined,
      proveedorIds: cambios.proveedorIds ? [...new Set(cambios.proveedorIds)] : anterior.proveedorIds,
      materiaPrimaIds: cambios.materiaPrimaIds ? [...new Set(cambios.materiaPrimaIds)] : anterior.materiaPrimaIds,
      productoTerminadoIds: cambios.productoTerminadoIds ? [...new Set(cambios.productoTerminadoIds)] : anterior.productoTerminadoIds,
      loteIds: cambios.loteIds ? [...new Set(cambios.loteIds)] : anterior.loteIds,
      updatedAt: ahora,
    };
    await tx.objectStore('documentosArchivo').put(actualizado);
    await tx.objectStore('auditLog').add({
      id: crypto.randomUUID(), empresaId, establecimientoId: anterior.establecimientoId,
      entidad: 'documentoArchivo', entidadId: id, accion: 'update',
      usuarioId: responsable?.trim() || undefined, createdAt: ahora, updatedAt: ahora,
      cambios: {
        categoria: { anterior: anterior.categoria, posterior: actualizado.categoria },
        proveedores: { anterior: anterior.proveedorIds, posterior: actualizado.proveedorIds },
        materiasPrimas: { anterior: anterior.materiaPrimaIds, posterior: actualizado.materiaPrimaIds },
        productosTerminados: { anterior: anterior.productoTerminadoIds, posterior: actualizado.productoTerminadoIds },
        lotes: { anterior: anterior.loteIds, posterior: actualizado.loteIds },
      },
    });
    return actualizado;
  })();
  const [resultado] = await Promise.all([tarea, tx.done]);
  return resultado;
}

/** Elimina definitivamente el archivo (libera espacio) dejando constancia en auditoría. */
export async function eliminarDocumento(id: string, responsable?: string): Promise<void> {
  const { empresaId } = await ambito();
  const db = await getDB();
  const tx = db.transaction(['documentosArchivo', 'auditLog'] as const, 'readwrite');
  const tarea = (async () => {
    const anterior = await tx.objectStore('documentosArchivo').get(id);
    if (!anterior || anterior.deletedAt || anterior.empresaId !== empresaId) throw new Error('No se encontró el documento en esta empresa.');
    const ahora = new Date().toISOString();
    await tx.objectStore('documentosArchivo').delete(id);
    await tx.objectStore('auditLog').add({
      id: crypto.randomUUID(), empresaId, establecimientoId: anterior.establecimientoId,
      entidad: 'documentoArchivo', entidadId: id, accion: 'delete',
      usuarioId: responsable?.trim() || undefined, createdAt: ahora, updatedAt: ahora,
      cambios: { nombre: { anterior: anterior.nombre, posterior: null }, tamanoBytes: { anterior: anterior.tamanoBytes, posterior: 0 } },
    });
  })();
  await Promise.all([tarea, tx.done]);
}

/** Descarga el archivo con su nombre y tipo originales. */
export function descargarDocumento(doc: DocumentoArchivo): void {
  const bytes = Uint8Array.from(atob(doc.contenidoBase64), c => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: doc.tipoMime || 'application/octet-stream' }));
  const enlace = document.createElement('a');
  enlace.href = url;
  enlace.download = doc.nombre;
  enlace.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** URL data: para previsualizar imágenes y PDF en el visor. */
export function urlVistaPrevia(doc: DocumentoArchivo): string {
  return `data:${doc.tipoMime};base64,${doc.contenidoBase64}`;
}

export const esPrevisualizable = (doc: DocumentoArchivo) =>
  doc.tipoMime.startsWith('image/') || doc.tipoMime === 'application/pdf';

/**
 * Migra los adjuntos antiguos (proveedor.adjuntos, materiaPrima.fichaTecnica /
 * fotografia y entrada.adjuntos) al almacén documental. Es idempotente: si el
 * documento ya existe (mismo origen, origenId y nombre) se omite. Los campos
 * antiguos se conservan para no romper exportaciones existentes.
 */
export async function migrarAdjuntosLegados(): Promise<number> {
  const { empresaId } = await ambito();
  const db = await getDB();
  const [proveedores, materias, entradas, existentes] = await Promise.all([
    db.getAllFromIndex('proveedores', 'by-empresa', empresaId),
    db.getAllFromIndex('materiasPrimas', 'by-empresa', empresaId),
    db.getAllFromIndex('entradas', 'by-empresa', empresaId),
    documentosArchivoRepository.findByEmpresa(empresaId),
  ]);
  const yaExiste = new Set(existentes.filter(d => !d.deletedAt).map(d => `${d.origen}|${d.origenId ?? ''}|${d.nombre}`));
  const ahora = new Date().toISOString();
  const nuevos: DocumentoArchivo[] = [];
  const anadir = (doc: Omit<DocumentoArchivo, 'id' | 'empresaId' | 'createdAt' | 'updatedAt'>) => {
    const clave = `${doc.origen}|${doc.origenId ?? ''}|${doc.nombre}`;
    if (yaExiste.has(clave)) return;
    yaExiste.add(clave);
    nuevos.push({ ...doc, id: crypto.randomUUID(), empresaId, createdAt: ahora, updatedAt: ahora });
  };
  const tamano = (b64: string) => Math.round((b64.length * 3) / 4);

  for (const p of proveedores) {
    if (p.deletedAt) continue;
    for (const adj of p.adjuntos ?? []) {
      anadir({
        categoria: 'documentacion_proveedor', nombre: adj.nombre, tipoMime: 'application/octet-stream',
        tamanoBytes: tamano(adj.contenidoBase64), contenidoBase64: adj.contenidoBase64,
        proveedorIds: [p.id], materiaPrimaIds: [], productoTerminadoIds: [], loteIds: [],
        origen: 'proveedor', origenId: p.id,
      });
    }
  }
  for (const m of materias) {
    if (m.deletedAt) continue;
    if (m.fichaTecnica) {
      anadir({
        categoria: 'ficha_tecnica', nombre: m.fichaTecnica.nombre, tipoMime: 'application/octet-stream',
        tamanoBytes: tamano(m.fichaTecnica.datos), contenidoBase64: m.fichaTecnica.datos,
        proveedorIds: [], materiaPrimaIds: [m.id], productoTerminadoIds: [], loteIds: [],
        origen: 'materia_prima', origenId: m.id,
      });
    }
    if (m.fotografia) {
      anadir({
        categoria: 'fotografia', nombre: m.fotografia.nombre, tipoMime: 'application/octet-stream',
        tamanoBytes: tamano(m.fotografia.datos), contenidoBase64: m.fotografia.datos,
        proveedorIds: [], materiaPrimaIds: [m.id], productoTerminadoIds: [], loteIds: [],
        origen: 'materia_prima', origenId: m.id,
      });
    }
  }
  for (const e of entradas as Entrada[]) {
    if (e.deletedAt) continue;
    for (const adj of e.adjuntos ?? []) {
      anadir({
        categoria: inferirCategoria(adj.nombre), nombre: adj.nombre, tipoMime: 'application/octet-stream',
        tamanoBytes: tamano(adj.datos), contenidoBase64: adj.datos,
        establecimientoId: e.establecimientoId,
        proveedorIds: [e.proveedorId], materiaPrimaIds: [e.materiaPrimaId], productoTerminadoIds: [], loteIds: [],
        entradaId: e.id, origen: 'entrada', origenId: e.id,
      });
    }
  }
  if (!nuevos.length) return 0;
  const tx = db.transaction(['documentosArchivo', 'auditLog'] as const, 'readwrite');
  const tarea = (async () => {
    for (const doc of nuevos) await tx.objectStore('documentosArchivo').add(doc);
    await tx.objectStore('auditLog').add({
      id: crypto.randomUUID(), empresaId, entidad: 'documentoArchivo', entidadId: 'migracion',
      accion: 'create', createdAt: ahora, updatedAt: ahora,
      cambios: { migrados: { anterior: 0, posterior: nuevos.length } },
    });
  })();
  await Promise.all([tarea, tx.done]);
  return nuevos.length;
}

/** Documentos relacionados con una entidad (proveedor, materia prima o lote). */
export async function documentosDeEntidad(tipo: 'proveedor' | 'materiaPrima' | 'lote', id: string): Promise<DocumentoEnriquecido[]> {
  const filtros: FiltrosDocumentos = tipo === 'proveedor'
    ? { proveedorId: id }
    : tipo === 'materiaPrima' ? { materiaPrimaId: id } : { loteId: id };
  return listarDocumentos(filtros);
}

export type { Lote, MateriaPrima, ProductoTerminado, Proveedor } from '@/db/schema';
