import { getDB } from '@/db/connection';
import type { DeclaracionAlergeno, Elaboracion, EstadoAlergeno, GrupoAlergeno, MateriaPrima, ProductoTerminado, Proveedor } from '@/db/schema';
import { GRUPOS_ALERGENOS, GRUPO_POR_CODIGO, codigoDesdeLegado } from '@/lib/alergenos';
import { ambitoInventario, getCurrentEmpresaId } from './empresaHelper';
import { suministra } from './materiaPrimaService';

/** Mapa completo de los 14 grupos con su estado efectivo (sin declarar = desconocido). */
export type MapaAlergenos = Record<GrupoAlergeno, EstadoAlergeno>;

export interface InformeProducto {
  tipo: 'materiaPrima' | 'productoTerminado';
  id: string;
  nombre: string;
  codigo?: string;
  mapa: MapaAlergenos;
  declaraciones: DeclaracionAlergeno[];
  ingredientes: number;
  trazas: number;
  contaminacionCruzada: number;
  ausenciaDocumentada: number;
  sinDeclarar: number;
  completo: boolean;
  proveedores: string[];
  detalle: string;
}

export interface InformeProveedor {
  proveedor: Proveedor;
  productos: InformeProducto[];
  ingredientes: number;
  trazas: number;
  contaminacionCruzada: number;
  ausenciaDocumentada: number;
  sinDeclarar: number;
  completo: boolean;
}

export interface ResumenAlergenos {
  totalMaterias: number;
  materiasCompletas: number;
  materiasIncompletas: number;
  totalProductos: number;
  productosCompletos: number;
  productosIncompletos: number;
  porGrupo: { grupo: GrupoAlergeno; nombre: string; ingredientes: number; trazas: number; contaminacionCruzada: number; ausenciaDocumentada: number; sinDeclarar: number }[];
}

/** Aportación de una materia prima final al estado de un grupo de alérgenos. */
export interface ContribucionAlergeno {
  materiaPrimaId: string;
  nombre: string;
  estado: EstadoAlergeno;
  /** Fuente documental de la declaración en la ficha técnica (si consta). */
  fuente?: string;
  fecha?: string;
  responsable?: string;
  /** Ruta de subrecetas por la que la materia prima llega a la receta. */
  ruta: string[];
}

/** Detalle completo de un grupo de alérgenos en una receta (módulo 24). */
export interface DetalleGrupoAlergeno {
  grupo: GrupoAlergeno;
  nombre: string;
  simbolo: string;
  /** Estado agregado según las reglas estrictas de herencia. */
  estado: EstadoAlergeno;
  /** Materias primas finales que declaran presencia (ingrediente). */
  comoIngrediente: ContribucionAlergeno[];
  /** Materias primas finales con posibles trazas declaradas. */
  conTrazas: ContribucionAlergeno[];
  /** Materias primas finales con riesgo de contaminación cruzada identificado. */
  conContaminacionCruzada: ContribucionAlergeno[];
  /** Materias primas finales que declaran ausencia documentada (con fuente). */
  conAusenciaDocumentada: ContribucionAlergeno[];
  /** Materias primas finales sin declaración (información desconocida). */
  sinDeclarar: ContribucionAlergeno[];
  /** Fuentes documentales que respaldan el estado agregado. */
  fuentes: string[];
}

/**
 * Foto histórica de alérgenos de una elaboración (módulo 24): copia
 * inmutable del mapa y del detalle por grupo en el momento de elaborar.
 * Nunca se recalcula cuando cambia la ficha técnica de una materia prima.
 */
export interface SnapshotAlergenos {
  /** Fecha ISO de la foto. */
  fecha: string;
  /** Mapa de los 14 grupos con su estado agregado. */
  mapa: MapaAlergenos;
  /** Detalle por grupo con materias primas finales, fuentes y rutas. */
  detalle: DetalleGrupoAlergeno[];
  /** Materias primas finales consideradas (sin duplicados). */
  materiasFinales: { materiaPrimaId: string; nombre: string; ruta: string[] }[];
}

