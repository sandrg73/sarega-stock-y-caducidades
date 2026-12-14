import { getDB } from '@/db/connection';
import type { MateriaPrima } from '@/db/schema';
import { ambitoInventario, getCurrentEmpresaId } from './empresaHelper';
import { registrarAccion } from './auditoriaService';
import { recetaService, calcularRecetaMaestra } from './recetaService';
import type { Receta } from './recetaService';
import { ordenElaboracionService } from './ordenElaboracionService';
import type { OrdenElaboracion } from './ordenElaboracionService';
import { CLAVES_NUTRIENTES, NUTRIENTES } from '@/lib/nutricion';
import type { Nutriente } from '@/lib/nutricion';
import { GRUPOS_ALERGENOS } from '@/lib/alergenos';
import type { MapaAlergenos } from './alergenoService';

/**
 * Valoración nutricional de menús para colectividades (módulo 28, opcional).
 *
 * Permite planificar menús diarios, semanales y mensuales (escolares,
 * escuelas infantiles, residencias y dietas especiales) a partir de las
 * recetas maestras, y calcular su composición nutricional por plato, por
 * comida, por día, por semana, por comensal y por grupo de edad.
 *
 * Los valores de referencia y objetivos se CONFIGURAN por colectivo
 * destinatario, identificando siempre la fuente y la versión utilizadas.
 * Este módulo NUNCA inventa recomendaciones nutricionales ni requisitos
 * legales: si un objetivo no está configurado, no se muestra ninguna
 * desviación. Los nutrientes desconocidos se señalan como tales y los
 * totales quedan marcados como parciales.
 *
 * Los menús se relacionan con las recetas maestras, las órdenes de
 * elaboración y el inventario (listado de compras agregado).
 *
 * Persistencia: almacén `configuracion` (clave `menus_colectividades`),
 * por empresa, igual que recetas y órdenes.
 */

export type TipoMenu = 'diario' | 'semanal' | 'mensual' | 'escolar' | 'escuela_infantil' | 'residencia' | 'dieta_especial';

export const TIPOS_MENU: { id: TipoMenu; etiqueta: string }[] = [
  { id: 'diario', etiqueta: 'Menú diario' },
  { id: 'semanal', etiqueta: 'Menú semanal' },
  { id: 'mensual', etiqueta: 'Menú mensual' },
  { id: 'escolar', etiqueta: 'Menú escolar' },
  { id: 'escuela_infantil', etiqueta: 'Escuela infantil' },
  { id: 'residencia', etiqueta: 'Residencia' },
  { id: 'dieta_especial', etiqueta: 'Dieta especial' },
];

export const etiquetaTipoMenu = (t: TipoMenu): string => TIPOS_MENU.find(x => x.id === t)?.etiqueta ?? t;

/** Comida del día (desayuno, almuerzo, comida, merienda, cena…). */
export interface PlatoMenu {
  recetaId: string;
  /** Número de raciones de este plato por comensal (1 = una ración de la receta). */
  racionesPorComensal: number;
}

export interface ComidaMenu {
  nombre: string;
  platos: PlatoMenu[];
}

export interface DiaMenu {
  /** Fecha ISO (YYYY-MM-DD) del día del menú. */
  fecha: string;
  comidas: ComidaMenu[];
}

/** Objetivos nutricionales configurados por el usuario para un colectivo. */
export interface ObjetivosNutricionales {
  /** Energía objetivo por día (kcal). */
  energiaKcalDia?: number;
  /** Proteínas objetivo por día (g). */
  proteinasDia?: number;
  /** Fibra objetivo por día (g). */
  fibraDia?: number;
  /** Sal objetivo por día (g). */
  salDia?: number;
  /** Grasas objetivo por día (g). */
  grasasDia?: number;
  /** Hidratos objetivo por día (g). */
  hidratosDia?: number;
  /** Tolerancia (%) para considerar una desviación aceptable. */
  toleranciaPorcentaje?: number;
  /** Fuente documental de los objetivos (obligatoria si hay objetivos). */
  fuente?: string;
  /** Versión de la fuente utilizada. */
  versionFuente?: string;
  /** Responsable de la configuración. */
  responsable?: string;
}

