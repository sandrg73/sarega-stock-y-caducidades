import { getDB } from '@/db/connection';
import { ambitoInventario } from './empresaHelper';
import { resolverCodigo } from './codigoService';

/**
 * Buscador rápido global (módulo 18, ampliado).
 * Busca en proveedores, materias primas, lotes, entradas, recetas maestras,
 * órdenes de elaboración, menús de colectividades, productos terminados y
 * documentos del ámbito actual (empresa y establecimiento seleccionados) y
 * devuelve rutas directas a cada ficha.
 */

export type TipoResultadoBusqueda =
  | 'proveedor'
  | 'materiaPrima'
  | 'lote'
  | 'entrada'
  | 'receta'
  | 'orden'
  | 'menu'
  | 'productoTerminado'
  | 'documento';

export interface ResultadoBusqueda {
  tipo: TipoResultadoBusqueda;
  id: string;
  titulo: string;
  detalle: string;
  ruta: string;
}

const normalizar = (s: string) =>
  s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

const ETIQUETA_TIPO: Record<TipoResultadoBusqueda, string> = {
  proveedor: 'Proveedor',
  materiaPrima: 'Materia prima',
  lote: 'Lote',
  entrada: 'Entrada',
  receta: 'Receta maestra',
  orden: 'Orden de elaboración',
  menu: 'Menú',
  productoTerminado: 'Producto terminado',
  documento: 'Documento',
};

export { ETIQUETA_TIPO };

interface RecetaBuscable {
  id: string;
  codigo?: string;
  nombre?: string;
  categoria?: string;
  deletedAt?: string;
}

interface OrdenBuscable {
  id: string;
  codigo?: string;
  recetaCodigo?: string;
  recetaNombre?: string;
  responsable?: string;
  loteProductoTerminado?: string;
  estado?: string;
  establecimientoId?: string;
  deletedAt?: string;
}

interface MenuBuscable {
  id: string;
  nombre?: string;
  tipo?: string;
  colectivo?: string;
  grupoEdad?: string;
  deletedAt?: string;
}