/** Fila de la matriz de alérgenos por receta (módulo 24). */
export interface InformeRecetaAlergenos {
  recetaId: string;
  codigo: string;
  nombre: string;
  categoria?: string;
  version: number;
  fechaRevision: string;
  validada: boolean;
  mapa: MapaAlergenos;
  detalle: DetalleGrupoAlergeno[];
  ingredientes: number;
  trazas: number;
  contaminacionCruzada: number;
  ausenciaDocumentada: number;
  sinDeclarar: number;
  /** Completo solo si ningún grupo queda sin declarar. */
  completo: boolean;
  /** Materias primas finales (sin duplicados) con su ruta. */
  materiasFinales: { materiaPrimaId: string; nombre: string; ruta: string[] }[];
  /** Subrecetas utilizadas (directas e indirectas). */
  subrecetas: { recetaId: string; nombre: string; codigo: string }[];
}

const vacio = (): MapaAlergenos => Object.fromEntries(GRUPOS_ALERGENOS.map(g => [g.codigo, 'sin_declarar' as EstadoAlergeno])) as MapaAlergenos;

/** Normaliza declaraciones: un grupo por estado, sin duplicados; la ausencia exige fuente documental. */
export function normalizarDeclaraciones(declaraciones: DeclaracionAlergeno[] | undefined): DeclaracionAlergeno[] {
  if (!declaraciones) return [];
  const porGrupo = new Map<GrupoAlergeno, DeclaracionAlergeno>();
  for (const d of declaraciones) {
    if (!GRUPO_POR_CODIGO[d.grupo]) continue;
    if (d.estado === 'ausencia_documentada' && !d.fuente?.trim()) {
      throw new Error(`La ausencia de «${GRUPO_POR_CODIGO[d.grupo].nombre}» debe respaldarse con un documento (ficha técnica o declaración del proveedor).`);
    }
    porGrupo.set(d.grupo, {
      grupo: d.grupo,
      estado: d.estado,
      fuente: d.fuente?.trim() || undefined,
      fecha: d.fecha?.trim() || undefined,
      responsable: d.responsable?.trim() || undefined,
      notas: d.notas?.trim() || undefined,
    });
  }
  return GRUPOS_ALERGENOS.map(g => porGrupo.get(g.codigo)).filter((d): d is DeclaracionAlergeno => !!d);
}

/** Deriva el mapa de estados desde las declaraciones y, si no hay, desde los campos legados. */
export function mapaDesdeDeclaraciones(declaraciones: DeclaracionAlergeno[] | undefined, legado?: { alergenos?: string[]; trazas?: string[] }): MapaAlergenos {
  const mapa = vacio();
  if (declaraciones?.length) {
    for (const d of declaraciones) mapa[d.grupo] = d.estado;
    return mapa;
  }
  for (const nombre of legado?.alergenos ?? []) {
    const codigo = codigoDesdeLegado(nombre);
    if (codigo) mapa[codigo] = 'ingrediente';
  }
  for (const nombre of legado?.trazas ?? []) {
    const codigo = codigoDesdeLegado(nombre);
    if (codigo && mapa[codigo] === 'sin_declarar') mapa[codigo] = 'trazas';
  }
  return mapa;
}

/** Sincroniza los campos legados (alergenos/trazas) desde las declaraciones vigentes. */
export function sincronizarLegado(declaraciones: DeclaracionAlergeno[]): { alergenos: string[]; trazas: string[] } {
  return {
    alergenos: declaraciones.filter(d => d.estado === 'ingrediente').map(d => GRUPO_POR_CODIGO[d.grupo].nombre),
    trazas: declaraciones.filter(d => d.estado === 'trazas').map(d => GRUPO_POR_CODIGO[d.grupo].nombre),
  };
}

/**
 * Combina mapas con prioridad: ingrediente > trazas > contaminación cruzada >
 * ausencia documentada > sin declarar.
 *
 * Regla estricta de ausencia (módulo 24): la ausencia documentada solo se
 * afirma si TODOS los mapas la declaran; si alguna materia prima no declara
 * el grupo, el resultado es «sin declarar» (desconocido), nunca ausencia.
 */