export interface MenuColectividad {
  id: string;
  empresaId: string;
  nombre: string;
  tipo: TipoMenu;
  /** Colectivo destinatario (escolares 6-12 años, residentes, escuela infantil…). */
  colectivo?: string;
  /** Grupo de edad al que se refieren los objetivos, si procede. */
  grupoEdad?: string;
  /** Número de comensales previsto (para el listado de compras). */
  comensales?: number;
  dias: DiaMenu[];
  objetivos?: ObjetivosNutricionales;
  observaciones?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

export interface DatosMenu {
  nombre: string;
  tipo: TipoMenu;
  colectivo?: string;
  grupoEdad?: string;
  comensales?: number;
  dias: DiaMenu[];
  objetivos?: ObjetivosNutricionales;
  observaciones?: string;
}

/* ------------------------------ Cálculo ------------------------------ */

export interface ResultadoPlatoMenu {
  recetaId: string;
  codigo: string;
  nombre: string;
  racionesPorComensal: number;
  /** Nutrientes por comensal (precisión completa; undefined = desconocido). */
  nutrientes: Partial<Record<Nutriente, number>>;
  desconocidos: Nutriente[];
  completa: boolean;
  alergenos: MapaAlergenos;
}

export interface ResultadoComidaMenu {
  nombre: string;
  platos: ResultadoPlatoMenu[];
  nutrientes: Partial<Record<Nutriente, number>>;
  desconocidos: Nutriente[];
}

export interface ResultadoDiaMenu {
  fecha: string;
  comidas: ResultadoComidaMenu[];
  nutrientes: Partial<Record<Nutriente, number>>;
  desconocidos: Nutriente[];
  /** Distribución porcentual de la energía por macronutriente (%). */
  distribucionEnergia: { grasas?: number; hidratos?: number; proteinas?: number; fibra?: number };
}

export interface ValoracionMenu {
  menu: MenuColectividad;
  dias: ResultadoDiaMenu[];
  /** Media nutricional semanal/diaria (por día del periodo). */
  mediaDiaria: Partial<Record<Nutriente, number>>;
  /** Totales del periodo completo. */
  totalesPeriodo: Partial<Record<Nutriente, number>>;
  /** Totales por comensal y día ya están en mediaDiaria; por grupo de edad = mediaDiaria. */
  desviaciones: { nutriente: string; objetivo: number; valor: number; desviacionPorcentaje: number; dentroDeObjetivo: boolean }[];
  /** Frecuencia de grupos de alimentos (categorías de receta) en el periodo. */
  frecuenciaGrupos: { grupo: string; apariciones: number }[];
  /** Matriz de alérgenos del menú (agregada de todos los platos). */
  alergenosMenu: MapaAlergenos;
  /** Listado de compras agregado para los comensales previstos. */
  listadoCompras: { materiaPrimaId: string; nombre: string; cantidad: number; unidad: string }[];
  /** Órdenes de elaboración vinculadas a las recetas del menú. */
  ordenesRelacionadas: { codigo: string; recetaCodigo: string; estado: string; cantidadPrevista: number; unidadPrevista: string; origenMenuId?: string; origenMenuFecha?: string; origenMenuComida?: string }[];
  advertencias: string[];
  fuentesObjetivos?: string;
}

const redondear = (n: number) => Number(n.toFixed(9));

function sumarNutrientes(destino: Partial<Record<Nutriente, number>>, origen: Partial<Record<Nutriente, number>>, factor = 1) {
  for (const clave of CLAVES_NUTRIENTES) {
    const valor = origen[clave];
    if (valor !== undefined) destino[clave] = redondear((destino[clave] ?? 0) + valor * factor);
  }
}

function desconocidosDe(nutrientes: Partial<Record<Nutriente, number>>, origenes: Nutriente[][]): Nutriente[] {
  const set = new Set<Nutriente>();
  for (const lista of origenes) for (const c of lista) set.add(c);
  for (const clave of CLAVES_NUTRIENTES) if (nutrientes[clave] === undefined) set.add(clave);
  return [...set];
}

/**
 * Valora un menú: calcula la composición por plato, comida, día y periodo,
 * la media diaria, la distribución porcentual de la energía, la frecuencia
 * de grupos de alimentos, las desviaciones frente a los objetivos
 * configurados (nunca inventados), la matriz de alérgenos y el listado de
 * compras para los comensales previstos.
 */
export async function valorarMenu(menu: MenuColectividad): Promise<ValoracionMenu> {
  const [recetas, materias] = await Promise.all([recetaService.listarRecetas(), recetaService.materias()]);
  const recetasPorId = new Map(recetas.map(r => [r.id, r]));
  const materiasPorId = new Map(materias.map(m => [m.id, m]));
  const advertencias: string[] = [];

  const dias: ResultadoDiaMenu[] = [];
  const totalesPeriodo: Partial<Record<Nutriente, number>> = {};
  const frecuencia = new Map<string, number>();
  const compras = new Map<string, { materiaPrimaId: string; nombre: string; cantidad: number; unidad: string }>();
  const comensales = menu.comensales && menu.comensales > 0 ? menu.comensales : 1;

  // Agregación de alérgenos del menú (prioridad: ingrediente > trazas > contaminación > ausencia estricta > sin declarar).
  const alergenosMenu: MapaAlergenos = Object.fromEntries(GRUPOS_ALERGENOS.map(g => [g.codigo, 'ausencia_documentada'])) as MapaAlergenos;
  let hayPlatos = false;

  for (const dia of menu.dias) {
    const comidas: ResultadoComidaMenu[] = [];
    const nutrientesDia: Partial<Record<Nutriente, number>> = {};
    const desconocidosDia: Nutriente[][] = [];

    for (const comida of dia.comidas) {
      const platos: ResultadoPlatoMenu[] = [];
      const nutrientesComida: Partial<Record<Nutriente, number>> = {};
      const desconocidosComida: Nutriente[][] = [];

      for (const plato of comida.platos) {
        const receta = recetasPorId.get(plato.recetaId);
        if (!receta) {
          advertencias.push(`Día ${dia.fecha}: una receta del menú ya no existe y se ha omitido de la valoración.`);
          continue;
        }
        hayPlatos = true;
        const calculo = calcularRecetaMaestra(receta, recetasPorId, materiasPorId);
        const raciones = plato.racionesPorComensal > 0 ? plato.racionesPorComensal : 1;
        const porRacion = calculo.nutricional.porRacion ?? calculo.nutricional.totales;
        const nutrientesPlato: Partial<Record<Nutriente, number>> = {};
        sumarNutrientes(nutrientesPlato, porRacion, raciones);
        // Si la receta no tiene gramaje de ración, se usa el total de la
        // fórmula como una ración y se advierte expresamente.
        if (!calculo.nutricional.porRacion && receta.pesoRacion === undefined) {
          advertencias.push(`${receta.codigo} (${receta.nombre}): sin gramaje de ración; se valora la fórmula completa como una ración por comensal.`);
        }
        platos.push({
          recetaId: receta.id,
          codigo: receta.codigo,
          nombre: receta.nombre,
          racionesPorComensal: raciones,
          nutrientes: nutrientesPlato,
          desconocidos: calculo.nutricional.desconocidos,
          completa: calculo.nutricional.completa,
          alergenos: calculo.alergenos,
        });
        sumarNutrientes(nutrientesComida, nutrientesPlato);
        desconocidosComida.push(calculo.nutricional.desconocidos);

        const grupo = receta.categoria?.trim() || 'Sin categoría';
        frecuencia.set(grupo, (frecuencia.get(grupo) ?? 0) + 1);

        // Alérgenos del menú: cualquier plato con ingrediente manda.
        for (const g of GRUPOS_ALERGENOS) {
          const estadoPlato = calculo.alergenos[g.codigo];
          const actual = alergenosMenu[g.codigo];
          const prioridad: Record<string, number> = { ingrediente: 4, trazas: 3, contaminacion_cruzada: 2, sin_declarar: 1, ausencia_documentada: 0 };
          if (prioridad[estadoPlato] > prioridad[actual]) alergenosMenu[g.codigo] = estadoPlato;
          else if (estadoPlato === 'sin_declarar' && actual === 'ausencia_documentada') alergenosMenu[g.codigo] = 'sin_declarar';
        }

        // Listado de compras: materias primas finales × raciones × comensales × días.
        // det.cantidad es la cantidad de la fórmula completa de la receta; se
        // divide entre las raciones que rinde la receta para obtener la
        // cantidad por ración, y luego se escala a raciones × comensales.
        const racionesReceta = receta.raciones ?? 1;
        for (const det of calculo.detalle) {
          const cantidadTotal = (det.cantidad / racionesReceta) * raciones * comensales;
          const previo = compras.get(det.materiaPrimaId);
          if (previo) previo.cantidad = redondear(previo.cantidad + cantidadTotal);
          else compras.set(det.materiaPrimaId, { materiaPrimaId: det.materiaPrimaId, nombre: det.nombre, cantidad: redondear(cantidadTotal), unidad: det.unidad });
        }
      }

      sumarNutrientes(nutrientesDia, nutrientesComida);
      desconocidosDia.push(...desconocidosComida);
      comidas.push({
        nombre: comida.nombre,
        platos,
        nutrientes: nutrientesComida,
        desconocidos: desconocidosDe(nutrientesComida, desconocidosComida),
      });
    }

    sumarNutrientes(totalesPeriodo, nutrientesDia);
    const energia = nutrientesDia.energiaKcal;
    const distribucionEnergia: ResultadoDiaMenu['distribucionEnergia'] = {};
    if (energia !== undefined && energia > 0) {
      if (nutrientesDia.grasas !== undefined) distribucionEnergia.grasas = (nutrientesDia.grasas * 9 * 100) / energia;
      if (nutrientesDia.hidratos !== undefined) distribucionEnergia.hidratos = (nutrientesDia.hidratos * 4 * 100) / energia;
      if (nutrientesDia.proteinas !== undefined) distribucionEnergia.proteinas = (nutrientesDia.proteinas * 4 * 100) / energia;
      if (nutrientesDia.fibra !== undefined) distribucionEnergia.fibra = (nutrientesDia.fibra * 2 * 100) / energia;
    }
    dias.push({
      fecha: dia.fecha,
      comidas,
      nutrientes: nutrientesDia,
      desconocidos: desconocidosDe(nutrientesDia, desconocidosDia),
      distribucionEnergia,
    });
  }

  if (!hayPlatos) advertencias.push('El menú no contiene ningún plato valorable.');

  const mediaDiaria: Partial<Record<Nutriente, number>> = {};
  const nDias = dias.length || 1;
  for (const clave of CLAVES_NUTRIENTES) {
    if (totalesPeriodo[clave] !== undefined) mediaDiaria[clave] = redondear(totalesPeriodo[clave]! / nDias);
  }

  const desviaciones: ValoracionMenu['desviaciones'] = [];
  const obj = menu.objetivos;
  if (obj) {
    const tolerancia = obj.toleranciaPorcentaje ?? 10;
    const comparar = (nutriente: string, objetivo: number | undefined, valor: number | undefined) => {
      if (objetivo === undefined || valor === undefined || objetivo <= 0) return;
      const desviacion = ((valor - objetivo) / objetivo) * 100;
      desviaciones.push({
        nutriente, objetivo, valor,
        desviacionPorcentaje: redondear(desviacion),
        dentroDeObjetivo: Math.abs(desviacion) <= tolerancia,
      });
    };
    comparar('Energía (kcal/día)', obj.energiaKcalDia, mediaDiaria.energiaKcal);
    comparar('Proteínas (g/día)', obj.proteinasDia, mediaDiaria.proteinas);
    comparar('Fibra (g/día)', obj.fibraDia, mediaDiaria.fibra);
    comparar('Sal (g/día)', obj.salDia, mediaDiaria.sal);
    comparar('Grasas (g/día)', obj.grasasDia, mediaDiaria.grasas);
    comparar('Hidratos de carbono (g/día)', obj.hidratosDia, mediaDiaria.hidratos);
    if (!obj.fuente?.trim()) {
      advertencias.push('Los objetivos están configurados sin fuente documental identificada: las desviaciones deben interpretarse con cautela.');
    }
  }

  let ordenesRelacionadas: ValoracionMenu['ordenesRelacionadas'] = [];
  try {
    const ordenes = await ordenElaboracionService.listarOrdenes();
    const idsRecetas = new Set(menu.dias.flatMap(d => d.comidas.flatMap(c => c.platos.map(p => p.recetaId))));
    ordenesRelacionadas = ordenes
      .filter(o => o.origenMenuId === menu.id || idsRecetas.has(o.recetaId))
      .map(o => ({
        codigo: o.codigo, recetaCodigo: o.recetaCodigo, estado: o.estado,
        cantidadPrevista: o.cantidadPrevista, unidadPrevista: o.unidadPrevista,
        origenMenuId: o.origenMenuId, origenMenuFecha: o.origenMenuFecha, origenMenuComida: o.origenMenuComida,
      }));
  } catch { ordenesRelacionadas = []; }

  return {
    menu,
    dias,
    mediaDiaria,
    totalesPeriodo,
    desviaciones,
    frecuenciaGrupos: [...frecuencia.entries()].map(([grupo, apariciones]) => ({ grupo, apariciones })).sort((a, b) => b.apariciones - a.apariciones),
    alergenosMenu,
    listadoCompras: [...compras.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
    ordenesRelacionadas,
    advertencias,
    fuentesObjetivos: obj?.fuente ? `${obj.fuente}${obj.versionFuente ? ` (v. ${obj.versionFuente})` : ''}` : undefined,
  };
}

/* ------------------------------ Persistencia ------------------------------ */

const CLAVE_MENUS = 'menus_colectividades';

async function leerMenus(empresaId: string): Promise<MenuColectividad[]> {
  const db = await getDB();
  const todas = await db.getAllFromIndex('configuracion', 'by-empresa-clave', [empresaId, CLAVE_MENUS]);
  const registro = todas.find(r => !r.deletedAt);
  if (!registro) return [];
  try {
    const parsed = JSON.parse(registro.valor) as MenuColectividad[];
    return Array.isArray(parsed) ? parsed.filter(m => !m.deletedAt) : [];
  } catch { return []; }
}

async function guardarMenus(empresaId: string, menus: MenuColectividad[]): Promise<void> {
  const db = await getDB();
  const existentes = await db.getAllFromIndex('configuracion', 'by-empresa-clave', [empresaId, CLAVE_MENUS]);
  const ahora = new Date().toISOString();
  const previo = existentes.find(r => !r.deletedAt);
  const registro = {
    id: previo?.id ?? crypto.randomUUID(),
    empresaId, clave: CLAVE_MENUS,
    valor: JSON.stringify(menus),
    descripcion: 'Menús de colectividades (módulo 28)',
    createdAt: previo?.createdAt ?? ahora, updatedAt: ahora,
  };
  await db.put('configuracion', registro);
}

async function empresaIdActual(): Promise<string> {
  const id = await getCurrentEmpresaId();
  if (!id) throw new Error('Crea o selecciona una empresa en Empresas y establecimientos.');
  return id;
}

function validarDatosMenu(datos: DatosMenu): DatosMenu {
  if (!datos.nombre?.trim()) throw new Error('Indica el nombre del menú.');
  if (!datos.dias?.length) throw new Error('Añade al menos un día al menú.');
  for (const dia of datos.dias) {
    if (!dia.fecha) throw new Error('Cada día del menú necesita una fecha.');
    if (!dia.comidas?.length) throw new Error(`El día ${dia.fecha} no tiene comidas.`);
    for (const comida of dia.comidas) {
      if (!comida.nombre?.trim()) throw new Error(`Una comida del día ${dia.fecha} no tiene nombre.`);
      if (!comida.platos?.length) throw new Error(`La comida «${comida.nombre}» del día ${dia.fecha} no tiene platos.`);
      for (const plato of comida.platos) {
        if (!plato.recetaId) throw new Error(`Selecciona la receta de cada plato (${comida.nombre}, ${dia.fecha}).`);
        if (!Number.isFinite(plato.racionesPorComensal) || plato.racionesPorComensal <= 0) throw new Error('Las raciones por comensal deben ser mayores que cero.');
      }
    }
  }
  if (datos.comensales !== undefined && (!Number.isFinite(datos.comensales) || datos.comensales <= 0)) {
    throw new Error('El número de comensales debe ser mayor que cero.');
  }
  if (datos.objetivos) {
    const obj = datos.objetivos;
    for (const [valor, etiqueta] of [
      [obj.energiaKcalDia, 'Energía objetivo'], [obj.proteinasDia, 'Proteínas objetivo'],
      [obj.fibraDia, 'Fibra objetivo'], [obj.salDia, 'Sal objetivo'],
      [obj.grasasDia, 'Grasas objetivo'], [obj.hidratosDia, 'Hidratos objetivo'],
    ] as const) {
      if (valor !== undefined && (!Number.isFinite(valor) || valor < 0)) throw new Error(`${etiqueta}: introduce un número igual o mayor que cero.`);
    }
    if (obj.toleranciaPorcentaje !== undefined && (!Number.isFinite(obj.toleranciaPorcentaje) || obj.toleranciaPorcentaje < 0 || obj.toleranciaPorcentaje > 100)) {
      throw new Error('La tolerancia debe estar entre el 0 % y el 100 %.');
    }
    const hayObjetivos = [obj.energiaKcalDia, obj.proteinasDia, obj.fibraDia, obj.salDia, obj.grasasDia, obj.hidratosDia].some(v => v !== undefined);
    if (hayObjetivos && !obj.fuente?.trim()) {
      throw new Error('Los objetivos nutricionales exigen identificar la fuente y la versión utilizadas. Este módulo no inventa recomendaciones.');
    }
  }
  return { ...datos, nombre: datos.nombre.trim() };
}

export class MenuService {
  async listarMenus(): Promise<MenuColectividad[]> {
    const empresaId = await empresaIdActual();
    const menus = await leerMenus(empresaId);
    return menus.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async obtenerMenu(id: string): Promise<MenuColectividad | undefined> {
    const empresaId = await empresaIdActual();
    const menus = await leerMenus(empresaId);
    return menus.find(m => m.id === id);
  }

  async guardarMenu(datos: DatosMenu, id?: string): Promise<MenuColectividad> {
    const empresaId = await empresaIdActual();
    const menus = await leerMenus(empresaId);
    const anterior = id ? menus.find(m => m.id === id) : undefined;
    if (id && !anterior) throw new Error('No se encontró el menú.');
    const validados = validarDatosMenu(datos);
    const ahora = new Date().toISOString();
    const menu: MenuColectividad = {
      ...anterior, ...validados, empresaId,
      id: anterior?.id ?? crypto.randomUUID(),
      createdAt: anterior?.createdAt ?? ahora, updatedAt: ahora,
    };
    const siguientes = anterior ? menus.map(m => m.id === id ? menu : m) : [...menus, menu];
    await guardarMenus(empresaId, siguientes);
    await registrarAccion({
      empresaId, entidad: 'menu', entidadId: menu.id, accion: anterior ? 'update' : 'create',
      motivo: anterior ? 'Modificación del menú' : 'Alta del menú',
      cambios: {
        nombre: { anterior: anterior?.nombre ?? null, posterior: menu.nombre },
        tipo: { anterior: anterior?.tipo ?? null, posterior: menu.tipo },
        dias: { anterior: anterior?.dias.length ?? null, posterior: menu.dias.length },
      },
    });
    return menu;
  }

  async eliminarMenu(id: string): Promise<boolean> {
    const empresaId = await empresaIdActual();
    const menus = await leerMenus(empresaId);
    const menu = menus.find(m => m.id === id);
    if (!menu) return false;
    await guardarMenus(empresaId, menus.filter(m => m.id !== id));
    await registrarAccion({
      empresaId, entidad: 'menu', entidadId: id, accion: 'delete', motivo: 'Menú archivado',
      cambios: { nombre: { anterior: menu.nombre, posterior: null } },
    });
    return true;
  }

  /** Valora el menú indicado (carga el menú y calcula su composición). */
  async valorarMenuPorId(id: string): Promise<ValoracionMenu> {
    const menu = await this.obtenerMenu(id);
    if (!menu) throw new Error('No se encontró el menú.');
    return valorarMenu(menu);
  }

  /**
   * Genera las órdenes de elaboración de un día (o de todo el menú) desde
   * sus platos: una orden por plato, escalada a
   * racionesPorComensal × comensales. Cada orden conserva la versión exacta
   * de la receta y el enlace al menú (día y comida de origen). Si el menú no
   * tiene comensales previstos, se usa 1 comensal y se advierte en las
   * observaciones de la orden.
   */
  async generarOrdenesDesdeMenu(
    menuId: string,
    opciones: { establecimientoId: string; responsable: string; fecha?: string; soloFecha?: string },
  ): Promise<OrdenElaboracion[]> {
    if (!opciones.establecimientoId) throw new Error('Selecciona el establecimiento de las órdenes.');
    if (!opciones.responsable?.trim()) throw new Error('Indica el responsable de las elaboraciones.');
    const menu = await this.obtenerMenu(menuId);
    if (!menu) throw new Error('No se encontró el menú.');
    const recetas = await recetaService.listarRecetas();
    const recetasPorId = new Map(recetas.map(r => [r.id, r]));
    const comensales = menu.comensales && menu.comensales > 0 ? menu.comensales : 1;
    const sinComensales = !(menu.comensales && menu.comensales > 0);

    const dias = opciones.soloFecha ? menu.dias.filter(d => d.fecha === opciones.soloFecha) : menu.dias;
    if (!dias.length) throw new Error('El menú no tiene días para la fecha indicada.');

    const creadas: OrdenElaboracion[] = [];
    for (const dia of dias) {
      for (const comida of dia.comidas) {
        for (const plato of comida.platos) {
          const receta = recetasPorId.get(plato.recetaId);
          if (!receta) throw new Error(`Una receta del menú (${dia.fecha}, ${comida.nombre}) ya no existe: no se han generado las órdenes.`);
          if (!receta.pesoRacion || receta.pesoRacion <= 0) {
            throw new Error(`${receta.codigo} (${receta.nombre}) no tiene gramaje de ración: indícalo en la receta para generar la orden desde el menú.`);
          }
          const racionesTotales = plato.racionesPorComensal * comensales;
          const cantidadPrevista = racionesTotales * receta.pesoRacion;
          const fechaPrevista = opciones.fecha ?? `${dia.fecha}T09:00:00`;
          const orden = await ordenElaboracionService.crearOrden({
            establecimientoId: opciones.establecimientoId,
            recetaId: receta.id,
            fechaPrevista: new Date(fechaPrevista).toISOString(),
            responsable: opciones.responsable.trim(),
            cantidadPrevista,
            unidadPrevista: receta.unidadFinal ?? 'g',
            observaciones: `Generada desde el menú «${menu.nombre}» (${dia.fecha}, ${comida.nombre}): ${numeroTexto(racionesTotales)} ración(es) × ${comensales} comensal(es).${sinComensales ? ' El menú no tenía comensales previstos: se ha usado 1.' : ''}`,
            origenMenuId: menu.id,
            origenMenuNombre: menu.nombre,
            origenMenuFecha: dia.fecha,
            origenMenuComida: comida.nombre,
          });
          creadas.push(orden);
        }
      }
    }
    return creadas;
  }
}

function numeroTexto(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100).replace('.', ',');
}

export const menuService = new MenuService();

/** Etiquetas de nutrientes para las tablas de menús. */
export const ETIQUETAS_NUTRIENTES_MENU: { clave: Nutriente; nombre: string; unidad: string }[] =
  NUTRIENTES.map(([clave, nombre, unidad]) => ({ clave, nombre, unidad }));
