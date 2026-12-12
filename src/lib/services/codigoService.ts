import { getDB } from '@/db/connection';
import type { Lote, MateriaPrima, ProductoTerminado } from '@/db/schema';
import { generarCodigoInterno } from '@/services/stockService';
import { ambitoInventario } from './empresaHelper';

/**
 * Códigos de barras y QR (módulo 12).
 *
 * Cada lote y producto terminado lleva un `codigoInterno` único (SG-LT-… / SG-PT-…)
 * que se imprime en su etiqueta. Al leerlo (cámara, escáner USB o búsqueda manual)
 * se resuelve directamente a la ficha correspondiente.
 */

export type TipoCodigo = 'lote' | 'productoTerminado' | 'materiaPrima';

export interface ResultadoCodigo {
  tipo: TipoCodigo;
  id: string;
  /** Ruta de la ficha correspondiente (con el parámetro que abre el diálogo). */
  ruta: string;
  titulo: string;
  detalle: string;
}

export interface EtiquetaItem {
  tipo: 'lote' | 'productoTerminado';
  id: string;
  codigoInterno: string;
  producto: string;
  numeroLote: string;
  fechaEntrada: string; // ISO date (entrada del lote o elaboración del producto)
  fechaVencimiento?: string; // ISO date
  tipoFecha?: 'caducidad' | 'consumo_preferente';
  cantidadActual: number;
  unidad: string;
  establecimiento: string;
}

const normalizarCodigo = (s: string) => s.trim().toUpperCase().replace(/\s+/g, '');

async function ambito() {
  const a = await ambitoInventario();
  if (!a.empresa) throw new Error('Crea o selecciona una empresa en Empresas y establecimientos.');
  return { ...a, empresaId: a.empresa.id };
}

/** Rellena el código interno de los lotes/productos antiguos que aún no lo tienen. */
async function asegurarCodigos(empresaId: string): Promise<void> {
  const db = await getDB();
  const [lotes, productos] = await Promise.all([
    db.getAllFromIndex('lotes', 'by-empresa', empresaId),
    db.getAllFromIndex('productosTerminados', 'by-empresa', empresaId),
  ]);
  const ocupados = new Set<string>([
    ...lotes.map(l => l.codigoInterno).filter((c): c is string => !!c),
    ...productos.map(p => p.codigoInterno).filter((c): c is string => !!c),
  ]);
  const nuevo = (tipo: 'LT' | 'PT') => {
    let c = generarCodigoInterno(tipo);
    while (ocupados.has(c)) c = generarCodigoInterno(tipo);
    ocupados.add(c);
    return c;
  };
  const tx = db.transaction(['lotes', 'productosTerminados'] as const, 'readwrite');
  const ahora = new Date().toISOString();
  const tareas: Promise<unknown>[] = [];
  for (const l of lotes) {
    if (!l.codigoInterno && !l.deletedAt) tareas.push(tx.objectStore('lotes').put({ ...l, codigoInterno: nuevo('LT'), updatedAt: ahora }));
  }
  for (const p of productos) {
    if (!p.codigoInterno && !p.deletedAt) tareas.push(tx.objectStore('productosTerminados').put({ ...p, codigoInterno: nuevo('PT'), updatedAt: ahora }));
  }
  if (tareas.length) await Promise.all([...tareas, tx.done]);
}