export function combinarMapas(mapas: MapaAlergenos[]): MapaAlergenos {
  const resultado = vacio();
  const prioridad: Record<EstadoAlergeno, number> = { sin_declarar: 0, ausencia_documentada: 1, contaminacion_cruzada: 2, trazas: 3, ingrediente: 4 };
  for (const g of GRUPOS_ALERGENOS) {
    const codigo = g.codigo;
    if (mapas.length > 0 && mapas.every(m => m[codigo] === 'ausencia_documentada')) {
      resultado[codigo] = 'ausencia_documentada';
      continue;
    }
    for (const mapa of mapas) {
      if (prioridad[mapa[codigo]] > prioridad[resultado[codigo]]) resultado[codigo] = mapa[codigo];
    }
  }
  return resultado;
}

/**
 * Agrega los alérgenos de las materias primas finales de una receta
 * (módulo 24): para cada grupo devuelve el estado agregado y el detalle de
 * qué materias primas aportan cada estado, con su fuente documental y la
 * ruta de subrecetas por la que llegan a la receta.
 *
 * Reglas de agregación por grupo:
 * - Si alguna materia prima lo declara como ingrediente → `ingrediente`.
 * - Si no, si alguna declara posibles trazas → `trazas`.
 * - Si no, si alguna identifica riesgo de contaminación cruzada →
 *   `contaminacion_cruzada`.
 * - Solo si TODAS las materias primas finales declaran ausencia
 *   documentada (con fuente) → `ausencia_documentada`.
 * - En cualquier otro caso (alguna sin declarar) → `sin_declarar`
 *   (información desconocida): nunca se afirma la ausencia.
 */
export function agregarAlergenosReceta(
  finales: { materiaPrimaId: string; nombre: string; ruta: string[]; materia?: MateriaPrima }[],
): { mapa: MapaAlergenos; detalle: DetalleGrupoAlergeno[] } {
  const mapa = vacio();
  const detalle: DetalleGrupoAlergeno[] = GRUPOS_ALERGENOS.map(g => {
    const contribuciones: ContribucionAlergeno[] = finales.map(f => {
      const declaracion = f.materia?.declaracionesAlergenos?.find(d => d.grupo === g.codigo);
      const estado: EstadoAlergeno = f.materia
        ? mapaDesdeDeclaraciones(f.materia.declaracionesAlergenos, f.materia)[g.codigo]
        : 'sin_declarar';
      return {
        materiaPrimaId: f.materiaPrimaId,
        nombre: f.nombre,
        estado,
        fuente: declaracion?.fuente,
        fecha: declaracion?.fecha,
        responsable: declaracion?.responsable,
        ruta: f.ruta,
      };
    });
    const porEstado = (estado: EstadoAlergeno) => contribuciones.filter(c => c.estado === estado);
    const comoIngrediente = porEstado('ingrediente');
    const conTrazas = porEstado('trazas');
    const conContaminacionCruzada = porEstado('contaminacion_cruzada');
    const conAusenciaDocumentada = porEstado('ausencia_documentada');
    const sinDeclarar = porEstado('sin_declarar');

    let estadoAgregado: EstadoAlergeno;
    if (comoIngrediente.length) estadoAgregado = 'ingrediente';
    else if (conTrazas.length) estadoAgregado = 'trazas';
    else if (conContaminacionCruzada.length) estadoAgregado = 'contaminacion_cruzada';
    else if (finales.length > 0 && sinDeclarar.length === 0 && conAusenciaDocumentada.length === finales.length) estadoAgregado = 'ausencia_documentada';
    else estadoAgregado = 'sin_declarar';

    mapa[g.codigo] = estadoAgregado;
    const fuentes = [...new Set(
      contribuciones
        .filter(c => c.estado === estadoAgregado && c.fuente?.trim())
        .map(c => c.fuente!.trim()),
    )];
    return {
      grupo: g.codigo,
      nombre: g.nombre,
      simbolo: g.simbolo,
      estado: estadoAgregado,
      comoIngrediente,
      conTrazas,
      conContaminacionCruzada,
      conAusenciaDocumentada,
      sinDeclarar,
      fuentes,
    };
  });
  return { mapa, detalle };
}

function contar(mapa: MapaAlergenos) {
  const valores = Object.values(mapa);
  return {
    ingredientes: valores.filter(v => v === 'ingrediente').length,
    trazas: valores.filter(v => v === 'trazas').length,
    contaminacionCruzada: valores.filter(v => v === 'contaminacion_cruzada').length,
    ausenciaDocumentada: valores.filter(v => v === 'ausencia_documentada').length,
    sinDeclarar: valores.filter(v => v === 'sin_declarar').length,
  };
}