/** Busca coincidencias parciales (sin distinguir mayúsculas ni acentos) en el ámbito actual. */
export async function buscarGlobal(texto: string, limite = 16): Promise<ResultadoBusqueda[]> {
  const termino = normalizar(texto.trim());
  if (termino.length < 2) return [];

  const ambito = await ambitoInventario();
  if (!ambito.empresa) return [];
  const empresaId = ambito.empresa.id;
  const incluye = ambito.incluye;

  const db = await getDB();
  const [proveedores, materias, lotes, entradas, productos, documentosArchivo, configuraciones] = await Promise.all([
    db.getAllFromIndex('proveedores', 'by-empresa', empresaId),
    db.getAllFromIndex('materiasPrimas', 'by-empresa', empresaId),
    db.getAllFromIndex('lotes', 'by-empresa', empresaId),
    db.getAllFromIndex('entradas', 'by-empresa', empresaId),
    db.getAllFromIndex('productosTerminados', 'by-empresa', empresaId),
    db.getAllFromIndex('documentosArchivo', 'by-empresa', empresaId),
    db.getAllFromIndex('configuracion', 'by-empresa', empresaId),
  ]);

  const nombreMateria = new Map(materias.map(m => [m.id, m.nombre]));
  const nombreProveedor = new Map(proveedores.map(p => [p.id, p.razonSocial || p.nombre]));
  const resultados: ResultadoBusqueda[] = [];

  const coincide = (campos: Array<string | undefined>) =>
    campos.some(c => c && normalizar(c).includes(termino));

  for (const p of proveedores) {
    if (p.deletedAt) continue;
    const titulo = p.razonSocial || p.nombre;
    if (coincide([p.codigo, titulo, p.nombreComercial, p.cif, p.registroSanitario, p.contacto, p.email])) {
      resultados.push({
        tipo: 'proveedor', id: p.id, titulo,
        detalle: [p.codigo, p.cif].filter(Boolean).join(' · ') || 'Proveedor',
        ruta: `/proveedores?proveedor=${encodeURIComponent(p.id)}`,
      });
    }
  }

  for (const m of materias) {
    if (m.deletedAt) continue;
    if (coincide([m.codigo, m.nombre, m.categoria, m.ean, m.marca])) {
      resultados.push({
        tipo: 'materiaPrima', id: m.id, titulo: m.nombre,
        detalle: [m.codigo, m.categoria, m.unidad].filter(Boolean).join(' · ') || 'Materia prima',
        ruta: `/materias-primas?materia=${encodeURIComponent(m.id)}`,
      });
    }
  }

  for (const l of lotes) {
    if (l.deletedAt || !incluye(l)) continue;
    const producto = nombreMateria.get(l.materiaPrimaId) ?? 'Producto no disponible';
    if (coincide([l.numeroLote, l.codigoInterno, producto, l.ubicacionVisible])) {
      resultados.push({
        tipo: 'lote', id: l.id, titulo: `Lote ${l.numeroLote}`,
        detalle: `${producto} · ${l.cantidadActual} ${l.unidad}`,
        ruta: `/lotes?lote=${encodeURIComponent(l.id)}`,
      });
    }
  }

  for (const e of entradas) {
    if (e.deletedAt || !incluye(e)) continue;
    const producto = nombreMateria.get(e.materiaPrimaId) ?? 'Producto no disponible';
    const proveedor = nombreProveedor.get(e.proveedorId) ?? 'Proveedor no disponible';
    if (coincide([e.loteInterno, e.numeroLoteFabricante, e.numeroFacturaAlbaran, producto, proveedor])) {
      resultados.push({
        tipo: 'entrada', id: e.id, titulo: `Entrada ${e.loteInterno}`,
        detalle: `${producto} · ${proveedor}`,
        ruta: `/entradas`,
      });
    }
  }

  // Productos terminados: se abren en Movimientos (donde se listan las
  // elaboraciones y productos) con el parámetro que los identifica.
  for (const p of productos) {
    if (p.deletedAt || !incluye(p)) continue;
    if (coincide([p.nombre, p.numeroLote, p.codigoInterno, p.cliente])) {
      resultados.push({
        tipo: 'productoTerminado', id: p.id, titulo: `${p.nombre} · Lote ${p.numeroLote}`,
        detalle: `${p.cantidadActual} ${p.unidad}${p.fechaCaducidad ? ` · vence ${p.fechaCaducidad}` : ''}`,
        ruta: `/movimientos?producto=${encodeURIComponent(p.id)}`,
      });
    }
  }

  // Documentos del almacén documental (módulo 13).
  for (const d of documentosArchivo) {
    if (d.deletedAt) continue;
    if (d.establecimientoId && !incluye({ empresaId, establecimientoId: d.establecimientoId })) continue;
    if (coincide([d.nombre, d.descripcion, d.categoria])) {
      resultados.push({
        tipo: 'documento', id: d.id, titulo: d.nombre,
        detalle: [d.categoria, d.descripcion].filter(Boolean).join(' · ') || 'Documento',
        ruta: `/documentos?documento=${encodeURIComponent(d.id)}`,
      });
    }
  }

  const leerConfig = (clave: string): unknown => {
    const registro = configuraciones.find(c => c.clave === clave && !c.deletedAt);
    if (!registro) return null;
    try { return JSON.parse(registro.valor) as unknown; } catch { return null; }
  };

  // Recetas maestras (módulo 22): se leen del almacén de configuración.
  const recetas = leerConfig('recetas_nutricionales');
  if (Array.isArray(recetas)) {
    for (const r of recetas as RecetaBuscable[]) {
      if (r.deletedAt) continue;
      if (coincide([r.codigo, r.nombre, r.categoria])) {
        resultados.push({
          tipo: 'receta', id: r.id, titulo: r.nombre ?? 'Receta maestra',
          detalle: [r.codigo, r.categoria].filter(Boolean).join(' · ') || 'Receta maestra',
          ruta: `/recetas?receta=${encodeURIComponent(r.id)}`,
        });
      }
    }
  }

  // Órdenes de elaboración (módulo 25).
  const ordenes = leerConfig('ordenes_elaboracion');
  if (Array.isArray(ordenes)) {
    for (const o of ordenes as OrdenBuscable[]) {
      if (o.deletedAt) continue;
      if (o.establecimientoId && !incluye({ empresaId, establecimientoId: o.establecimientoId })) continue;
      if (coincide([o.codigo, o.recetaCodigo, o.recetaNombre, o.responsable, o.loteProductoTerminado])) {
        resultados.push({
          tipo: 'orden', id: o.id, titulo: `Orden ${o.codigo ?? ''}`.trim(),
          detalle: [o.recetaCodigo, o.recetaNombre, o.estado].filter(Boolean).join(' · ') || 'Orden de elaboración',
          ruta: `/ordenes?orden=${encodeURIComponent(o.id)}`,
        });
      }
    }
  }

  // Menús de colectividades (módulo 28).
  const menus = leerConfig('menus_colectividades');
  if (Array.isArray(menus)) {
    for (const m of menus as MenuBuscable[]) {
      if (m.deletedAt) continue;
      if (coincide([m.nombre, m.tipo, m.colectivo, m.grupoEdad])) {
        resultados.push({
          tipo: 'menu', id: m.id, titulo: m.nombre ?? 'Menú de colectividades',
          detalle: [m.tipo, m.colectivo, m.grupoEdad].filter(Boolean).join(' · ') || 'Menú de colectividades',
          ruta: `/menus?menu=${encodeURIComponent(m.id)}`,
        });
      }
    }
  }

  return resultados.slice(0, limite);
}

/**
 * Si el texto parece un código completo (QR interno, EAN o número de lote exacto),
 * lo resuelve directamente a su ficha mediante el servicio de códigos.
 */
export async function resolverBusquedaRapida(texto: string) {
  return resolverCodigo(texto);
}
