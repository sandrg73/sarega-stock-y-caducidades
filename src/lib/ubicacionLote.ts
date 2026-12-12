import type { Almacen, Establecimiento, Lote } from '@/db/schema';

type Referencia = Pick<Lote, 'almacenId' | 'zonaId'>;

export function ubicacionValida({ almacenId, zonaId }: Referencia, almacenes: readonly Almacen[]) {
  if (!almacenId) return !zonaId;
  const almacen = almacenes.find(a => a.id === almacenId);
  return !!almacen && (!zonaId || almacen.zonas.some(z => z.id === zonaId));
}

export function conUbicacionVisible(lote: Lote, sede?: Establecimiento) {
  const almacen = sede?.almacenes?.find(a => a.id === lote.almacenId);
  const zona = almacen?.zonas.find(z => z.id === lote.zonaId);
  const catalogo = lote.almacenId || lote.zonaId
    ? (almacen && (!lote.zonaId || zona) ? [almacen.nombre, zona?.nombre].filter(Boolean).join(' / ') : 'Ubicación de catálogo no disponible')
    : '';
  return { ...lote, ubicacionVisible: [catalogo, lote.ubicacion].filter(Boolean).join(' · ') };
}