export class AlergenoService {
  private async getEmpresaId() {
    const id = await getCurrentEmpresaId();
    if (!id) throw new Error('Crea o selecciona una empresa en Empresas y establecimientos.');
    return id;
  }

  private async cargarTodo() {
    const { empresa, incluye } = await ambitoInventario();
    if (!empresa) throw new Error('Crea o selecciona una empresa en Empresas y establecimientos.');
    const db = await getDB();
    const [materias, proveedores, productos, elaboraciones] = await Promise.all([
      db.getAllFromIndex('materiasPrimas', 'by-empresa', empresa.id),
      db.getAllFromIndex('proveedores', 'by-empresa', empresa.id),
      db.getAllFromIndex('productosTerminados', 'by-empresa', empresa.id),
      db.getAllFromIndex('elaboraciones', 'by-empresa', empresa.id),
    ]);
    const visibles = <T extends { deletedAt?: string }>(arr: T[]) => arr.filter(x => !x.deletedAt);
    return {
      empresaId: empresa.id,
      materias: visibles(materias),
      proveedores: visibles(proveedores),
      productos: visibles(productos).filter(incluye),
      elaboraciones: visibles(elaboraciones).filter(incluye),
    };
  }

  /** Mapa efectivo de una materia prima (declaraciones vigentes o legado). */
  mapaMateria(materia: MateriaPrima): MapaAlergenos {
    return mapaDesdeDeclaraciones(materia.declaracionesAlergenos, materia);
  }

  /** Mapa efectivo de un producto terminado: declaración propia o herencia de su elaboración. */
  mapaProducto(producto: ProductoTerminado, elaboraciones: Elaboracion[], materias: MateriaPrima[]): MapaAlergenos {
    if (producto.declaracionesAlergenos?.length) return mapaDesdeDeclaraciones(producto.declaracionesAlergenos);
    const elaboracion = elaboraciones.find(e => e.id === producto.elaboracionId);
    if (!elaboracion) return vacio();
    const porId = new Map(materias.map(m => [m.id, m]));
    const mapas = elaboracion.ingredientes.map(ing => {
      const materia = porId.get(ing.materiaPrimaId);
      return materia ? this.mapaMateria(materia) : vacio();
    });
    return combinarMapas(mapas);
  }

  private informeMateria(materia: MateriaPrima, proveedores: Proveedor[]): InformeProducto {
    const mapa = this.mapaMateria(materia);
    const c = contar(mapa);
    const asociados = proveedores.filter(p => suministra(p, materia)).map(p => p.nombre);
    return {
      tipo: 'materiaPrima', id: materia.id, nombre: materia.nombre, codigo: materia.codigo,
      mapa, declaraciones: materia.declaracionesAlergenos ?? [], ...c,
      completo: c.sinDeclarar === 0, proveedores: asociados,
      detalle: c.sinDeclarar ? `${c.sinDeclarar} grupo(s) sin declarar: no se puede afirmar su ausencia.` : 'Declaración completa de los 14 grupos.',
    };
  }

  private informeProducto(producto: ProductoTerminado, elaboraciones: Elaboracion[], materias: MateriaPrima[], proveedores: Proveedor[]): InformeProducto {
    const mapa = this.mapaProducto(producto, elaboraciones, materias);
    const c = contar(mapa);
    const elaboracion = elaboraciones.find(e => e.id === producto.elaboracionId);
    const nombresProveedores = elaboracion
      ? [...new Set(elaboracion.ingredientes.flatMap(ing => {
          const materia = materias.find(m => m.id === ing.materiaPrimaId);
          return materia ? proveedores.filter(p => suministra(p, materia)).map(p => p.nombre) : [];
        }))]
      : [];
    return {
      tipo: 'productoTerminado', id: producto.id, nombre: producto.nombre, codigo: producto.numeroLote,
      mapa, declaraciones: producto.declaracionesAlergenos ?? [], ...c,
      completo: c.sinDeclarar === 0, proveedores: nombresProveedores,
      detalle: c.sinDeclarar ? `${c.sinDeclarar} grupo(s) sin declarar en los ingredientes: no se puede afirmar su ausencia.` : 'Declaración completa de los 14 grupos.',
    };
  }

