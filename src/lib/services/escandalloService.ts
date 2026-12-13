import { getDB } from '@/db/connection';
import type { Entrada, Lote, MateriaPrima } from '@/db/schema';
import { ambitoInventario } from './empresaHelper';
import { recetaService, resolverReceta } from './recetaService';
import type { Receta } from './recetaService';
import { calcularEscandallo } from '@/lib/escandallo';
import type { DatosPrecios, Escandallo, OpcionesEscandallo } from '@/lib/escandallo';

/**
 * Servicio de escandallos económicos (módulo 23).
 *
 * El escandallo VIGENTE se deriva siempre en tiempo de cálculo desde los
 * precios actuales (lotes, recepciones aprobadas y fichas), por lo que se
 * actualiza automáticamente cuando cambian los precios de las materias
 * primas. El escandallo HISTÓRICO de cada elaboración es una copia
 * inmutable guardada en el momento de elaborar (`escandalloSnapshot`) y
 * nunca se recalcula.
 */

async function cargarDatosPrecios(): Promise<DatosPrecios> {
  const { empresa } = await ambitoInventario();
  if (!empresa) throw new Error('Crea o selecciona una empresa en Empresas y establecimientos.');
  const db = await getDB();
  const [lotes, entradas] = await Promise.all([
    db.getAllFromIndex('lotes', 'by-empresa', empresa.id),
    db.getAllFromIndex('entradas', 'by-empresa', empresa.id),
  ]);
  const lotesPorMateria = new Map<string, Lote[]>();
  for (const l of lotes.filter(x => !x.deletedAt)) {
    const lista = lotesPorMateria.get(l.materiaPrimaId) ?? [];
    lista.push(l);
    lotesPorMateria.set(l.materiaPrimaId, lista);
  }
  const entradasPorMateria = new Map<string, Entrada[]>();
  for (const e of entradas.filter(x => !x.deletedAt)) {
    const lista = entradasPorMateria.get(e.materiaPrimaId) ?? [];
    lista.push(e);
    entradasPorMateria.set(e.materiaPrimaId, lista);
  }
  return { lotesPorMateria, entradasPorMateria };
}

export class EscandalloService {
  /** Datos de compra (lotes y recepciones) del ámbito actual, para el motor. */
  async datosPrecios(): Promise<DatosPrecios> {
    return cargarDatosPrecios();
  }

  /**
   * Escandallo vigente de una receta: se calcula ahora mismo con los precios
   * actuales, así que refleja automáticamente cualquier cambio de precio.
   */
  async escandalloVigente(
    receta: Receta,
    recetasPorId: Map<string, Receta>,
    materiasPorId: Map<string, MateriaPrima>,
    opciones: OpcionesEscandallo = {},
  ): Promise<Escandallo> {
    const datos = await cargarDatosPrecios();
    const resolucion = resolverReceta(receta, recetasPorId, materiasPorId);
    return calcularEscandallo(receta, resolucion, materiasPorId, datos, opciones);
  }

  /** Escandallo vigente de la receta indicada (carga recetas y materias del ámbito). */
  async escandalloDeReceta(recetaId: string, opciones: OpcionesEscandallo = {}): Promise<Escandallo> {
    const [recetas, materias] = await Promise.all([recetaService.listarRecetas(), recetaService.materias()]);
    const receta = recetas.find(r => r.id === recetaId);
    if (!receta) throw new Error('No se encontró la receta.');
    return this.escandalloVigente(
      receta,
      new Map(recetas.map(r => [r.id, r])),
      new Map(materias.map(m => [m.id, m])),
      opciones,
    );
  }

  /** Escandallos vigentes de todas las recetas del ámbito (para informes). */
  async escandallosVigentes(): Promise<Escandallo[]> {
    const [recetas, materias] = await Promise.all([recetaService.listarRecetas(), recetaService.materias()]);
    const recetasPorId = new Map(recetas.map(r => [r.id, r]));
    const materiasPorId = new Map(materias.map(m => [m.id, m]));
    const datos = await cargarDatosPrecios();
    return recetas.map(r => calcularEscandallo(r, resolverReceta(r, recetasPorId, materiasPorId), materiasPorId, datos));
  }
}

export const escandalloService = new EscandalloService();