/** Catálogo para la página de etiquetas: lotes y productos terminados del ámbito, con su código. */
export async function catalogoEtiquetas() {
  const { empresaId, establecimientos, incluye } = await ambito();
  await asegurarCodigos(empresaId);
  const db = await getDB();
  const [lotes, productos, materias] = await Promise.all([
    db.getAllFromIndex('lotes', 'by-empresa', empresaId),
    db.getAllFromIndex('productosTerminados', 'by-empresa', empresaId),
    db.getAllFromIndex('materiasPrimas', 'by-empresa', empresaId),
  ]);
  const nombreMateria = new Map(materias.map(m => [m.id, m.nombre]));
  const nombreSede = new Map(establecimientos.map(s => [s.id, s.nombre]));
  const items: EtiquetaItem[] = [
    ...lotes.filter(l => !l.deletedAt && incluye(l)).map(l => ({
      tipo: 'lote' as const, id: l.id, codigoInterno: l.codigoInterno ?? '',
      producto: nombreMateria.get(l.materiaPrimaId) ?? 'Producto no disponible',
      numeroLote: l.numeroLote, fechaEntrada: l.fechaEntrada, fechaVencimiento: l.fechaCaducidad,
      tipoFecha: l.tipoFecha, cantidadActual: l.cantidadActual, unidad: l.unidad,
      establecimiento: nombreSede.get(l.establecimientoId) ?? 'Sin establecimiento',
    })),
    ...productos.filter(p => !p.deletedAt && incluye(p)).map(p => ({
      tipo: 'productoTerminado' as const, id: p.id, codigoInterno: p.codigoInterno ?? '',
      producto: p.nombre, numeroLote: p.numeroLote, fechaEntrada: p.fechaElaboracion,
      fechaVencimiento: p.fechaCaducidad, cantidadActual: p.cantidadActual, unidad: p.unidad,
      establecimiento: nombreSede.get(p.establecimientoId) ?? 'Sin establecimiento',
    })),
  ];
  items.sort((a, b) => a.producto.localeCompare(b.producto, 'es') || a.numeroLote.localeCompare(b.numeroLote, 'es'));
  return { items, establecimientos };
}

/**
 * Resuelve un código leído (QR interno, EAN de la materia prima o número de lote)
 * a la ficha correspondiente. Devuelve null si no se encuentra en el ámbito actual.
 */
export async function resolverCodigo(entrada: string): Promise<ResultadoCodigo | null> {
  const codigo = normalizarCodigo(entrada);
  if (!codigo) return null;
  const { empresaId, incluye } = await ambito();
  await asegurarCodigos(empresaId);
  const db = await getDB();
  const [lotes, productos, materias] = await Promise.all([
    db.getAllFromIndex('lotes', 'by-empresa', empresaId),
    db.getAllFromIndex('productosTerminados', 'by-empresa', empresaId),
    db.getAllFromIndex('materiasPrimas', 'by-empresa', empresaId),
  ]);

  const lote = lotes.find(l => !l.deletedAt && incluye(l) && normalizarCodigo(l.codigoInterno ?? '') === codigo);
  if (lote) {
    const mp = materias.find(m => m.id === lote.materiaPrimaId);
    return {
      tipo: 'lote', id: lote.id, ruta: `/lotes?lote=${encodeURIComponent(lote.id)}`,
      titulo: `Lote ${lote.numeroLote}`,
      detalle: `${mp?.nombre ?? 'Producto no disponible'} · ${lote.cantidadActual} ${lote.unidad} · vence ${lote.fechaCaducidad}`,
    };
  }
  const producto = productos.find(p => !p.deletedAt && incluye(p) && normalizarCodigo(p.codigoInterno ?? '') === codigo);
  if (producto) {
    return {
      tipo: 'productoTerminado', id: producto.id, ruta: `/movimientos?producto=${encodeURIComponent(producto.id)}`,
      titulo: `Producto terminado ${producto.numeroLote}`,
      detalle: `${producto.nombre} · ${producto.cantidadActual} ${producto.unidad}${producto.fechaCaducidad ? ` · vence ${producto.fechaCaducidad}` : ''}`,
    };
  }
  const materia = materias.find(m => !m.deletedAt && m.ean && normalizarCodigo(m.ean) === codigo);
  if (materia) {
    return {
      tipo: 'materiaPrima', id: materia.id, ruta: `/materias-primas?materia=${encodeURIComponent(materia.id)}`,
      titulo: materia.nombre,
      detalle: `Materia prima · EAN ${materia.ean}`,
    };
  }
  // Último recurso: número de lote del proveedor (si es único en el ámbito)
  const porNumero = lotes.filter(l => !l.deletedAt && incluye(l) && normalizarCodigo(l.numeroLote) === codigo);
  if (porNumero.length === 1) {
    const l = porNumero[0];
    const mp = materias.find(m => m.id === l.materiaPrimaId);
    return {
      tipo: 'lote', id: l.id, ruta: `/lotes?lote=${encodeURIComponent(l.id)}`,
      titulo: `Lote ${l.numeroLote}`,
      detalle: `${mp?.nombre ?? 'Producto no disponible'} · ${l.cantidadActual} ${l.unidad} · vence ${l.fechaCaducidad}`,
    };
  }
  return null;
}

export type { Lote, MateriaPrima, ProductoTerminado };