  /** Informe de alérgenos por producto (materias primas y productos terminados). */
  async informeProductos(): Promise<InformeProducto[]> {
    const datos = await this.cargarTodo();
    const materias = datos.materias.map(m => this.informeMateria(m, datos.proveedores));
    const productos = datos.productos.map(p => this.informeProducto(p, datos.elaboraciones, datos.materias, datos.proveedores));
    return [...materias, ...productos].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }

  /** Informe de alérgenos por proveedor: productos suministrados y su declaración. */
  async informeProveedores(): Promise<InformeProveedor[]> {
    const datos = await this.cargarTodo();
    return datos.proveedores
      .map(proveedor => {
        const productos = datos.materias
          .filter(m => suministra(proveedor, m))
          .map(m => this.informeMateria(m, datos.proveedores))
          .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
        const suma = productos.reduce((acc, p) => ({
          ingredientes: acc.ingredientes + p.ingredientes,
          trazas: acc.trazas + p.trazas,
          contaminacionCruzada: acc.contaminacionCruzada + p.contaminacionCruzada,
          ausenciaDocumentada: acc.ausenciaDocumentada + p.ausenciaDocumentada,
          sinDeclarar: acc.sinDeclarar + p.sinDeclarar,
        }), { ingredientes: 0, trazas: 0, contaminacionCruzada: 0, ausenciaDocumentada: 0, sinDeclarar: 0 });
        return { proveedor, productos, ...suma, completo: productos.length > 0 && suma.sinDeclarar === 0 };
      })
      .sort((a, b) => a.proveedor.nombre.localeCompare(b.proveedor.nombre, 'es'));
  }

  /** Resumen general de cobertura documental de alérgenos. */
  async resumen(): Promise<ResumenAlergenos> {
    const datos = await this.cargarTodo();
    const materias = datos.materias.map(m => this.informeMateria(m, datos.proveedores));
    const productos = datos.productos.map(p => this.informeProducto(p, datos.elaboraciones, datos.materias, datos.proveedores));
    const porGrupo = GRUPOS_ALERGENOS.map(g => {
      const todos = [...materias, ...productos];
      return {
        grupo: g.codigo, nombre: g.nombre,
        ingredientes: todos.filter(p => p.mapa[g.codigo] === 'ingrediente').length,
        trazas: todos.filter(p => p.mapa[g.codigo] === 'trazas').length,
        contaminacionCruzada: todos.filter(p => p.mapa[g.codigo] === 'contaminacion_cruzada').length,
        ausenciaDocumentada: todos.filter(p => p.mapa[g.codigo] === 'ausencia_documentada').length,
        sinDeclarar: todos.filter(p => p.mapa[g.codigo] === 'sin_declarar').length,
      };
    });
    return {
      totalMaterias: materias.length,
      materiasCompletas: materias.filter(m => m.completo).length,
      materiasIncompletas: materias.filter(m => !m.completo).length,
      totalProductos: productos.length,
      productosCompletos: productos.filter(p => p.completo).length,
      productosIncompletos: productos.filter(p => !p.completo).length,
      porGrupo,
    };
  }

  /**
   * Matriz de alérgenos por receta maestra (módulo 24): hereda automáticamente
   * los alérgenos de todos los ingredientes y subrecetas, resolviendo hasta
   * las materias primas finales. Se deriva en tiempo de cálculo desde las
   * fichas técnicas vigentes: si cambia la declaración de una materia prima,
   * todas las recetas afectadas (directas o vía subrecetas) se actualizan
   * automáticamente, sin tocar las elaboraciones históricas.
   */
  async informeRecetas(): Promise<InformeRecetaAlergenos[]> {
    const { recetaService } = await import('./recetaService');
    const { resolverReceta } = await import('./recetaService');
    const recetas = await recetaService.listarRecetas();
    const materias = await recetaService.materias();
    const recetasPorId = new Map(recetas.map(r => [r.id, r]));
    const materiasPorId = new Map(materias.map(m => [m.id, m]));
    return recetas
      .map(receta => {
        const resolucion = resolverReceta(receta, recetasPorId, materiasPorId);
        const finales = resolucion.detalle.map(d => ({
          materiaPrimaId: d.materiaPrimaId,
          nombre: d.nombre,
          ruta: d.ruta,
          materia: materiasPorId.get(d.materiaPrimaId),
        }));
        const { mapa, detalle } = agregarAlergenosReceta(finales);
        const c = contar(mapa);
        const materiasFinalesMap = new Map<string, { materiaPrimaId: string; nombre: string; ruta: string[] }>();
        for (const f of finales) {
          if (!materiasFinalesMap.has(f.materiaPrimaId)) {
            materiasFinalesMap.set(f.materiaPrimaId, { materiaPrimaId: f.materiaPrimaId, nombre: f.nombre, ruta: f.ruta });
          }
        }
        return {
          recetaId: receta.id,
          codigo: receta.codigo,
          nombre: receta.nombre,
          categoria: receta.categoria,
          version: receta.version,
          fechaRevision: receta.fechaRevision,
          validada: !!receta.validada,
          mapa,
          detalle,
          ...c,
          completo: c.sinDeclarar === 0,
          materiasFinales: [...materiasFinalesMap.values()],
          subrecetas: resolucion.subrecetasUsadas.map(u => ({ recetaId: u.recetaId, nombre: u.nombre, codigo: u.codigo })),
        };
      })
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }

