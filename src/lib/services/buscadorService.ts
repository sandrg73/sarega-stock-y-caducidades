import { getDB } from '@/db/connection';
import { ambitoInventario } from './empresaHelper';
import { resolverCodigo } from './codigoService';

/**
 * Buscador rápido global (módulo 18).
 * Busca en proveedores, materias primas, lotes y entradas del ámbito actual
 * (empresa y establecimiento seleccionados) y devuelve rutas directas a cada ficha.
 */

export type TipoResultadoBusqueda = 'proveedor' | 'materiaPrima' | 'lote' | 'entrada' | 'receta';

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
};

export { ETIQUETA_TIPO };

/** Busca coincidencias parciales (sin distinguir mayúsculas ni acentos) en el ámbito actual. */
export async function buscarGlobal(texto: string, limite = 12): Promise<ResultadoBusqueda[]> {
  const termino = normalizar(texto.trim());
  if (termino.length < 2) return [];

  const ambito = await ambitoInventario();
  if (!ambito.empresa) return [];
  const empresaId = ambito.empresa.id;
  const incluye = ambito.incluye;

  const db = await getDB();
  const [proveedores, materias, lotes, entradas, configuraciones] = await Promise.all([
    db.getAllFromIndex('proveedores', 'by-empresa', empresaId),
    db.getAllFromIndex('materiasPrimas', 'by-empresa', empresaId),
    db.getAllFromIndex('lotes', 'by-empresa', empresaId),
    db.getAllFromIndex('entradas', 'by-empresa', empresaId),
    db.getAllFromIndex('configuracion', 'by-empresa-clave', [empresaId, 'recetas_nutricionales']),
  ]);

  const nombreMateria = new Map(materias.map(m => [m.id, m.nombre]));
  const nombreProveedor = new Map(proveedores.map(p => [p.id, p.razonSocial || p.nombre]));
  const resultados: ResultadoBusqueda[] = [];

  for (const p of proveedores) {
    if (p.deletedAt) continue;
    const titulo = p.razonSocial || p.nombre;
    const campos = [p.codigo, titulo, p.nombreComercial, p.cif, p.registroSanitario, p.contacto, p.email];
    if (campos.some(c => c && normalizar(c).includes(termino))) {
      resultados.push({
        tipo: 'proveedor', id: p.id, titulo,
        detalle: [p.codigo, p.cif].filter(Boolean).join(' · ') || 'Proveedor',
        ruta: `/proveedores?proveedor=${encodeURIComponent(p.id)}`,
      });
    }
  }

  for (const m of materias) {
    if (m.deletedAt) continue;
    const campos = [m.codigo, m.nombre, m.categoria, m.ean, m.marca];
    if (campos.some(c => c && normalizar(c).includes(termino))) {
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
    const campos = [l.numeroLote, l.codigoInterno, producto, l.ubicacionVisible];
    if (campos.some(c => c && normalizar(c).includes(termino))) {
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
    const campos = [e.loteInterno, e.numeroLoteFabricante, e.numeroFacturaAlbaran, producto, proveedor];
    if (campos.some(c => c && normalizar(c).includes(termino))) {
      resultados.push({
        tipo: 'entrada', id: e.id, titulo: `Entrada ${e.loteInterno}`,
        detalle: `${producto} · ${proveedor}`,
        ruta: `/entradas`,
      });
    }
  }

  // Recetas maestras (módulo 22): se leen del almacén de configuración.
  const registroRecetas = configuraciones.find(c => !c.deletedAt);
  if (registroRecetas) {
    try {
      const recetas = JSON.parse(registroRecetas.valor) as Array<{ id: string; codigo?: string; nombre?: string; categoria?: string; deletedAt?: string }>;
      for (const r of recetas) {
        if (r.deletedAt) continue;
        const campos = [r.codigo, r.nombre, r.categoria];
        if (campos.some(c => c && normalizar(c).includes(termino))) {
          resultados.push({
            tipo: 'receta', id: r.id, titulo: r.nombre ?? 'Receta maestra',
            detalle: [r.codigo, r.categoria].filter(Boolean).join(' · ') || 'Receta maestra',
            ruta: `/recetas?receta=${encodeURIComponent(r.id)}`,
          });
        }
      }
    } catch { /* el almacén de recetas no es crítico para el buscador */ }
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