  /** Guarda la declaración de alérgenos de una materia prima (con auditoría). */
  async guardarDeclaracionMateria(materiaId: string, declaraciones: DeclaracionAlergeno[], responsable?: string): Promise<MateriaPrima> {
    const empresaId = await this.getEmpresaId();
    const normalizadas = normalizarDeclaraciones(declaraciones);
    const db = await getDB();
    const tx = db.transaction(['materiasPrimas', 'auditLog'] as const, 'readwrite');
    const tarea = (async () => {
      const anterior = await tx.objectStore('materiasPrimas').get(materiaId);
      if (!anterior || anterior.deletedAt || anterior.empresaId !== empresaId) throw new Error('No se encontró la materia prima en esta empresa.');
      const ahora = new Date().toISOString();
      const actualizada: MateriaPrima = {
        ...anterior,
        declaracionesAlergenos: normalizadas,
        ...sincronizarLegado(normalizadas),
        updatedAt: ahora,
      };
      await tx.objectStore('materiasPrimas').put(actualizada);
      await tx.objectStore('auditLog').add({
        id: crypto.randomUUID(), empresaId, entidad: 'materiaPrima', entidadId: materiaId, accion: 'update',
        usuarioId: responsable?.trim() || undefined, createdAt: ahora, updatedAt: ahora,
        cambios: {
          declaracionesAlergenos: {
            anterior: anterior.declaracionesAlergenos ?? null,
            posterior: normalizadas,
          },
        },
      });
      return actualizada;
    })();
    const [resultado] = await Promise.all([tarea, tx.done]);
    return resultado;
  }

  /** Guarda la declaración de alérgenos de un proveedor (con auditoría). */
  async guardarDeclaracionProveedor(proveedorId: string, declaraciones: DeclaracionAlergeno[], responsable?: string): Promise<Proveedor> {
    const empresaId = await this.getEmpresaId();
    const normalizadas = normalizarDeclaraciones(declaraciones);
    const db = await getDB();
    const tx = db.transaction(['proveedores', 'auditLog'] as const, 'readwrite');
    const tarea = (async () => {
      const anterior = await tx.objectStore('proveedores').get(proveedorId);
      if (!anterior || anterior.deletedAt || anterior.empresaId !== empresaId) throw new Error('No se encontró el proveedor en esta empresa.');
      const ahora = new Date().toISOString();
      const actualizado: Proveedor = { ...anterior, declaracionesAlergenos: normalizadas, updatedAt: ahora };
      await tx.objectStore('proveedores').put(actualizado);
      await tx.objectStore('auditLog').add({
        id: crypto.randomUUID(), empresaId, entidad: 'proveedor', entidadId: proveedorId, accion: 'update',
        usuarioId: responsable?.trim() || undefined, createdAt: ahora, updatedAt: ahora,
        cambios: {
          declaracionesAlergenos: {
            anterior: anterior.declaracionesAlergenos ?? null,
            posterior: normalizadas,
          },
        },
      });
      return actualizado;
    })();
    const [resultado] = await Promise.all([tarea, tx.done]);
    return resultado;
  }
}

export const alergenoService = new AlergenoService();
