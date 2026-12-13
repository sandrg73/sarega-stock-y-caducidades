import { getDB } from '@/db/connection';
import type {
  DocumentoArchivo, Elaboracion, Empresa, Entrada, Establecimiento, Lote,
  MateriaPrima, Movimiento, ProductoTerminado, Proveedor,
} from '@/db/schema';
import { GRUPOS_ALERGENOS } from '@/lib/alergenos';
import { evaluarCaducidad, obtenerConfigSemaforo, motivoCaducidadTexto } from '@/lib/semaforoCaducidades';
import type { ConfigSemaforo, EvaluacionCaducidad } from '@/lib/semaforoCaducidades';
import { conUbicacionVisible } from '@/lib/ubicacionLote';
import { ambitoInventario } from './empresaHelper';
import { alergenoService } from './alergenoService';
import type { SnapshotAlergenos } from './alergenoService';
import { trazabilidadService } from './trazabilidadService';
import {
  calcularPerdidas, esMovimientoPerdida, etiquetaMovimiento, fechaMovimiento,
  valorMovimiento, DEFINICION_POR_SUBTIPO,
} from './movimientoService';
import type { ResumenPerdidas } from './movimientoService';
import { ETIQUETA_CATEGORIA } from './documentoService';
import { estadoNutricional, etiquetaProcedencia, validarComposicion } from '@/lib/nutricion';
import { calcularNutricionElaboracion } from './nutricionService';
import { calcularRecetaMaestra, recetaService } from './recetaService';
import { escandalloService } from './escandalloService';
import { ordenElaboracionService, etiquetaEstadoOrden } from './ordenElaboracionService';
import { menuService, valorarMenu, etiquetaTipoMenu } from './menuService';
import { construirFichaTecnica } from './fichaTecnicaService';
import { construirEtiquetaAlimentaria } from './etiquetadoService';
import { etiquetaMetodo } from '@/lib/escandallo';
import type { Escandallo } from '@/lib/escandallo';

/**
 * Informes y exportaciones (módulo 14).
 *
 * Recopila los datos de los 19 informes del ámbito actual (empresa y
 * establecimientos seleccionados) y los normaliza en un modelo común
 * (`InformeGenerado`) que consumen los exportadores PDF, Excel y CSV.
 * Los informes describen los registros existentes; no acreditan por sí
 * mismos el cumplimiento legal.
 */

export type TipoInforme =
  | 'inventario_general'
  | 'inventario_establecimiento'
  | 'inventario_almacen'
  | 'stock_lotes'
  | 'caducados'
  | 'proximos_caducar'
  | 'consumo_preferente'
  | 'entradas_salidas'
  | 'historico_movimientos'
  | 'proveedores'
  | 'alergenos'
  | 'trazabilidad'
  | 'retirada'
  | 'valoracion'
  | 'perdidas'
  | 'incidencias'
  | 'nutricion'
  | 'recetas'
  | 'escandallos'
  | 'ordenes_elaboracion'
  | 'fichas_etiquetas'
  | 'menus';

export interface FiltrosInforme {
  establecimientoId?: string;
  almacenId?: string;
  proveedorId?: string;
  materiaPrimaId?: string;
  loteId?: string;
  desde?: string; // ISO date
  hasta?: string; // ISO date
  diasAnticipacion?: number; // para «próximos a caducar»
  soloConStock?: boolean;
}

export interface ColumnaInforme {
  clave: string;
  titulo: string;
  ancho?: number; // mm en PDF / caracteres aprox. en Excel
  alineacion?: 'left' | 'center' | 'right';
  formato?: 'texto' | 'numero' | 'moneda' | 'fecha' | 'fechaHora';
}

export interface SeccionInforme {
  titulo: string;
  columnas: ColumnaInforme[];
  filas: Record<string, string | number | null>[];
  resumen?: { etiqueta: string; valor: string }[];
}

export interface InformeGenerado {
  tipo: TipoInforme;
  titulo: string;
  descripcion: string;
  empresa: Empresa;
  establecimientos: Establecimiento[];
  filtrosAplicados: { etiqueta: string; valor: string }[];
  generadoEn: string;
  secciones: SeccionInforme[];
  notas: string[];
}

export interface CatalogoInformes {
  empresa: Empresa;
  establecimientos: Establecimiento[];
  almacenes: { id: string; nombre: string; establecimientoId: string; establecimiento: string }[];
  proveedores: { id: string; nombre: string }[];
  materiasPrimas: { id: string; nombre: string }[];
  lotes: { id: string; etiqueta: string }[];
  configSemaforo: ConfigSemaforo;
}

const num = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 9 });
const mon = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
const redondear = (n: number) => Math.round(n * 100) / 100;

export const fmtNumero = (v: number | null | undefined) => v === null || v === undefined || !Number.isFinite(v) ? '—' : num.format(v);
export const fmtMoneda = (v: number | null | undefined) => v === null || v === undefined || !Number.isFinite(v) ? '—' : mon.format(v);
export const fmtFecha = (v: string | null | undefined) => {
  if (!v) return '—';
  const d = new Date(`${v.slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime()) ? v : d.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' });
};
export const fmtFechaHora = (v: string | null | undefined) => {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? v : d.toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

const ESTADO_SANITARIO: Record<string, string> = { apto: 'Apto', bloqueado: 'Bloqueado', retirado: 'Retirado' };
const ESTADO_LOTE: Record<string, string> = { disponible: 'Disponible', reservado: 'Reservado', consumido: 'Consumido', caducado: 'Caducado', merma: 'Merma' };
const RESULTADO_ENTRADA: Record<string, string> = { pendiente: 'Pendiente', aprobado: 'Aceptado', rechazado: 'Rechazado', bloqueado: 'Bloqueado' };
const HOMOLOGACION: Record<string, string> = { pendiente: 'Pendiente', homologado: 'Homologado', no_homologado: 'No homologado' };

interface DatosInforme {
  empresa: Empresa;
  establecimientos: Establecimiento[];
  proveedores: Proveedor[];
  materias: MateriaPrima[];
  lotes: Lote[];
  movimientos: Movimiento[];
  entradas: Entrada[];
  productos: ProductoTerminado[];
  elaboraciones: Elaboracion[];
  documentosArchivo: DocumentoArchivo[];
  config: ConfigSemaforo;
  materiaPorId: Map<string, MateriaPrima>;
  proveedorPorId: Map<string, Proveedor>;
  sedePorId: Map<string, Establecimiento>;
  lotePorId: Map<string, Lote>;
}

async function cargarDatos(): Promise<DatosInforme> {
  const { empresa, establecimientos, incluye } = await ambitoInventario();
  if (!empresa) throw new Error('Crea o selecciona una empresa en Empresas y establecimientos.');
  const db = await getDB();
  const [proveedores, materias, lotes, movimientos, entradas, productos, elaboraciones, documentosArchivo, config] = await Promise.all([
    db.getAllFromIndex('proveedores', 'by-empresa', empresa.id),
    db.getAllFromIndex('materiasPrimas', 'by-empresa', empresa.id),
    db.getAllFromIndex('lotes', 'by-empresa', empresa.id),
    db.getAllFromIndex('movimientos', 'by-empresa', empresa.id),
    db.getAllFromIndex('entradas', 'by-empresa', empresa.id),
    db.getAllFromIndex('productosTerminados', 'by-empresa', empresa.id),
    db.getAllFromIndex('elaboraciones', 'by-empresa', empresa.id),
    db.getAllFromIndex('documentosArchivo', 'by-empresa', empresa.id),
    obtenerConfigSemaforo(empresa.id),
  ]);
  const visibles = <T extends { deletedAt?: string }>(arr: T[]) => arr.filter(x => !x.deletedAt);
  const datos: DatosInforme = {
    empresa,
    establecimientos,
    proveedores: visibles(proveedores),
    materias: visibles(materias),
    lotes: visibles(lotes).filter(incluye),
    movimientos: visibles(movimientos).filter(incluye),
    entradas: visibles(entradas).filter(incluye),
    productos: visibles(productos).filter(incluye),
    elaboraciones: visibles(elaboraciones).filter(incluye),
    documentosArchivo: visibles(documentosArchivo).filter(d => !d.establecimientoId || establecimientos.some(e => e.id === d.establecimientoId)),
    config,
    materiaPorId: new Map(materias.map(m => [m.id, m])),
    proveedorPorId: new Map(proveedores.map(p => [p.id, p])),
    sedePorId: new Map(establecimientos.map(e => [e.id, e])),
    lotePorId: new Map(lotes.map(l => [l.id, l])),
  };
  return datos;
}

/** Catálogos para los filtros de la página de informes. */
export async function catalogoInformes(): Promise<CatalogoInformes> {
  const datos = await cargarDatos();
  const almacenes = datos.establecimientos.flatMap(e =>
    (e.almacenes ?? []).map(a => ({ id: a.id, nombre: a.nombre, establecimientoId: e.id, establecimiento: e.nombre })));
  return {
    empresa: datos.empresa,
    establecimientos: datos.establecimientos,
    almacenes,
    proveedores: datos.proveedores.filter(p => p.activo).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')).map(p => ({ id: p.id, nombre: p.nombre })),
    materiasPrimas: datos.materias.filter(m => m.activa).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')).map(m => ({ id: m.id, nombre: m.nombre })),
    lotes: datos.lotes
      .map(l => ({ id: l.id, etiqueta: `${datos.materiaPorId.get(l.materiaPrimaId)?.nombre ?? 'Producto'} · Lote ${l.numeroLote}${l.codigoInterno ? ` · ${l.codigoInterno}` : ''}` }))
      .sort((a, b) => a.etiqueta.localeCompare(b.etiqueta, 'es')),
    configSemaforo: datos.config,
  };
}

const nombreMateria = (d: DatosInforme, id: string) => d.materiaPorId.get(id)?.nombre ?? 'Producto no disponible';
const nombreProveedor = (d: DatosInforme, id?: string) => (id ? d.proveedorPorId.get(id)?.nombre ?? 'Proveedor no disponible' : 'Sin proveedor');
const nombreSede = (d: DatosInforme, id: string) => d.sedePorId.get(id)?.nombre ?? 'Sin establecimiento';

function nombreAlmacen(d: DatosInforme, lote: Lote): string {
  const sede = d.sedePorId.get(lote.establecimientoId);
  const almacen = sede?.almacenes?.find(a => a.id === lote.almacenId);
  const zona = almacen?.zonas.find(z => z.id === lote.zonaId);
  if (lote.almacenId && !almacen) return 'Almacén no disponible';
  return [almacen?.nombre, zona?.nombre].filter(Boolean).join(' / ') || 'Sin almacén asignado';
}

function ubicacion(d: DatosInforme, lote: Lote): string {
  const sede = d.sedePorId.get(lote.establecimientoId);
  return conUbicacionVisible(lote, sede).ubicacionVisible || 'Sin ubicación';
}

interface LoteInforme extends Lote {
  producto: string;
  proveedor: string;
  establecimiento: string;
  almacen: string;
  ubicacionTexto: string;
  evaluacion: EvaluacionCaducidad;
  valor: number | undefined;
}

function enriquecerLotes(d: DatosInforme, lotes: Lote[]): LoteInforme[] {
  return lotes.map(l => ({
    ...l,
    producto: nombreMateria(d, l.materiaPrimaId),
    proveedor: nombreProveedor(d, l.proveedorId),
    establecimiento: nombreSede(d, l.establecimientoId),
    almacen: nombreAlmacen(d, l),
    ubicacionTexto: ubicacion(d, l),
    evaluacion: evaluarCaducidad(l, d.config),
    valor: l.costeUnitario === undefined ? undefined : redondear(l.cantidadActual * l.costeUnitario),
  }));
}

function filtrarLotes(d: DatosInforme, f: FiltrosInforme, base: Lote[] = d.lotes): Lote[] {
  return base.filter(l =>
    (!f.establecimientoId || l.establecimientoId === f.establecimientoId) &&
    (!f.almacenId || l.almacenId === f.almacenId) &&
    (!f.proveedorId || l.proveedorId === f.proveedorId) &&
    (!f.materiaPrimaId || l.materiaPrimaId === f.materiaPrimaId) &&
    (!f.loteId || l.id === f.loteId) &&
    (!f.soloConStock || l.cantidadActual > 0));
}

function enRango(fecha: string, f: FiltrosInforme): boolean {
  const dia = fecha.slice(0, 10);
  return (!f.desde || dia >= f.desde) && (!f.hasta || dia <= f.hasta);
}

function filtrosAplicados(d: DatosInforme, f: FiltrosInforme): { etiqueta: string; valor: string }[] {
  const lista: { etiqueta: string; valor: string }[] = [];
  if (f.establecimientoId) lista.push({ etiqueta: 'Establecimiento', valor: nombreSede(d, f.establecimientoId) });
  if (f.almacenId) {
    const sede = d.establecimientos.find(e => e.almacenes?.some(a => a.id === f.almacenId));
    const almacen = sede?.almacenes?.find(a => a.id === f.almacenId);
    lista.push({ etiqueta: 'Almacén', valor: almacen ? `${almacen.nombre} (${sede?.nombre ?? ''})` : 'Almacén seleccionado' });
  }
  if (f.proveedorId) lista.push({ etiqueta: 'Proveedor', valor: nombreProveedor(d, f.proveedorId) });
  if (f.materiaPrimaId) lista.push({ etiqueta: 'Producto', valor: nombreMateria(d, f.materiaPrimaId) });
  if (f.loteId) {
    const lote = d.lotePorId.get(f.loteId);
    lista.push({ etiqueta: 'Lote', valor: lote ? `${nombreMateria(d, lote.materiaPrimaId)} · ${lote.numeroLote}` : 'Lote seleccionado' });
  }
  if (f.desde || f.hasta) lista.push({ etiqueta: 'Periodo', valor: `${f.desde ? fmtFecha(f.desde) : '…'} — ${f.hasta ? fmtFecha(f.hasta) : '…'}` });
  if (f.diasAnticipacion !== undefined) lista.push({ etiqueta: 'Anticipación', valor: `${f.diasAnticipacion} días` });
  if (f.soloConStock) lista.push({ etiqueta: 'Existencias', valor: 'Solo lotes con stock' });
  return lista;
}

const COLUMNAS_LOTE: ColumnaInforme[] = [
  { clave: 'producto', titulo: 'Producto', ancho: 42 },
  { clave: 'numeroLote', titulo: 'Nº lote', ancho: 24 },
  { clave: 'codigoInterno', titulo: 'Código interno', ancho: 26 },
  { clave: 'proveedor', titulo: 'Proveedor', ancho: 34 },
  { clave: 'establecimiento', titulo: 'Establecimiento', ancho: 30 },
  { clave: 'almacen', titulo: 'Almacén / zona', ancho: 30 },
  { clave: 'cantidadActual', titulo: 'Cantidad', ancho: 20, alineacion: 'right', formato: 'numero' },
  { clave: 'unidad', titulo: 'Unidad', ancho: 16 },
  { clave: 'fechaEntrada', titulo: 'Entrada', ancho: 22, formato: 'fecha' },
  { clave: 'fechaCaducidad', titulo: 'Vencimiento', ancho: 22, formato: 'fecha' },
  { clave: 'tipoFecha', titulo: 'Tipo de fecha', ancho: 26 },
  { clave: 'estadoSanitario', titulo: 'Estado sanitario', ancho: 24 },
  { clave: 'valor', titulo: 'Valor (€)', ancho: 22, alineacion: 'right', formato: 'moneda' },
];

function filaLote(l: LoteInforme): Record<string, string | number | null> {
  return {
    producto: l.producto,
    numeroLote: l.numeroLote,
    codigoInterno: l.codigoInterno ?? '—',
    proveedor: l.proveedor,
    establecimiento: l.establecimiento,
    almacen: l.almacen,
    cantidadActual: l.cantidadActual,
    unidad: l.unidad,
    fechaEntrada: l.fechaEntrada,
    fechaCaducidad: l.fechaCaducidad,
    tipoFecha: l.tipoFecha === 'consumo_preferente' ? 'Consumo preferente' : 'Caducidad',
    estadoSanitario: ESTADO_SANITARIO[l.estadoSanitario ?? 'apto'],
    valor: l.valor ?? null,
  };
}

function resumenLotes(lotes: LoteInforme[]): { etiqueta: string; valor: string }[] {
  const conStock = lotes.filter(l => l.cantidadActual > 0);
  const valorTotal = lotes.reduce((s, l) => s + (l.valor ?? 0), 0);
  const sinCoste = lotes.filter(l => l.valor === undefined).length;
  return [
    { etiqueta: 'Lotes incluidos', valor: String(lotes.length) },
    { etiqueta: 'Lotes con stock', valor: String(conStock.length) },
    { etiqueta: 'Valor de existencias (lotes con coste)', valor: fmtMoneda(redondear(valorTotal)) },
    ...(sinCoste ? [{ etiqueta: 'Lotes sin coste registrado', valor: String(sinCoste) }] : []),
  ];
}

function baseInforme(d: DatosInforme, tipo: TipoInforme, titulo: string, descripcion: string, f: FiltrosInforme, secciones: SeccionInforme[], notas: string[] = []): InformeGenerado {
  return {
    tipo, titulo, descripcion,
    empresa: d.empresa,
    establecimientos: d.establecimientos,
    filtrosAplicados: filtrosAplicados(d, f),
    generadoEn: new Date().toISOString(),
    secciones,
    notas: ['Documento generado automáticamente a partir de los registros de la aplicación. Su contenido describe la información registrada y no constituye por sí mismo una acreditación de cumplimiento legal.', ...notas],
  };
}

/* ------------------------------ Informes ------------------------------ */

function informeInventario(d: DatosInforme, f: FiltrosInforme, agrupar: 'general' | 'establecimiento' | 'almacen'): InformeGenerado {
  const lotes = enriquecerLotes(d, filtrarLotes(d, f)).sort((a, b) =>
    a.producto.localeCompare(b.producto, 'es') || a.fechaCaducidad.localeCompare(b.fechaCaducidad));
  const titulo = agrupar === 'general' ? 'Inventario general' : agrupar === 'establecimiento' ? 'Inventario por establecimiento' : 'Inventario por almacén';
  const descripcion = agrupar === 'general'
    ? 'Existencias actuales de materias primas por lote en el ámbito seleccionado.'
    : agrupar === 'establecimiento'
      ? 'Existencias actuales agrupadas por establecimiento.'
      : 'Existencias actuales agrupadas por almacén y zona.';
  const secciones: SeccionInforme[] = [];
  if (agrupar === 'general') {
    secciones.push({ titulo: 'Existencias por lote', columnas: COLUMNAS_LOTE, filas: lotes.map(filaLote), resumen: resumenLotes(lotes) });
  } else {
    const clave = (l: LoteInforme) => agrupar === 'establecimiento' ? l.establecimiento : `${l.establecimiento} — ${l.almacen}`;
    const grupos = new Map<string, LoteInforme[]>();
    for (const l of lotes) grupos.set(clave(l), [...(grupos.get(clave(l)) ?? []), l]);
    for (const [nombre, grupo] of [...grupos.entries()].sort((a, b) => a[0].localeCompare(b[0], 'es'))) {
      secciones.push({ titulo: nombre, columnas: COLUMNAS_LOTE, filas: grupo.map(filaLote), resumen: resumenLotes(grupo) });
    }
    if (!secciones.length) secciones.push({ titulo: 'Sin existencias', columnas: COLUMNAS_LOTE, filas: [] });
  }
  // Productos terminados en stock
  const productos = d.productos
    .filter(p => (!f.establecimientoId || p.establecimientoId === f.establecimientoId) && (!f.loteId || p.id === f.loteId) && p.cantidadActual > 0)
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  if (productos.length) {
    secciones.push({
      titulo: 'Productos terminados en stock',
      columnas: [
        { clave: 'nombre', titulo: 'Producto', ancho: 50 },
        { clave: 'numeroLote', titulo: 'Nº lote', ancho: 26 },
        { clave: 'codigoInterno', titulo: 'Código interno', ancho: 26 },
        { clave: 'establecimiento', titulo: 'Establecimiento', ancho: 32 },
        { clave: 'cantidadActual', titulo: 'Cantidad', ancho: 20, alineacion: 'right', formato: 'numero' },
        { clave: 'unidad', titulo: 'Unidad', ancho: 16 },
        { clave: 'fechaElaboracion', titulo: 'Elaboración', ancho: 22, formato: 'fecha' },
        { clave: 'fechaCaducidad', titulo: 'Vencimiento', ancho: 22, formato: 'fecha' },
        { clave: 'estado', titulo: 'Estado', ancho: 20 },
      ],
      filas: productos.map(p => ({
        nombre: p.nombre, numeroLote: p.numeroLote, codigoInterno: p.codigoInterno ?? '—',
        establecimiento: nombreSede(d, p.establecimientoId), cantidadActual: p.cantidadActual, unidad: p.unidad,
        fechaElaboracion: p.fechaElaboracion, fechaCaducidad: p.fechaCaducidad ?? null,
        estado: p.estado === 'disponible' ? 'Disponible' : p.estado === 'vendido' ? 'Vendido' : 'Retirado',
      })),
      resumen: [{ etiqueta: 'Productos terminados con stock', valor: String(productos.length) }],
    });
  }
  return baseInforme(d, agrupar === 'general' ? 'inventario_general' : agrupar === 'establecimiento' ? 'inventario_establecimiento' : 'inventario_almacen', titulo, descripcion, f, secciones);
}

function informeStockLotes(d: DatosInforme, f: FiltrosInforme): InformeGenerado {
  const lotes = enriquecerLotes(d, filtrarLotes(d, f)).sort((a, b) => a.fechaEntrada.localeCompare(b.fechaEntrada));
  const columnas: ColumnaInforme[] = [
    ...COLUMNAS_LOTE.slice(0, 6),
    { clave: 'ubicacion', titulo: 'Ubicación', ancho: 34 },
    { clave: 'cantidadInicial', titulo: 'Inicial', ancho: 18, alineacion: 'right', formato: 'numero' },
    { clave: 'cantidadActual', titulo: 'Actual', ancho: 18, alineacion: 'right', formato: 'numero' },
    { clave: 'cantidadConsumida', titulo: 'Consumida', ancho: 20, alineacion: 'right', formato: 'numero' },
    { clave: 'cantidadRetirada', titulo: 'Retirada', ancho: 20, alineacion: 'right', formato: 'numero' },
    { clave: 'unidad', titulo: 'Unidad', ancho: 14 },
    { clave: 'fechaEntrada', titulo: 'Entrada', ancho: 20, formato: 'fecha' },
    { clave: 'fechaCaducidad', titulo: 'Vencimiento', ancho: 20, formato: 'fecha' },
    { clave: 'diasRestantes', titulo: 'Días restantes', ancho: 20, alineacion: 'right', formato: 'numero' },
    { clave: 'estado', titulo: 'Estado', ancho: 20 },
    { clave: 'estadoSanitario', titulo: 'Sanitario', ancho: 20 },
    { clave: 'valor', titulo: 'Valor (€)', ancho: 20, alineacion: 'right', formato: 'moneda' },
  ];
  return baseInforme(d, 'stock_lotes', 'Stock por lotes', 'Detalle completo de cada lote: cantidades, ubicación, vencimiento y estado.', f, [{
    titulo: 'Lotes',
    columnas,
    filas: lotes.map(l => ({
      producto: l.producto, numeroLote: l.numeroLote, codigoInterno: l.codigoInterno ?? '—',
      proveedor: l.proveedor, establecimiento: l.establecimiento, almacen: l.almacen,
      ubicacion: l.ubicacionTexto, cantidadInicial: l.cantidadInicial, cantidadActual: l.cantidadActual,
      cantidadConsumida: l.cantidadConsumida ?? null, cantidadRetirada: l.cantidadRetirada ?? null,
      unidad: l.unidad, fechaEntrada: l.fechaEntrada, fechaCaducidad: l.fechaCaducidad,
      diasRestantes: l.evaluacion.diasRestantes,
      estado: ESTADO_LOTE[l.estado] ?? l.estado,
      estadoSanitario: ESTADO_SANITARIO[l.estadoSanitario ?? 'apto'],
      valor: l.valor ?? null,
    })),
    resumen: resumenLotes(lotes),
  }]);
}

const COLUMNAS_ALERTA: ColumnaInforme[] = [
  { clave: 'producto', titulo: 'Producto', ancho: 42 },
  { clave: 'numeroLote', titulo: 'Nº lote', ancho: 24 },
  { clave: 'proveedor', titulo: 'Proveedor', ancho: 32 },
  { clave: 'establecimiento', titulo: 'Establecimiento', ancho: 28 },
  { clave: 'cantidadActual', titulo: 'Cantidad', ancho: 18, alineacion: 'right', formato: 'numero' },
  { clave: 'unidad', titulo: 'Unidad', ancho: 14 },
  { clave: 'fechaCaducidad', titulo: 'Vencimiento', ancho: 20, formato: 'fecha' },
  { clave: 'diasRestantes', titulo: 'Días restantes', ancho: 20, alineacion: 'right', formato: 'numero' },
  { clave: 'motivo', titulo: 'Situación', ancho: 34 },
  { clave: 'valor', titulo: 'Valor (€)', ancho: 20, alineacion: 'right', formato: 'moneda' },
];

function filaAlerta(l: LoteInforme): Record<string, string | number | null> {
  return {
    producto: l.producto, numeroLote: l.numeroLote, proveedor: l.proveedor, establecimiento: l.establecimiento,
    cantidadActual: l.cantidadActual, unidad: l.unidad, fechaCaducidad: l.fechaCaducidad,
    diasRestantes: l.evaluacion.diasRestantes, motivo: motivoCaducidadTexto(l.evaluacion), valor: l.valor ?? null,
  };
}

function informeCaducados(d: DatosInforme, f: FiltrosInforme): InformeGenerado {
  const lotes = enriquecerLotes(d, filtrarLotes(d, f))
    .filter(l => l.evaluacion.caducidadSuperada || l.evaluacion.limiteAperturaSuperado)
    .sort((a, b) => a.evaluacion.diasRestantes - b.evaluacion.diasRestantes);
  return baseInforme(d, 'caducados', 'Productos caducados', 'Lotes cuya fecha de caducidad o límite tras apertura ya se ha superado y aún figuran en stock.', f, [{
    titulo: 'Lotes caducados',
    columnas: COLUMNAS_ALERTA,
    filas: lotes.map(filaAlerta),
    resumen: [
      { etiqueta: 'Lotes caducados', valor: String(lotes.length) },
      { etiqueta: 'Valor en stock caducado', valor: fmtMoneda(redondear(lotes.reduce((s, l) => s + (l.valor ?? 0), 0))) },
    ],
  }], ['La caducidad se evalúa por días de calendario. Revisa el estado sanitario de cada lote antes de cualquier uso.']);
}

function informeProximos(d: DatosInforme, f: FiltrosInforme): InformeGenerado {
  const dias = f.diasAnticipacion ?? d.config.diasAmarillo;
  const lotes = enriquecerLotes(d, filtrarLotes(d, f))
    .filter(l => l.cantidadActual > 0 && l.evaluacion.diasRestantes >= 0 && l.evaluacion.diasRestantes <= dias && !l.evaluacion.consumoPreferentePendienteEvaluacion)
    .sort((a, b) => a.evaluacion.diasRestantes - b.evaluacion.diasRestantes);
  return baseInforme(d, 'proximos_caducar', 'Productos próximos a caducar', `Lotes que vencen en los próximos ${dias} días (configuración de anticipación del semáforo).`, f, [{
    titulo: `Vencen en ≤ ${dias} días`,
    columnas: COLUMNAS_ALERTA,
    filas: lotes.map(filaAlerta),
    resumen: [
      { etiqueta: 'Lotes próximos a vencer', valor: String(lotes.length) },
      { etiqueta: 'Valor en riesgo próximo', valor: fmtMoneda(redondear(lotes.reduce((s, l) => s + (l.valor ?? 0), 0))) },
    ],
  }]);
}

function informeConsumoPreferente(d: DatosInforme, f: FiltrosInforme): InformeGenerado {
  const lotes = enriquecerLotes(d, filtrarLotes(d, f))
    .filter(l => l.tipoFecha === 'consumo_preferente' && l.evaluacion.diasRestantes < 0)
    .sort((a, b) => a.evaluacion.diasRestantes - b.evaluacion.diasRestantes);
  const columnas: ColumnaInforme[] = [
    ...COLUMNAS_ALERTA,
    { clave: 'evaluacion', titulo: 'Evaluación registrada', ancho: 44 },
  ];
  return baseInforme(d, 'consumo_preferente', 'Productos con consumo preferente superado', 'Lotes con fecha de consumo preferente superada, con o sin evaluación documentada de utilización.', f, [{
    titulo: 'Consumo preferente superado',
    columnas,
    filas: lotes.map(l => ({
      ...filaAlerta(l),
      evaluacion: l.evaluacionConsumoPreferente
        ? `${l.evaluacionConsumoPreferente.resultado === 'autorizado' ? 'Autorizado' : 'No autorizado'} · ${fmtFecha(l.evaluacionConsumoPreferente.fecha)} · ${l.evaluacionConsumoPreferente.responsable} — ${l.evaluacionConsumoPreferente.motivo}`
        : 'Sin evaluación registrada',
    })),
    resumen: [
      { etiqueta: 'Lotes con consumo preferente superado', valor: String(lotes.length) },
      { etiqueta: 'Sin evaluación que autorice su uso', valor: String(lotes.filter(l => l.evaluacion.consumoPreferentePendienteEvaluacion).length) },
    ],
  }], ['La fecha de consumo preferente no equivale a caducidad: la utilización tras su superación requiere una evaluación documentada.']);
}

const COLUMNAS_MOVIMIENTO: ColumnaInforme[] = [
  { clave: 'fecha', titulo: 'Fecha', ancho: 24, formato: 'fechaHora' },
  { clave: 'tipo', titulo: 'Tipo', ancho: 24 },
  { clave: 'producto', titulo: 'Producto', ancho: 38 },
  { clave: 'numeroLote', titulo: 'Nº lote', ancho: 22 },
  { clave: 'establecimiento', titulo: 'Establecimiento', ancho: 28 },
  { clave: 'cantidad', titulo: 'Cantidad', ancho: 18, alineacion: 'right', formato: 'numero' },
  { clave: 'unidad', titulo: 'Unidad', ancho: 14 },
  { clave: 'motivo', titulo: 'Motivo', ancho: 40 },
  { clave: 'responsable', titulo: 'Responsable', ancho: 28 },
  { clave: 'destino', titulo: 'Destino', ancho: 28 },
  { clave: 'valor', titulo: 'Valor (€)', ancho: 20, alineacion: 'right', formato: 'moneda' },
];

function filaMovimiento(d: DatosInforme, m: Movimiento): Record<string, string | number | null> {
  const lote = d.lotePorId.get(m.loteId);
  return {
    fecha: fechaMovimiento(m),
    tipo: etiquetaMovimiento(m),
    producto: nombreMateria(d, m.materiaPrimaId),
    numeroLote: lote?.numeroLote ?? '—',
    establecimiento: nombreSede(d, m.establecimientoId),
    cantidad: m.cantidad,
    unidad: m.unidad,
    motivo: m.motivo ?? '—',
    responsable: m.responsable ?? m.usuarioId ?? '—',
    destino: m.destino ?? (m.establecimientoDestinoId ? nombreSede(d, m.establecimientoDestinoId) : '—'),
    valor: valorMovimiento(m, lote) ?? null,
  };
}

function filtrarMovimientos(d: DatosInforme, f: FiltrosInforme): Movimiento[] {
  return d.movimientos
    .filter(m =>
      (!f.establecimientoId || m.establecimientoId === f.establecimientoId) &&
      (!f.materiaPrimaId || m.materiaPrimaId === f.materiaPrimaId) &&
      (!f.loteId || m.loteId === f.loteId) &&
      (!f.proveedorId || d.lotePorId.get(m.loteId)?.proveedorId === f.proveedorId) &&
      enRango(fechaMovimiento(m), f))
    .sort((a, b) => fechaMovimiento(a).localeCompare(fechaMovimiento(b)));
}

function informeEntradasSalidas(d: DatosInforme, f: FiltrosInforme): InformeGenerado {
  const movimientos = filtrarMovimientos(d, f);
  const entradas = movimientos.filter(m => m.cantidad > 0);
  const salidas = movimientos.filter(m => m.cantidad < 0);
  const seccion = (titulo: string, lista: Movimiento[]): SeccionInforme => ({
    titulo,
    columnas: COLUMNAS_MOVIMIENTO,
    filas: lista.map(m => filaMovimiento(d, m)),
    resumen: [
      { etiqueta: 'Movimientos', valor: String(lista.length) },
      { etiqueta: 'Valor a coste', valor: fmtMoneda(redondear(lista.reduce((s, m) => s + (valorMovimiento(m, d.lotePorId.get(m.loteId)) ?? 0), 0))) },
    ],
  });
  return baseInforme(d, 'entradas_salidas', 'Entradas y salidas', 'Movimientos de entrada (cantidades positivas) y de salida (cantidades negativas) del periodo.', f, [
    seccion('Entradas', entradas),
    seccion('Salidas', salidas),
  ]);
}

function informeHistorico(d: DatosInforme, f: FiltrosInforme): InformeGenerado {
  const movimientos = filtrarMovimientos(d, f);
  return baseInforme(d, 'historico_movimientos', 'Histórico de movimientos', 'Todos los movimientos registrados en el periodo, ordenados cronológicamente.', f, [{
    titulo: 'Movimientos',
    columnas: [
      ...COLUMNAS_MOVIMIENTO.slice(0, 7),
      { clave: 'anterior', titulo: 'Exist. anterior', ancho: 20, alineacion: 'right', formato: 'numero' },
      { clave: 'posterior', titulo: 'Exist. posterior', ancho: 20, alineacion: 'right', formato: 'numero' },
      ...COLUMNAS_MOVIMIENTO.slice(7),
    ],
    filas: movimientos.map(m => ({
      ...filaMovimiento(d, m),
      anterior: m.cantidadAnterior,
      posterior: m.cantidadPosterior,
    })),
    resumen: [
      { etiqueta: 'Movimientos totales', valor: String(movimientos.length) },
      { etiqueta: 'Entradas', valor: String(movimientos.filter(m => m.cantidad > 0).length) },
      { etiqueta: 'Salidas', valor: String(movimientos.filter(m => m.cantidad < 0).length) },
    ],
  }]);
}

function informeProveedores(d: DatosInforme, f: FiltrosInforme): InformeGenerado {
  const proveedores = d.proveedores
    .filter(p => !f.proveedorId || p.id === f.proveedorId)
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const columnas: ColumnaInforme[] = [
    { clave: 'codigo', titulo: 'Código', ancho: 18 },
    { clave: 'nombre', titulo: 'Proveedor', ancho: 40 },
    { clave: 'cif', titulo: 'CIF/NIF', ancho: 22 },
    { clave: 'registroSanitario', titulo: 'Reg. sanitario', ancho: 24 },
    { clave: 'contacto', titulo: 'Contacto', ancho: 36 },
    { clave: 'telefono', titulo: 'Teléfono', ancho: 22 },
    { clave: 'email', titulo: 'Email', ancho: 36 },
    { clave: 'homologacion', titulo: 'Homologación', ancho: 22 },
    { clave: 'productos', titulo: 'Productos suministrados', ancho: 44 },
    { clave: 'lotes', titulo: 'Lotes', ancho: 14, alineacion: 'right', formato: 'numero' },
    { clave: 'unidades', titulo: 'Unidades en stock', ancho: 22, alineacion: 'right', formato: 'numero' },
    { clave: 'incidenciasAbiertas', titulo: 'Incidencias abiertas', ancho: 24, alineacion: 'right', formato: 'numero' },
    { clave: 'activo', titulo: 'Activo', ancho: 14 },
  ];
  const filas = proveedores.map(p => {
    const lotes = d.lotes.filter(l => l.proveedorId === p.id);
    return {
      codigo: p.codigo ?? '—',
      nombre: p.nombre,
      cif: p.cif ?? '—',
      registroSanitario: p.registroSanitario ?? '—',
      contacto: [p.contacto, p.direccion].filter(Boolean).join(' · ') || '—',
      telefono: p.telefono ?? '—',
      email: p.email ?? '—',
      homologacion: p.homologacion ? `${HOMOLOGACION[p.homologacion.estado] ?? p.homologacion.estado}${p.homologacion.fecha ? ` (${fmtFecha(p.homologacion.fecha)})` : ''}` : 'Sin registrar',
      productos: (p.productosSuministrados ?? []).map(id => nombreMateria(d, id)).join(', ') || '—',
      lotes: lotes.length,
      unidades: redondear(lotes.reduce((s, l) => s + l.cantidadActual, 0)),
      incidenciasAbiertas: (p.incidencias ?? []).filter(i => !i.cerrada).length,
      activo: p.activo ? 'Sí' : 'No',
    };
  });
  return baseInforme(d, 'proveedores', 'Proveedores', 'Ficha resumida de proveedores con homologación, productos suministrados y actividad.', f, [{
    titulo: 'Proveedores',
    columnas,
    filas,
    resumen: [
      { etiqueta: 'Proveedores', valor: String(proveedores.length) },
      { etiqueta: 'Homologados', valor: String(proveedores.filter(p => p.homologacion?.estado === 'homologado').length) },
      { etiqueta: 'Con incidencias abiertas', valor: String(proveedores.filter(p => (p.incidencias ?? []).some(i => !i.cerrada)).length) },
    ],
  }]);
}

async function informeAlergenos(d: DatosInforme, f: FiltrosInforme): Promise<InformeGenerado> {
  const [productos, resumen, recetasAlergenos] = await Promise.all([
    alergenoService.informeProductos(),
    alergenoService.resumen(),
    alergenoService.informeRecetas(),
  ]);
  const visibles = productos.filter(p =>
    (!f.materiaPrimaId || p.id === f.materiaPrimaId) &&
    (!f.proveedorId || p.proveedores.some(n => n === nombreProveedor(d, f.proveedorId))));
  const columnas: ColumnaInforme[] = [
    { clave: 'nombre', titulo: 'Producto', ancho: 44 },
    { clave: 'tipo', titulo: 'Tipo', ancho: 22 },
    { clave: 'proveedores', titulo: 'Proveedores', ancho: 36 },
    ...GRUPOS_ALERGENOS.map(g => ({ clave: g.codigo, titulo: g.simbolo, ancho: 11, alineacion: 'center' as const })),
    { clave: 'completo', titulo: 'Declaración completa', ancho: 24 },
  ];
  const ETIQUETA: Record<string, string> = { ingrediente: 'Ingrediente', trazas: 'Trazas', contaminacion_cruzada: 'Contaminación cruzada', ausencia_documentada: 'Ausencia documentada', sin_declarar: 'Sin declarar' };
  const filas = visibles.map(p => ({
    nombre: p.nombre,
    tipo: p.tipo === 'materiaPrima' ? 'Materia prima' : 'Producto terminado',
    proveedores: p.proveedores.join(', ') || '—',
    ...Object.fromEntries(GRUPOS_ALERGENOS.map(g => [g.codigo, ETIQUETA[p.mapa[g.codigo]]])),
    completo: p.completo ? 'Sí' : 'No',
  }));

  const secciones: SeccionInforme[] = [
    {
      titulo: 'Declaración por producto',
      columnas,
      filas,
      resumen: [
        { etiqueta: 'Materias primas con declaración completa', valor: `${resumen.materiasCompletas} de ${resumen.totalMaterias}` },
        { etiqueta: 'Productos terminados con declaración completa', valor: `${resumen.productosCompletos} de ${resumen.totalProductos}` },
      ],
    },
    {
      titulo: 'Cobertura por grupo',
      columnas: [
        { clave: 'grupo', titulo: 'Grupo', ancho: 44 },
        { clave: 'ingredientes', titulo: 'Ingrediente', ancho: 20, alineacion: 'right', formato: 'numero' },
        { clave: 'trazas', titulo: 'Trazas', ancho: 20, alineacion: 'right', formato: 'numero' },
        { clave: 'contaminacionCruzada', titulo: 'Contaminación cruzada', ancho: 28, alineacion: 'right', formato: 'numero' },
        { clave: 'ausenciaDocumentada', titulo: 'Ausencia documentada', ancho: 28, alineacion: 'right', formato: 'numero' },
        { clave: 'sinDeclarar', titulo: 'Sin declarar', ancho: 22, alineacion: 'right', formato: 'numero' },
      ],
      filas: resumen.porGrupo.map(g => ({ grupo: g.nombre, ingredientes: g.ingredientes, trazas: g.trazas, contaminacionCruzada: g.contaminacionCruzada, ausenciaDocumentada: g.ausenciaDocumentada, sinDeclarar: g.sinDeclarar })),
    },
  ];

  // Matriz de alérgenos por receta (módulo 24): herencia automática desde
  // ingredientes y subrecetas hasta las materias primas finales.
  if (recetasAlergenos.length) {
    secciones.push({
      titulo: 'Matriz de alérgenos por receta (herencia automática)',
      columnas: [
        { clave: 'codigo', titulo: 'Código', ancho: 14 },
        { clave: 'receta', titulo: 'Receta', ancho: 36 },
        { clave: 'version', titulo: 'Versión', ancho: 12, alineacion: 'right', formato: 'numero' },
        ...GRUPOS_ALERGENOS.map(g => ({ clave: g.codigo, titulo: g.simbolo, ancho: 11, alineacion: 'center' as const })),
        { clave: 'completo', titulo: 'Completo', ancho: 16 },
      ],
      filas: recetasAlergenos.map(r => ({
        codigo: r.codigo || '—',
        receta: r.nombre,
        version: r.version,
        ...Object.fromEntries(GRUPOS_ALERGENOS.map(g => [g.codigo, ETIQUETA[r.mapa[g.codigo]]])),
        completo: r.completo ? 'Sí' : 'No',
      })),
      resumen: [
        { etiqueta: 'Recetas con declaración completa', valor: `${recetasAlergenos.filter(r => r.completo).length} de ${recetasAlergenos.length}` },
      ],
    });

    // Detalle por grupo y receta: materias primas finales, fuentes y rutas.
    const detalleFilas: Record<string, string | number | null>[] = [];
    for (const r of recetasAlergenos) {
      for (const det of r.detalle) {
        if (det.estado === 'sin_declarar') continue;
        const contribuciones = det.estado === 'ingrediente'
          ? det.comoIngrediente
          : det.estado === 'trazas'
            ? det.conTrazas
            : det.estado === 'contaminacion_cruzada'
              ? det.conContaminacionCruzada
              : det.conAusenciaDocumentada;
        detalleFilas.push({
          receta: `${r.codigo} · ${r.nombre}`,
          grupo: det.nombre,
          estado: ETIQUETA[det.estado],
          materias: contribuciones.map(c => `${c.nombre} (${c.ruta.join(' → ')})`).join('; ') || '—',
          fuentes: det.fuentes.join('; ') || contribuciones.map(c => c.fuente).filter(Boolean).join('; ') || '—',
        });
      }
    }
    if (detalleFilas.length) {
      secciones.push({
        titulo: 'Detalle por receta y grupo (materias primas finales, fuentes y rutas)',
        columnas: [
          { clave: 'receta', titulo: 'Receta', ancho: 36 },
          { clave: 'grupo', titulo: 'Grupo', ancho: 30 },
          { clave: 'estado', titulo: 'Estado', ancho: 24 },
          { clave: 'materias', titulo: 'Materias primas finales (ruta de subrecetas)', ancho: 64 },
          { clave: 'fuentes', titulo: 'Fuentes documentales', ancho: 44 },
        ],
        filas: detalleFilas,
      });
    }
  }

  // Histórico: foto de alérgenos conservada en las elaboraciones ya realizadas.
  const historicos = d.elaboraciones.filter(e => e.alergenosSnapshot);
  if (historicos.length) {
    secciones.push({
      titulo: 'Alérgenos históricos de elaboraciones (conservados, sin recalcular)',
      columnas: [
        { clave: 'receta', titulo: 'Receta aplicada', ancho: 34 },
        { clave: 'lote', titulo: 'Lote producto', ancho: 22 },
        { clave: 'fecha', titulo: 'Fecha', ancho: 24, formato: 'fechaHora' },
        { clave: 'responsable', titulo: 'Responsable', ancho: 26 },
        { clave: 'ingredientes', titulo: 'Grupos como ingrediente', ancho: 30 },
        { clave: 'trazas', titulo: 'Grupos con trazas', ancho: 26 },
        { clave: 'contaminacion', titulo: 'Grupos con contaminación cruzada', ancho: 34 },
        { clave: 'sinDeclarar', titulo: 'Grupos sin declarar', ancho: 24, alineacion: 'right', formato: 'numero' },
      ],
      filas: historicos.map(el => {
        const snap = el.alergenosSnapshot as SnapshotAlergenos;
        const nombres = (estado: string) => GRUPOS_ALERGENOS.filter(g => snap.mapa?.[g.codigo] === estado).map(g => g.nombre).join(', ') || '—';
        return {
          receta: `${el.recetaCodigo ?? ''} v${el.recetaVersion ?? ''}`.trim() || '—',
          lote: el.numeroLoteProducto,
          fecha: el.fecha,
          responsable: el.responsable,
          ingredientes: nombres('ingrediente'),
          trazas: nombres('trazas'),
          contaminacion: nombres('contaminacion_cruzada'),
          sinDeclarar: GRUPOS_ALERGENOS.filter(g => snap.mapa?.[g.codigo] === 'sin_declarar').length,
        };
      }),
    });
  }

  return baseInforme(d, 'alergenos', 'Alérgenos', 'Declaración de los 14 grupos de alérgenos (Reglamento (UE) 1169/2011, Anexo II) por producto y matriz de herencia automática por receta desde ingredientes y subrecetas. «Sin declarar» significa que no consta declaración: nunca equivale a ausencia. La ausencia solo se afirma cuando todas las materias primas finales la declaran documentalmente.', f, secciones,
    ['La ausencia de un alérgeno solo se afirma cuando consta como «ausencia documentada» con su fuente documental. Las elaboraciones históricas conservan su foto de alérgenos del momento de elaborar y no se modifican retrospectivamente.']);
}

async function informeTrazabilidad(d: DatosInforme, f: FiltrosInforme): Promise<InformeGenerado> {
  const informe = await trazabilidadService.informe();
  const columnasCadena: ColumnaInforme[] = [
    { clave: 'producto', titulo: 'Producto', ancho: 40 },
    { clave: 'numeroLote', titulo: 'Nº lote', ancho: 22 },
    { clave: 'proveedor', titulo: 'Proveedor', ancho: 32 },
    { clave: 'documento', titulo: 'Documento', ancho: 30 },
    { clave: 'establecimiento', titulo: 'Establecimiento', ancho: 28 },
    { clave: 'fechaEntrada', titulo: 'Entrada', ancho: 20, formato: 'fecha' },
    { clave: 'fechaCaducidad', titulo: 'Vencimiento', ancho: 20, formato: 'fecha' },
    { clave: 'estado', titulo: 'Estado', ancho: 20 },
  ];
  const resultados = await trazabilidadService.buscar('');
  const visibles = resultados.filter(r =>
    (!f.establecimientoId || r.lote.establecimientoId === f.establecimientoId) &&
    (!f.proveedorId || r.lote.proveedorId === f.proveedorId) &&
    (!f.materiaPrimaId || r.lote.materiaPrimaId === f.materiaPrimaId) &&
    (!f.loteId || r.lote.id === f.loteId) &&
    enRango(r.fechaEntrada, f));
  return baseInforme(d, 'trazabilidad', 'Trazabilidad completa', 'Cadena proveedor → documento → recepción → lote → movimientos → elaboración → producto → destino, con cobertura y relaciones rotas.', f, [
    {
      titulo: 'Cobertura de la cadena',
      columnas: [
        { clave: 'concepto', titulo: 'Concepto', ancho: 60 },
        { clave: 'valor', titulo: 'Lotes', ancho: 20, alineacion: 'right', formato: 'numero' },
      ],
      filas: [
        { concepto: 'Lotes totales', valor: informe.totalLotes },
        { concepto: 'Con proveedor vinculado', valor: informe.conProveedor },
        { concepto: 'Con documento (factura/albarán)', valor: informe.conDocumento },
        { concepto: 'Con recepción registrada', valor: informe.conRecepcion },
        { concepto: 'Con movimientos', valor: informe.conMovimientos },
        { concepto: 'En elaboraciones', valor: informe.enElaboraciones },
        { concepto: 'Con destino a cliente', valor: informe.vendidos },
      ],
    },
    {
      titulo: 'Lotes y su cadena',
      columnas: columnasCadena,
      filas: visibles.map(r => ({
        producto: r.producto, numeroLote: r.lote.numeroLote, proveedor: r.proveedor,
        documento: r.documento, establecimiento: r.establecimiento,
        fechaEntrada: r.fechaEntrada, fechaCaducidad: r.fechaCaducidad, estado: r.estado,
      })),
    },
    {
      titulo: 'Relaciones rotas o huérfanas',
      columnas: [
        { clave: 'lote', titulo: 'Lote', ancho: 30 },
        { clave: 'problema', titulo: 'Problema detectado', ancho: 90 },
      ],
      filas: informe.huerfanos.map(h => ({ lote: h.lote, problema: h.problema })),
    },
    {
      titulo: 'Destinos registrados',
      columnas: [
        { clave: 'destino', titulo: 'Destino', ancho: 60 },
        { clave: 'cantidad', titulo: 'Cantidad', ancho: 24, alineacion: 'right', formato: 'numero' },
        { clave: 'unidad', titulo: 'Unidad', ancho: 18 },
      ],
      filas: informe.porDestino.map(x => ({ destino: x.destino, cantidad: redondear(x.cantidad), unidad: x.unidad })),
    },
  ]);
}

async function informeRetirada(d: DatosInforme, f: FiltrosInforme): Promise<InformeGenerado> {
  if (!f.loteId) throw new Error('Selecciona un lote para generar el informe de retirada.');
  const alcance = await trazabilidadService.simularRetirada(f.loteId);
  const origen = alcance.loteOrigen;
  const columnasStock: ColumnaInforme[] = [
    { clave: 'producto', titulo: 'Producto', ancho: 44 },
    { clave: 'numeroLote', titulo: 'Nº lote', ancho: 24 },
    { clave: 'cantidad', titulo: 'Cantidad en riesgo', ancho: 26, alineacion: 'right', formato: 'numero' },
    { clave: 'unidad', titulo: 'Unidad', ancho: 16 },
    { clave: 'establecimiento', titulo: 'Establecimiento', ancho: 32 },
  ];
  return baseInforme(d, 'retirada', 'Retirada de productos', `Alcance de la retirada del lote ${origen.numeroLote} (${nombreMateria(d, origen.materiaPrimaId)}): lotes derivados, elaboraciones, productos terminados y clientes afectados.`, f, [
    {
      titulo: 'Resumen del alcance',
      columnas: [
        { clave: 'concepto', titulo: 'Concepto', ancho: 60 },
        { clave: 'valor', titulo: 'Cantidad', ancho: 30 },
      ],
      filas: [
        { concepto: 'Lote de origen', valor: `${nombreMateria(d, origen.materiaPrimaId)} · ${origen.numeroLote}` },
        { concepto: 'Lotes afectados (incluido el origen)', valor: alcance.lotesAfectados.length },
        { concepto: 'Elaboraciones afectadas', valor: alcance.elaboraciones.length },
        { concepto: 'Productos terminados afectados', valor: alcance.productosTerminados.length },
        { concepto: 'Clientes/destinos afectados', valor: alcance.clientes.length },
        { concepto: 'Valor en riesgo (stock a coste)', valor: fmtMoneda(alcance.valorEnRiesgo) },
        ...(alcance.sinCoste ? [{ concepto: 'Lotes afectados sin coste registrado', valor: alcance.sinCoste }] : []),
      ],
    },
    {
      titulo: 'Stock en riesgo por lote',
      columnas: columnasStock,
      filas: alcance.stockEnRiesgo.map(s => ({ producto: s.producto, numeroLote: s.numeroLote, cantidad: s.cantidad, unidad: s.unidad, establecimiento: s.establecimiento })),
    },
    {
      titulo: 'Productos terminados en riesgo',
      columnas: [
        { clave: 'nombre', titulo: 'Producto', ancho: 50 },
        { clave: 'numeroLote', titulo: 'Nº lote', ancho: 26 },
        { clave: 'cantidad', titulo: 'Cantidad', ancho: 22, alineacion: 'right', formato: 'numero' },
        { clave: 'unidad', titulo: 'Unidad', ancho: 16 },
      ],
      filas: alcance.stockProductoTerminado.map(p => ({ nombre: p.nombre, numeroLote: p.numeroLote, cantidad: p.cantidad, unidad: p.unidad })),
    },
    {
      titulo: 'Clientes y destinos a notificar',
      columnas: [
        { clave: 'cliente', titulo: 'Cliente / destino', ancho: 56 },
        { clave: 'cantidad', titulo: 'Cantidad', ancho: 24, alineacion: 'right', formato: 'numero' },
        { clave: 'unidad', titulo: 'Unidad', ancho: 16 },
        { clave: 'fecha', titulo: 'Fecha', ancho: 24, formato: 'fechaHora' },
      ],
      filas: alcance.clientes.map(c => ({ cliente: c.cliente, cantidad: redondear(c.cantidad), unidad: c.unidad, fecha: c.fecha ?? null })),
    },
    {
      titulo: 'Elaboraciones afectadas',
      columnas: [
        { clave: 'producto', titulo: 'Producto elaborado', ancho: 44 },
        { clave: 'numeroLote', titulo: 'Nº lote producto', ancho: 26 },
        { clave: 'fecha', titulo: 'Fecha', ancho: 24, formato: 'fechaHora' },
        { clave: 'responsable', titulo: 'Responsable', ancho: 30 },
        { clave: 'cantidad', titulo: 'Cantidad producida', ancho: 26, alineacion: 'right', formato: 'numero' },
        { clave: 'unidad', titulo: 'Unidad', ancho: 16 },
      ],
      filas: alcance.elaboraciones.map(el => ({
        producto: d.productos.find(p => p.id === el.productoTerminadoId)?.nombre ?? 'Producto no disponible',
        numeroLote: el.numeroLoteProducto, fecha: el.fecha, responsable: el.responsable,
        cantidad: el.cantidadProducida, unidad: el.unidadProducto,
      })),
    },
  ], ['Este informe calcula el alcance de la retirada sin modificar registros. La retirada efectiva se ejecuta desde Trazabilidad (retirada guiada con motivo y responsable) y debe comunicarse a los clientes afectados.']);
}

function informeValoracion(d: DatosInforme, f: FiltrosInforme): InformeGenerado {
  const lotes = enriquecerLotes(d, filtrarLotes(d, f)).filter(l => l.cantidadActual > 0);
  const total = redondear(lotes.reduce((s, l) => s + (l.valor ?? 0), 0));
  const sinCoste = lotes.filter(l => l.valor === undefined);
  const porProducto = new Map<string, { cantidad: number; valor: number; unidad: string; lotes: number }>();
  for (const l of lotes) {
    const acc = porProducto.get(l.producto) ?? { cantidad: 0, valor: 0, unidad: l.unidad, lotes: 0 };
    acc.cantidad += l.cantidadActual; acc.valor += l.valor ?? 0; acc.lotes += 1;
    porProducto.set(l.producto, acc);
  }
  const porSede = new Map<string, number>();
  for (const l of lotes) porSede.set(l.establecimiento, (porSede.get(l.establecimiento) ?? 0) + (l.valor ?? 0));
  return baseInforme(d, 'valoracion', 'Valoración económica de existencias', 'Valoración del stock actual a coste unitario registrado en cada lote.', f, [
    {
      titulo: 'Valoración por producto',
      columnas: [
        { clave: 'producto', titulo: 'Producto', ancho: 52 },
        { clave: 'lotes', titulo: 'Lotes', ancho: 16, alineacion: 'right', formato: 'numero' },
        { clave: 'cantidad', titulo: 'Cantidad en stock', ancho: 28, alineacion: 'right', formato: 'numero' },
        { clave: 'unidad', titulo: 'Unidad', ancho: 16 },
        { clave: 'valor', titulo: 'Valor (€)', ancho: 26, alineacion: 'right', formato: 'moneda' },
      ],
      filas: [...porProducto.entries()].sort((a, b) => b[1].valor - a[1].valor).map(([producto, v]) => ({
        producto, lotes: v.lotes, cantidad: redondear(v.cantidad), unidad: v.unidad, valor: redondear(v.valor),
      })),
      resumen: [
        { etiqueta: 'Valor total de existencias', valor: fmtMoneda(total) },
        { etiqueta: 'Lotes con stock sin coste registrado', valor: String(sinCoste.length) },
      ],
    },
    {
      titulo: 'Valoración por establecimiento',
      columnas: [
        { clave: 'establecimiento', titulo: 'Establecimiento', ancho: 60 },
        { clave: 'valor', titulo: 'Valor (€)', ancho: 30, alineacion: 'right', formato: 'moneda' },
      ],
      filas: [...porSede.entries()].sort((a, b) => b[1] - a[1]).map(([establecimiento, valor]) => ({ establecimiento, valor: redondear(valor) })),
    },
    {
      titulo: 'Detalle por lote',
      columnas: [
        { clave: 'producto', titulo: 'Producto', ancho: 44 },
        { clave: 'numeroLote', titulo: 'Nº lote', ancho: 24 },
        { clave: 'establecimiento', titulo: 'Establecimiento', ancho: 30 },
        { clave: 'cantidadActual', titulo: 'Cantidad', ancho: 20, alineacion: 'right', formato: 'numero' },
        { clave: 'unidad', titulo: 'Unidad', ancho: 14 },
        { clave: 'costeUnitario', titulo: 'Coste unitario (€)', ancho: 26, alineacion: 'right', formato: 'moneda' },
        { clave: 'valor', titulo: 'Valor (€)', ancho: 24, alineacion: 'right', formato: 'moneda' },
      ],
      filas: lotes.sort((a, b) => (b.valor ?? 0) - (a.valor ?? 0)).map(l => ({
        producto: l.producto, numeroLote: l.numeroLote, establecimiento: l.establecimiento,
        cantidadActual: l.cantidadActual, unidad: l.unidad, costeUnitario: l.costeUnitario ?? null, valor: l.valor ?? null,
      })),
    },
  ], sinCoste.length ? [`${sinCoste.length} lote(s) con stock no tienen coste unitario registrado y no computan en la valoración.`] : []);
}

function informePerdidas(d: DatosInforme, f: FiltrosInforme): InformeGenerado {
  const movimientos = filtrarMovimientos(d, f);
  const resumen: ResumenPerdidas = calcularPerdidas(movimientos, d.lotePorId);
  const detalle = movimientos.filter(esMovimientoPerdida);
  return baseInforme(d, 'perdidas', 'Pérdidas económicas', 'Pérdidas por caducidades, mermas, roturas y retiradas, valoradas a coste.', f, [
    {
      titulo: 'Resumen por categoría',
      columnas: [
        { clave: 'categoria', titulo: 'Categoría', ancho: 36 },
        { clave: 'movimientos', titulo: 'Movimientos', ancho: 22, alineacion: 'right', formato: 'numero' },
        { clave: 'cantidad', titulo: 'Cantidad', ancho: 24, alineacion: 'right', formato: 'numero' },
        { clave: 'valor', titulo: 'Valor (€)', ancho: 26, alineacion: 'right', formato: 'moneda' },
        { clave: 'sinCoste', titulo: 'Sin coste', ancho: 20, alineacion: 'right', formato: 'numero' },
      ],
      filas: resumen.porCategoria.map(c => ({ categoria: c.etiqueta, movimientos: c.movimientos, cantidad: redondear(c.cantidad), valor: redondear(c.valor), sinCoste: c.sinCoste })),
      resumen: [
        { etiqueta: 'Pérdidas totales valoradas', valor: fmtMoneda(redondear(resumen.total)) },
        { etiqueta: 'Movimientos de pérdida', valor: String(resumen.movimientosPerdida) },
        ...(resumen.sinCoste ? [{ etiqueta: 'Movimientos sin coste (no valorados)', valor: String(resumen.sinCoste) }] : []),
      ],
    },
    {
      titulo: 'Detalle de pérdidas',
      columnas: COLUMNAS_MOVIMIENTO,
      filas: detalle.map(m => filaMovimiento(d, m)),
    },
  ], ['Se valoran a coste unitario registrado en el movimiento o en el lote. Los movimientos sin coste se listan pero no computan en el total.']);
}

function informeIncidencias(d: DatosInforme, f: FiltrosInforme): InformeGenerado {
  const enPeriodo = (fecha: string) => enRango(fecha, f);
  const deProveedor = d.proveedores.flatMap(p =>
    (p.incidencias ?? [])
      .filter(i => enPeriodo(i.fecha))
      .map(i => ({
        origen: 'Proveedor', referencia: p.nombre, fecha: i.fecha,
        descripcion: i.descripcion, medida: i.medidaCorrectiva, estado: i.cerrada ? 'Cerrada' : 'Abierta',
        responsable: '—',
      })));
  const deEntrada = d.entradas
    .filter(e => e.incidencias.trim() || e.medidasCorrectoras.trim())
    .filter(e => enPeriodo(e.fechaEntrada))
    .filter(e => (!f.establecimientoId || e.establecimientoId === f.establecimientoId) && (!f.proveedorId || e.proveedorId === f.proveedorId) && (!f.materiaPrimaId || e.materiaPrimaId === f.materiaPrimaId))
    .map(e => ({
      origen: 'Recepción', referencia: `${e.loteInterno} · ${nombreMateria(d, e.materiaPrimaId)}`,
      fecha: e.fechaEntrada, descripcion: e.incidencias || 'Sin descripción',
      medida: e.medidasCorrectoras || 'Sin medida registrada',
      estado: RESULTADO_ENTRADA[e.resultadoControl] ?? e.resultadoControl,
      responsable: e.responsableRecepcion,
    }));
  const deMovimiento = d.movimientos
    .filter(m => ['rotura', 'merma', 'retirada', 'destruccion', 'caducado'].includes(m.subtipo ?? '') && enRango(fechaMovimiento(m), f))
    .filter(m => (!f.establecimientoId || m.establecimientoId === f.establecimientoId) && (!f.materiaPrimaId || m.materiaPrimaId === f.materiaPrimaId) && (!f.loteId || m.loteId === f.loteId))
    .map(m => ({
      origen: 'Movimiento', referencia: `${etiquetaMovimiento(m)} · ${nombreMateria(d, m.materiaPrimaId)} · Lote ${d.lotePorId.get(m.loteId)?.numeroLote ?? '—'}`,
      fecha: fechaMovimiento(m), descripcion: m.motivo || 'Sin motivo registrado',
      medida: m.destino ? `Destino: ${m.destino}` : 'Sin destino registrado',
      estado: (m.subtipo ? DEFINICION_POR_SUBTIPO[m.subtipo]?.etiqueta : undefined) ?? etiquetaMovimiento(m),
      responsable: m.responsable ?? m.usuarioId ?? '—',
    }));
  const deDocumento = d.documentosArchivo
    .filter(doc => doc.categoria === 'incidencia' || doc.categoria === 'documento_retirada')
    .filter(doc => enPeriodo(doc.fechaDocumento ?? doc.createdAt))
    .map(doc => ({
      origen: 'Documento', referencia: doc.nombre,
      fecha: doc.fechaDocumento ?? doc.createdAt,
      descripcion: doc.descripcion || `${ETIQUETA_CATEGORIA[doc.categoria]} adjunto al almacén documental`,
      medida: 'Consultar el documento en Gestión documental',
      estado: ETIQUETA_CATEGORIA[doc.categoria],
      responsable: doc.subidoPor ?? '—',
    }));
  const todas = [...deProveedor, ...deEntrada, ...deMovimiento, ...deDocumento].sort((a, b) => a.fecha.localeCompare(b.fecha));
  return baseInforme(d, 'incidencias', 'Incidencias y medidas correctoras', 'Incidencias registradas en proveedores, recepciones, movimientos y documentos, con su medida correctora.', f, [{
    titulo: 'Incidencias',
    columnas: [
      { clave: 'fecha', titulo: 'Fecha', ancho: 24, formato: 'fechaHora' },
      { clave: 'origen', titulo: 'Origen', ancho: 20 },
      { clave: 'referencia', titulo: 'Referencia', ancho: 44 },
      { clave: 'descripcion', titulo: 'Incidencia', ancho: 56 },
      { clave: 'medida', titulo: 'Medida correctora', ancho: 48 },
      { clave: 'estado', titulo: 'Estado', ancho: 24 },
      { clave: 'responsable', titulo: 'Responsable', ancho: 28 },
    ],
    filas: todas.map(i => ({ ...i })),
    resumen: [
      { etiqueta: 'Incidencias totales', valor: String(todas.length) },
      { etiqueta: 'De proveedores', valor: String(deProveedor.length) },
      { etiqueta: 'De recepciones', valor: String(deEntrada.length) },
      { etiqueta: 'De movimientos', valor: String(deMovimiento.length) },
      { etiqueta: 'Documentales', valor: String(deDocumento.length) },
      { etiqueta: 'Abiertas (proveedor)', valor: String(deProveedor.filter(i => i.estado === 'Abierta').length) },
    ],
  }]);
}

function informeNutricion(d: DatosInforme, f: FiltrosInforme): InformeGenerado {
  const materias = d.materias
    .filter(m => (!f.materiaPrimaId || m.id === f.materiaPrimaId) && (!f.proveedorId || m.proveedorPreferidoId === f.proveedorId))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const columnas: ColumnaInforme[] = [
    { clave: 'producto', titulo: 'Materia prima', ancho: 40 },
    { clave: 'codigo', titulo: 'Código', ancho: 16 },
    { clave: 'base', titulo: 'Base', ancho: 12 },
    { clave: 'energiaKj', titulo: 'Energía (kJ)', ancho: 16, alineacion: 'right', formato: 'numero' },
    { clave: 'energiaKcal', titulo: 'Energía (kcal)', ancho: 16, alineacion: 'right', formato: 'numero' },
    { clave: 'grasas', titulo: 'Grasas (g)', ancho: 14, alineacion: 'right', formato: 'numero' },
    { clave: 'saturadas', titulo: 'Saturadas (g)', ancho: 16, alineacion: 'right', formato: 'numero' },
    { clave: 'hidratos', titulo: 'Hidratos (g)', ancho: 16, alineacion: 'right', formato: 'numero' },
    { clave: 'azucares', titulo: 'Azúcares (g)', ancho: 16, alineacion: 'right', formato: 'numero' },
    { clave: 'proteinas', titulo: 'Proteínas (g)', ancho: 16, alineacion: 'right', formato: 'numero' },
    { clave: 'sal', titulo: 'Sal (g)', ancho: 12, alineacion: 'right', formato: 'numero' },
    { clave: 'fibra', titulo: 'Fibra (g)', ancho: 12, alineacion: 'right', formato: 'numero' },
    { clave: 'procedencia', titulo: 'Procedencia', ancho: 34 },
    { clave: 'estado', titulo: 'Estado', ancho: 18 },
  ];
  const filas = materias.map(m => {
    const n = m.nutricion;
    const estado = estadoNutricional(n);
    return {
      producto: m.nombre,
      codigo: m.codigo ?? '—',
      base: n ? (n.base === '100g' ? '100 g' : '100 ml') : '—',
      energiaKj: n?.valores.energiaKj ?? null,
      energiaKcal: n?.valores.energiaKcal ?? null,
      grasas: n?.valores.grasas ?? null,
      saturadas: n?.valores.saturadas ?? null,
      hidratos: n?.valores.hidratos ?? null,
      azucares: n?.valores.azucares ?? null,
      proteinas: n?.valores.proteinas ?? null,
      sal: n?.valores.sal ?? null,
      fibra: n?.valores.fibra ?? null,
      procedencia: n?.procedencia?.tipo || n?.fuente
        ? `${etiquetaProcedencia(n.procedencia?.tipo)}${n.procedencia?.fecha ? ` · ${n.procedencia.fecha}` : ''}${n.procedencia?.version ? ` · ${n.procedencia.version}` : ''}${n.procedencia?.responsable ? ` · ${n.procedencia.responsable}` : ''}`
        : 'Sin procedencia registrada',
      estado: estado === 'completa' ? (n?.validada ? 'Validada' : 'Completa') : estado === 'incompleta' ? 'Incompleta' : 'Sin datos',
    };
  });
  const completas = materias.filter(m => estadoNutricional(m.nutricion) === 'completa').length;
  const sinDatos = materias.filter(m => estadoNutricional(m.nutricion) === 'sin_datos').length;
  const validadas = materias.filter(m => m.nutricion?.validada).length;

  const secciones: SeccionInforme[] = [{
    titulo: 'Composición nutricional por materia prima',
    columnas,
    filas,
    resumen: [
      { etiqueta: 'Materias primas incluidas', valor: String(materias.length) },
      { etiqueta: 'Composición completa', valor: String(completas) },
      { etiqueta: 'Validadas definitivamente', valor: String(validadas) },
      { etiqueta: 'Sin datos nutricionales', valor: String(sinDatos) },
    ],
  }];

  // Elaboraciones calculadas (por 100 g cuando el peso final es en gramos).
  const elaboraciones = d.elaboraciones
    .filter(e => (!f.establecimientoId || e.establecimientoId === f.establecimientoId) && (!f.loteId || e.productoTerminadoId === f.loteId))
    .sort((a, b) => b.fecha.localeCompare(a.fecha));
  if (elaboraciones.length) {
    const filasElab = elaboraciones.map(el => {
      const resultado = calcularNutricionElaboracion(el, d.materiaPorId);
      const por100 = resultado.por100g;
      return {
        producto: d.productos.find(p => p.id === el.productoTerminadoId)?.nombre ?? 'Producto terminado',
        lote: el.numeroLoteProducto,
        energiaKcal: por100?.energiaKcal !== undefined ? Math.round(por100.energiaKcal) : null,
        grasas: por100?.grasas !== undefined ? Math.round(por100.grasas * 10) / 10 : null,
        hidratos: por100?.hidratos !== undefined ? Math.round(por100.hidratos * 10) / 10 : null,
        proteinas: por100?.proteinas !== undefined ? Math.round(por100.proteinas * 10) / 10 : null,
        sal: por100?.sal !== undefined ? Math.round(por100.sal * 10) / 10 : null,
        estado: resultado.completa ? 'Completa' : 'Incompleta',
      };
    });
    secciones.push({
      titulo: 'Valoración nutricional de elaboraciones (por 100 g)',
      columnas: [
        { clave: 'producto', titulo: 'Producto elaborado', ancho: 44 },
        { clave: 'lote', titulo: 'Lote', ancho: 22 },
        { clave: 'energiaKcal', titulo: 'Energía (kcal/100 g)', ancho: 24, alineacion: 'right', formato: 'numero' },
        { clave: 'grasas', titulo: 'Grasas (g/100 g)', ancho: 20, alineacion: 'right', formato: 'numero' },
        { clave: 'hidratos', titulo: 'Hidratos (g/100 g)', ancho: 22, alineacion: 'right', formato: 'numero' },
        { clave: 'proteinas', titulo: 'Proteínas (g/100 g)', ancho: 22, alineacion: 'right', formato: 'numero' },
        { clave: 'sal', titulo: 'Sal (g/100 g)', ancho: 18, alineacion: 'right', formato: 'numero' },
        { clave: 'estado', titulo: 'Estado', ancho: 16 },
      ],
      filas: filasElab,
    });
  }

  const bloqueantes = materias.flatMap(m => validarComposicion(m.nutricion).bloqueantes.map(b => `${m.nombre}: ${b}`));
  return baseInforme(d, 'nutricion', 'Valoración nutricional', 'Composición nutricional por 100 g o 100 ml de las materias primas, con procedencia documentada, y valoración calculada de las elaboraciones registradas. Los valores ausentes figuran como desconocidos: nunca se inventan.', f, secciones,
    bloqueantes.length ? [`Pendientes de completar o corregir: ${bloqueantes.slice(0, 10).join(' ')}`] : []);
}

async function informeRecetas(d: DatosInforme, f: FiltrosInforme): Promise<InformeGenerado> {
  const recetas = await recetaService.listarRecetas();
  const recetasPorId = new Map(recetas.map(r => [r.id, r]));
  const columnas: ColumnaInforme[] = [
    { clave: 'codigo', titulo: 'Código', ancho: 14 },
    { clave: 'nombre', titulo: 'Denominación', ancho: 36 },
    { clave: 'categoria', titulo: 'Categoría', ancho: 20 },
    { clave: 'version', titulo: 'Versión', ancho: 12, alineacion: 'right', formato: 'numero' },
    { clave: 'fechaRevision', titulo: 'Revisión', ancho: 16, formato: 'fecha' },
    { clave: 'pesoInicial', titulo: 'Peso inicial', ancho: 16, alineacion: 'right', formato: 'numero' },
    { clave: 'pesoFinal', titulo: 'Peso final', ancho: 16, alineacion: 'right', formato: 'numero' },
    { clave: 'rendimiento', titulo: 'Rendimiento (%)', ancho: 18, alineacion: 'right', formato: 'numero' },
    { clave: 'mermas', titulo: 'Mermas', ancho: 16, alineacion: 'right', formato: 'numero' },
    { clave: 'raciones', titulo: 'Raciones', ancho: 12, alineacion: 'right', formato: 'numero' },
    { clave: 'gramajeRacion', titulo: 'Gramaje ración', ancho: 16, alineacion: 'right', formato: 'numero' },
    { clave: 'subrecetas', titulo: 'Subrecetas', ancho: 30 },
    { clave: 'coste', titulo: 'Coste estimado (€)', ancho: 20, alineacion: 'right', formato: 'moneda' },
    { clave: 'estado', titulo: 'Estado', ancho: 16 },
  ];
  const filas = recetas.map(r => {
    const resultado = calcularRecetaMaestra(r, recetasPorId, d.materiaPorId);
    return {
      codigo: r.codigo || '—',
      nombre: r.nombre,
      categoria: r.categoria ?? '—',
      version: r.version,
      fechaRevision: r.fechaRevision,
      pesoInicial: redondear(resultado.pesoInicial),
      pesoFinal: redondear(resultado.nutricional.pesoFinal),
      rendimiento: resultado.rendimiento !== undefined ? redondear(resultado.rendimiento * 100) : null,
      mermas: redondear(resultado.mermasTotales),
      raciones: r.raciones ?? null,
      gramajeRacion: r.pesoRacion ?? null,
      subrecetas: (r.subrecetas ?? []).map(s => recetasPorId.get(s.recetaId)?.nombre ?? 'Subreceta no disponible').join(', ') || '—',
      coste: resultado.coste ? redondear(resultado.coste.total) : null,
      estado: r.validada ? 'Validada' : 'Sin validar',
    };
  });
  const secciones: SeccionInforme[] = [{
    titulo: 'Recetas maestras',
    columnas,
    filas,
    resumen: [
      { etiqueta: 'Recetas maestras', valor: String(recetas.length) },
      { etiqueta: 'Con subrecetas', valor: String(recetas.filter(r => (r.subrecetas ?? []).length > 0).length) },
      { etiqueta: 'Validadas definitivamente', valor: String(recetas.filter(r => r.validada).length) },
    ],
  }];

  const detalleFilas: Record<string, string | number | null>[] = [];
  for (const r of recetas) {
    const resultado = calcularRecetaMaestra(r, recetasPorId, d.materiaPorId);
    for (const det of resultado.resolucion.detalle) {
      detalleFilas.push({
        receta: `${r.codigo} · ${r.nombre}`,
        ingrediente: det.nombre,
        cantidad: redondear(det.cantidad),
        unidad: det.unidad,
        ruta: det.ruta.join(' → '),
      });
    }
  }
  if (detalleFilas.length) {
    secciones.push({
      titulo: 'Composición recursiva (materias primas finales)',
      columnas: [
        { clave: 'receta', titulo: 'Receta', ancho: 36 },
        { clave: 'ingrediente', titulo: 'Materia prima final', ancho: 36 },
        { clave: 'cantidad', titulo: 'Cantidad', ancho: 16, alineacion: 'right', formato: 'numero' },
        { clave: 'unidad', titulo: 'Unidad', ancho: 14 },
        { clave: 'ruta', titulo: 'Ruta de subrecetas', ancho: 44 },
      ],
      filas: detalleFilas,
    });
  }

  const elaboracionesReceta = d.elaboraciones.filter(e => e.recetaId);
  if (elaboracionesReceta.length) {
    secciones.push({
      titulo: 'Elaboraciones desde receta maestra',
      columnas: [
        { clave: 'receta', titulo: 'Receta aplicada', ancho: 36 },
        { clave: 'lote', titulo: 'Lote producto', ancho: 22 },
        { clave: 'fecha', titulo: 'Fecha', ancho: 24, formato: 'fechaHora' },
        { clave: 'responsable', titulo: 'Responsable', ancho: 28 },
        { clave: 'cantidad', titulo: 'Cantidad producida', ancho: 24, alineacion: 'right', formato: 'numero' },
        { clave: 'unidad', titulo: 'Unidad', ancho: 14 },
      ],
      filas: elaboracionesReceta.map(e => ({
        receta: `${e.recetaCodigo ?? ''} v${e.recetaVersion ?? ''}`.trim(),
        lote: e.numeroLoteProducto,
        fecha: e.fecha,
        responsable: e.responsable,
        cantidad: e.cantidadProducida,
        unidad: e.unidadProducto,
      })),
    });
  }

  return baseInforme(d, 'recetas', 'Recetas maestras y subrecetas', 'Ficha resumida de las recetas maestras con su composición recursiva, rendimiento, mermas, raciones y coste estimado desde las materias primas finales. La nutrición, el coste y los alérgenos no se duplican en las recetas padre.', f, secciones,
    ['Las referencias circulares están bloqueadas: ninguna receta puede contenerse a sí misma, ni directa ni indirectamente.']);
}

async function informeEscandallos(d: DatosInforme, f: FiltrosInforme): Promise<InformeGenerado> {
  const escandallos = await escandalloService.escandallosVigentes();
  const porReceta = new Map(escandallos.map(e => [e.recetaId, e]));
  const recetas = await recetaService.listarRecetas();

  const columnas: ColumnaInforme[] = [
    { clave: 'codigo', titulo: 'Código', ancho: 14 },
    { clave: 'nombre', titulo: 'Denominación', ancho: 34 },
    { clave: 'version', titulo: 'Versión', ancho: 12, alineacion: 'right', formato: 'numero' },
    { clave: 'metodo', titulo: 'Método de precio', ancho: 26 },
    { clave: 'materiasPrimas', titulo: 'Materias primas (€)', ancho: 20, alineacion: 'right', formato: 'moneda' },
    { clave: 'mermas', titulo: 'Mermas imputadas (€)', ancho: 22, alineacion: 'right', formato: 'moneda' },
    { clave: 'manoObra', titulo: 'Mano de obra (€)', ancho: 18, alineacion: 'right', formato: 'moneda' },
    { clave: 'energia', titulo: 'Energía (€)', ancho: 16, alineacion: 'right', formato: 'moneda' },
    { clave: 'envases', titulo: 'Envases (€)', ancho: 16, alineacion: 'right', formato: 'moneda' },
    { clave: 'otros', titulo: 'Otros costes (€)', ancho: 18, alineacion: 'right', formato: 'moneda' },
    { clave: 'costeTotal', titulo: 'Coste total (€)', ancho: 18, alineacion: 'right', formato: 'moneda' },
    { clave: 'costeKg', titulo: 'Coste/kg (€)', ancho: 16, alineacion: 'right', formato: 'moneda' },
    { clave: 'costeUnidad', titulo: 'Coste/unidad (€)', ancho: 18, alineacion: 'right', formato: 'moneda' },
    { clave: 'costeRacion', titulo: 'Coste/ración (€)', ancho: 18, alineacion: 'right', formato: 'moneda' },
    { clave: 'precioSinIva', titulo: 'Precio sin IVA (€)', ancho: 18, alineacion: 'right', formato: 'moneda' },
    { clave: 'iva', titulo: 'IVA (%)', ancho: 12, alineacion: 'right', formato: 'numero' },
    { clave: 'precioConIva', titulo: 'Precio con IVA (€)', ancho: 18, alineacion: 'right', formato: 'moneda' },
    { clave: 'beneficio', titulo: 'Beneficio estimado (€)', ancho: 22, alineacion: 'right', formato: 'moneda' },
    { clave: 'margen', titulo: 'Margen s/ventas (%)', ancho: 20, alineacion: 'right', formato: 'numero' },
    { clave: 'recargo', titulo: 'Recargo s/costes (%)', ancho: 20, alineacion: 'right', formato: 'numero' },
    { clave: 'estado', titulo: 'Estado', ancho: 14 },
  ];
  const filas = recetas.map(r => {
    const e = porReceta.get(r.id);
    const otros = e ? (e.otrosDirectos ?? 0) + (e.otrosIndirectos ?? 0) : undefined;
    return {
      codigo: r.codigo || '—',
      nombre: r.nombre,
      version: r.version,
      metodo: e ? etiquetaMetodo(e.metodoGlobal) : '—',
      materiasPrimas: e?.costeMateriasPrimas !== undefined ? redondear(e.costeMateriasPrimas) : null,
      mermas: e?.costeMermas !== undefined ? redondear(e.costeMermas) : null,
      manoObra: e?.costeManoObra !== undefined ? redondear(e.costeManoObra) : null,
      energia: e?.costeEnergetico !== undefined ? redondear(e.costeEnergetico) : null,
      envases: e?.costeEnvases !== undefined ? redondear(e.costeEnvases) : null,
      otros: otros !== undefined && (e?.otrosDirectos !== undefined || e?.otrosIndirectos !== undefined) ? redondear(otros) : null,
      costeTotal: e?.costeTotal !== undefined ? redondear(e.costeTotal) : null,
      costeKg: e?.costePorKg !== undefined ? redondear(e.costePorKg) : null,
      costeUnidad: e?.costePorUnidad !== undefined ? redondear(e.costePorUnidad) : null,
      costeRacion: e?.costePorRacion !== undefined ? redondear(e.costePorRacion) : null,
      precioSinIva: e?.precioVentaSinIva !== undefined ? redondear(e.precioVentaSinIva) : null,
      iva: e?.ivaPorcentaje ?? null,
      precioConIva: e?.precioVentaConIva !== undefined ? redondear(e.precioVentaConIva) : null,
      beneficio: e?.beneficioEstimado !== undefined ? redondear(e.beneficioEstimado) : null,
      margen: e?.margenSobreVentas !== undefined ? redondear(e.margenSobreVentas * 100) : null,
      recargo: e?.recargoSobreCostes !== undefined ? redondear(e.recargoSobreCostes * 100) : null,
      estado: e ? (e.completo ? 'Completo' : 'Incompleto') : '—',
    };
  });
  const secciones: SeccionInforme[] = [{
    titulo: 'Escandallos económicos vigentes',
    columnas,
    filas,
    resumen: [
      { etiqueta: 'Recetas con escandallo', valor: String(recetas.length) },
      { etiqueta: 'Escandallos completos', valor: String(escandallos.filter(e => e.completo).length) },
      { etiqueta: 'Con precio de venta', valor: String(escandallos.filter(e => e.precioVentaSinIva !== undefined).length) },
    ],
  }];

  // Detalle por materia prima final, con el método y la fuente del precio.
  const detalleFilas: Record<string, string | number | null>[] = [];
  for (const e of escandallos) {
    for (const l of e.lineas) {
      detalleFilas.push({
        receta: `${e.codigo} · ${e.nombre}`,
        materiaPrima: l.nombre,
        cantidad: redondear(l.cantidad),
        unidad: l.unidad,
        precioUnitario: l.precioUnitario !== undefined ? redondear(l.precioUnitario) : null,
        metodo: l.metodo ? etiquetaMetodo(l.metodo) : '—',
        fuente: l.fuentePrecio ?? '—',
        coste: l.coste !== undefined ? redondear(l.coste) : null,
        ruta: l.ruta.join(' → '),
      });
    }
  }
  if (detalleFilas.length) {
    secciones.push({
      titulo: 'Detalle por materia prima (precio unitario y método)',
      columnas: [
        { clave: 'receta', titulo: 'Receta', ancho: 34 },
        { clave: 'materiaPrima', titulo: 'Materia prima final', ancho: 32 },
        { clave: 'cantidad', titulo: 'Cantidad', ancho: 14, alineacion: 'right', formato: 'numero' },
        { clave: 'unidad', titulo: 'Unidad', ancho: 12 },
        { clave: 'precioUnitario', titulo: 'Precio unitario (€)', ancho: 18, alineacion: 'right', formato: 'moneda' },
        { clave: 'metodo', titulo: 'Método', ancho: 26 },
        { clave: 'fuente', titulo: 'Fuente del precio', ancho: 40 },
        { clave: 'coste', titulo: 'Coste (€)', ancho: 16, alineacion: 'right', formato: 'moneda' },
        { clave: 'ruta', titulo: 'Ruta de subrecetas', ancho: 40 },
      ],
      filas: detalleFilas,
    });
  }

  // Histórico: escandallos conservados en las elaboraciones ya realizadas.
  const historicos = d.elaboraciones.filter(e => e.escandalloSnapshot);
  if (historicos.length) {
    secciones.push({
      titulo: 'Escandallos históricos de elaboraciones (conservados)',
      columnas: [
        { clave: 'receta', titulo: 'Receta aplicada', ancho: 34 },
        { clave: 'lote', titulo: 'Lote producto', ancho: 22 },
        { clave: 'fecha', titulo: 'Fecha', ancho: 24, formato: 'fechaHora' },
        { clave: 'responsable', titulo: 'Responsable', ancho: 26 },
        { clave: 'costeTotal', titulo: 'Coste total histórico (€)', ancho: 26, alineacion: 'right', formato: 'moneda' },
        { clave: 'costeUnidad', titulo: 'Coste/unidad histórico (€)', ancho: 28, alineacion: 'right', formato: 'moneda' },
        { clave: 'metodo', titulo: 'Método aplicado', ancho: 26 },
      ],
      filas: historicos.map(el => {
        const snap = el.escandalloSnapshot as Escandallo;
        return {
          receta: `${el.recetaCodigo ?? snap.codigo ?? ''} v${el.recetaVersion ?? snap.version ?? ''}`.trim(),
          lote: el.numeroLoteProducto,
          fecha: el.fecha,
          responsable: el.responsable,
          costeTotal: snap.costeTotal !== undefined ? redondear(snap.costeTotal) : null,
          costeUnidad: snap.costePorUnidad !== undefined ? redondear(snap.costePorUnidad) : null,
          metodo: snap.metodoGlobal ? etiquetaMetodo(snap.metodoGlobal) : '—',
        };
      }),
    });
  }

  return baseInforme(d, 'escandallos', 'Escandallos económicos', 'Coste completo de cada receta maestra calculado con los precios actuales: materias primas (con el método de precio identificado), mermas imputadas, mano de obra, energía, envases y otros costes, con coste por kg, por unidad y por ración, precio de venta, IVA, beneficio estimado, margen sobre ventas y recargo sobre costes. Los escandallos históricos de las elaboraciones ya realizadas se conservan sin recalcular.', f, secciones,
    ['El margen sobre ventas (beneficio ÷ ingreso sin IVA) y el recargo sobre costes (beneficio ÷ coste total) son porcentajes distintos. El IVA no forma parte del beneficio.']);
}

async function informeOrdenes(d: DatosInforme, f: FiltrosInforme): Promise<InformeGenerado> {
  const ordenes = (await ordenElaboracionService.listarOrdenes())
    .filter(o => (!f.establecimientoId || o.establecimientoId === f.establecimientoId) && enRango(o.fechaPrevista, f));
  const columnas: ColumnaInforme[] = [
    { clave: 'codigo', titulo: 'Orden', ancho: 14 },
    { clave: 'receta', titulo: 'Receta (versión)', ancho: 30 },
    { clave: 'estado', titulo: 'Estado', ancho: 16 },
    { clave: 'fechaPrevista', titulo: 'Fecha prevista', ancho: 22, formato: 'fechaHora' },
    { clave: 'fechaReal', titulo: 'Fecha real', ancho: 22, formato: 'fechaHora' },
    { clave: 'responsable', titulo: 'Responsable', ancho: 24 },
    { clave: 'prevista', titulo: 'Cantidad prevista', ancho: 20, alineacion: 'right', formato: 'numero' },
    { clave: 'real', titulo: 'Cantidad real', ancho: 20, alineacion: 'right', formato: 'numero' },
    { clave: 'unidad', titulo: 'Unidad', ancho: 12 },
    { clave: 'lote', titulo: 'Lote producto', ancho: 22 },
    { clave: 'estrategia', titulo: 'Estrategia', ancho: 14 },
    { clave: 'mermas', titulo: 'Mermas reales', ancho: 18, alineacion: 'right', formato: 'numero' },
    { clave: 'origenMenu', titulo: 'Origen (menú)', ancho: 34 },
  ];
  const filas = ordenes.map(o => ({
    codigo: o.codigo,
    receta: `${o.recetaCodigo} v${o.recetaVersion} · ${o.recetaNombre}`,
    estado: etiquetaEstadoOrden(o.estado),
    fechaPrevista: o.fechaPrevista,
    fechaReal: o.fechaReal ?? null,
    responsable: o.responsable,
    prevista: redondear(o.cantidadPrevista),
    real: o.cantidadReal !== undefined ? redondear(o.cantidadReal) : null,
    unidad: o.unidadReal ?? o.unidadPrevista,
    lote: o.loteProductoTerminado ?? '—',
    estrategia: o.estrategia,
    mermas: o.mermasReales ? redondear(o.mermasReales.cantidad) : null,
    origenMenu: o.origenMenuId
      ? `${o.origenMenuNombre ?? 'Menú'} · ${o.origenMenuFecha ?? ''} · ${o.origenMenuComida ?? ''}`.trim()
      : '—',
  }));
  const secciones: SeccionInforme[] = [{
    titulo: 'Órdenes de elaboración',
    columnas, filas,
    resumen: [
      { etiqueta: 'Órdenes', valor: String(ordenes.length) },
      { etiqueta: 'Completadas', valor: String(ordenes.filter(o => o.estado === 'completada').length) },
      { etiqueta: 'Planificadas / en curso', valor: String(ordenes.filter(o => o.estado === 'planificada' || o.estado === 'en_curso').length) },
      { etiqueta: 'Canceladas', valor: String(ordenes.filter(o => o.estado === 'cancelada').length) },
    ],
  }];

  const consumoFilas: Record<string, string | number | null>[] = [];
  for (const o of ordenes) {
    for (const c of o.consumosReales ?? []) {
      consumoFilas.push({
        orden: o.codigo, lote: c.numeroLote, materiaPrima: c.nombre,
        cantidad: redondear(c.cantidad), unidad: c.unidad,
      });
    }
  }
  if (consumoFilas.length) {
    secciones.push({
      titulo: 'Lotes reales consumidos por orden',
      columnas: [
        { clave: 'orden', titulo: 'Orden', ancho: 14 },
        { clave: 'lote', titulo: 'Lote consumido', ancho: 24 },
        { clave: 'materiaPrima', titulo: 'Materia prima', ancho: 36 },
        { clave: 'cantidad', titulo: 'Cantidad real', ancho: 18, alineacion: 'right', formato: 'numero' },
        { clave: 'unidad', titulo: 'Unidad', ancho: 12 },
      ],
      filas: consumoFilas,
    });
  }

  const historicas = d.elaboraciones.filter(e => e.ordenElaboracionId);
  if (historicas.length) {
    secciones.push({
      titulo: 'Elaboraciones con orden (copias históricas conservadas)',
      columnas: [
        { clave: 'orden', titulo: 'Orden', ancho: 14 },
        { clave: 'lote', titulo: 'Lote producto', ancho: 22 },
        { clave: 'fecha', titulo: 'Fecha', ancho: 24, formato: 'fechaHora' },
        { clave: 'responsable', titulo: 'Responsable', ancho: 26 },
        { clave: 'cantidad', titulo: 'Cantidad producida', ancho: 22, alineacion: 'right', formato: 'numero' },
        { clave: 'unidad', titulo: 'Unidad', ancho: 12 },
        { clave: 'conservacion', titulo: 'Conservación', ancho: 30 },
      ],
      filas: historicas.map(e => ({
        orden: e.ordenCodigo ?? '—', lote: e.numeroLoteProducto, fecha: e.fecha,
        responsable: e.responsable, cantidad: e.cantidadProducida, unidad: e.unidadProducto,
        conservacion: e.condicionesConservacion ?? '—',
      })),
    });
  }

  return baseInforme(d, 'ordenes_elaboracion', 'Órdenes de elaboración', 'Órdenes de trabajo vinculadas a las recetas maestras y sus versiones, con cantidades previstas y reales, lotes consumidos, mermas, incidencias y controles. Al ejecutar una orden se descuentan las cantidades reales de los lotes aptos (FEFO/FIFO) y el producto terminado se incorpora al inventario; la composición nutricional, el coste y los alérgenos de cada elaboración se conservan como copias inmutables.', f, secciones,
    ['Nunca se asigna una vida útil sin criterios o documentación que la justifiquen: las fechas de caducidad o consumo preferente solo constan cuando el responsable aporta justificación y fuente.']);
}

async function informeFichasEtiquetas(d: DatosInforme, f: FiltrosInforme): Promise<InformeGenerado> {
  const recetas = await recetaService.listarRecetas();
  const secciones: SeccionInforme[] = [];

  const fichaFilas: Record<string, string | number | null>[] = [];
  for (const r of recetas) {
    try {
      const ficha = await construirFichaTecnica(r.id);
      fichaFilas.push({
        codigo: r.codigo, nombre: r.nombre, version: r.version,
        revision: ficha.fechaRevisionFicha,
        denominacionLegal: ficha.denominacionLegal ?? '—',
        ingredientes: ficha.ingredientes.length,
        alergenos: ficha.alergenosIngrediente.join(', ') || '—',
        trazas: ficha.alergenosTrazas.join(', ') || '—',
        vidaUtil: ficha.vidaUtilDias !== undefined ? `${ficha.vidaUtilDias} días` : 'Sin asignar',
        responsableTecnico: ficha.responsableTecnico ?? 'Sin identificar',
        nutricionalCompleta: ficha.nutricional.completa ? 'Completa' : 'Parcial',
      });
    } catch { /* se omite la receta sin ficha construible */ }
  }
  secciones.push({
    titulo: 'Fichas técnicas automáticas (resumen)',
    columnas: [
      { clave: 'codigo', titulo: 'Código', ancho: 14 },
      { clave: 'nombre', titulo: 'Producto', ancho: 32 },
      { clave: 'version', titulo: 'Versión', ancho: 12, alineacion: 'right', formato: 'numero' },
      { clave: 'revision', titulo: 'Revisión', ancho: 16, formato: 'fecha' },
      { clave: 'denominacionLegal', titulo: 'Denominación legal', ancho: 32 },
      { clave: 'ingredientes', titulo: 'Ingredientes', ancho: 16, alineacion: 'right', formato: 'numero' },
      { clave: 'alergenos', titulo: 'Alérgenos (ingrediente)', ancho: 30 },
      { clave: 'trazas', titulo: 'Trazas', ancho: 24 },
      { clave: 'vidaUtil', titulo: 'Vida útil', ancho: 16 },
      { clave: 'responsableTecnico', titulo: 'Responsable técnico', ancho: 26 },
      { clave: 'nutricionalCompleta', titulo: 'Nutrición', ancho: 16 },
    ],
    filas: fichaFilas,
    resumen: [
      { etiqueta: 'Recetas con ficha técnica', valor: String(fichaFilas.length) },
      { etiqueta: 'Con responsable técnico identificado', valor: String(fichaFilas.filter(x => x.responsableTecnico !== 'Sin identificar').length) },
    ],
  });

  const etiquetaFilas: Record<string, string | number | null>[] = [];
  for (const p of d.productos) {
    try {
      const etiqueta = await construirEtiquetaAlimentaria({ productoTerminadoId: p.id });
      etiquetaFilas.push({
        producto: etiqueta.denominacion,
        lote: etiqueta.lote ?? '—',
        cantidadNeta: etiqueta.cantidadNeta ?? '—',
        fecha: etiqueta.fechaEtiqueta ?? null,
        tipoFecha: etiqueta.tipoFecha === 'consumo_preferente' ? 'Consumo preferente' : etiqueta.tipoFecha ? 'Caducidad' : 'Sin asignar',
        alergenos: etiqueta.alergenosIngrediente.join(', ') || '—',
        faltantes: etiqueta.faltantes.length,
      });
    } catch { /* se omite el producto sin etiqueta construible */ }
  }
  if (etiquetaFilas.length) {
    secciones.push({
      titulo: 'Etiquetas alimentarias generadas (resumen)',
      columnas: [
        { clave: 'producto', titulo: 'Producto', ancho: 36 },
        { clave: 'lote', titulo: 'Lote', ancho: 22 },
        { clave: 'cantidadNeta', titulo: 'Cantidad neta', ancho: 20 },
        { clave: 'fecha', titulo: 'Fecha', ancho: 16, formato: 'fecha' },
        { clave: 'tipoFecha', titulo: 'Tipo de fecha', ancho: 20 },
        { clave: 'alergenos', titulo: 'Alérgenos destacados', ancho: 30 },
        { clave: 'faltantes', titulo: 'Datos a revisar', ancho: 18, alineacion: 'right', formato: 'numero' },
      ],
      filas: etiquetaFilas,
    });
  }

  return baseInforme(d, 'fichas_etiquetas', 'Fichas técnicas y etiquetado', 'Resumen de las fichas técnicas automáticas de las recetas maestras y de las etiquetas alimentarias generadas para los productos terminados. Los datos manuales se distinguen de los calculados automáticamente; nunca se inventan criterios microbiológicos, límites legales ni resultados analíticos, y ninguna etiqueta se presenta como legalmente validada sin revisión técnica.', f, secciones,
    ['La declaración nutricional de las etiquetas respeta el orden, las unidades y el formato del Anexo XV del Reglamento (UE) 1169/2011.']);
}

async function informeMenus(d: DatosInforme, f: FiltrosInforme): Promise<InformeGenerado> {
  const menus = await menuService.listarMenus();
  const secciones: SeccionInforme[] = [];

  const resumenFilas: Record<string, string | number | null>[] = [];
  const valoraciones = [];
  for (const m of menus) {
    const v = await valorarMenu(m);
    valoraciones.push(v);
    resumenFilas.push({
      menu: m.nombre,
      tipo: etiquetaTipoMenu(m.tipo),
      colectivo: m.colectivo ?? '—',
      grupoEdad: m.grupoEdad ?? '—',
      dias: m.dias.length,
      comensales: m.comensales ?? null,
      energiaMedia: v.mediaDiaria.energiaKcal !== undefined ? redondear(v.mediaDiaria.energiaKcal) : null,
      proteinasMedia: v.mediaDiaria.proteinas !== undefined ? redondear(v.mediaDiaria.proteinas) : null,
      fibraMedia: v.mediaDiaria.fibra !== undefined ? redondear(v.mediaDiaria.fibra) : null,
      salMedia: v.mediaDiaria.sal !== undefined ? redondear(v.mediaDiaria.sal) : null,
      completa: v.dias.every(dia => dia.desconocidos.length === 0) ? 'Completa' : 'Parcial',
    });
  }
  secciones.push({
    titulo: 'Menús de colectividades (media diaria por comensal)',
    columnas: [
      { clave: 'menu', titulo: 'Menú', ancho: 32 },
      { clave: 'tipo', titulo: 'Tipo', ancho: 20 },
      { clave: 'colectivo', titulo: 'Colectivo', ancho: 24 },
      { clave: 'grupoEdad', titulo: 'Grupo de edad', ancho: 18 },
      { clave: 'dias', titulo: 'Días', ancho: 10, alineacion: 'right', formato: 'numero' },
      { clave: 'comensales', titulo: 'Comensales', ancho: 14, alineacion: 'right', formato: 'numero' },
      { clave: 'energiaMedia', titulo: 'Energía media (kcal/día)', ancho: 22, alineacion: 'right', formato: 'numero' },
      { clave: 'proteinasMedia', titulo: 'Proteínas (g/día)', ancho: 18, alineacion: 'right', formato: 'numero' },
      { clave: 'fibraMedia', titulo: 'Fibra (g/día)', ancho: 16, alineacion: 'right', formato: 'numero' },
      { clave: 'salMedia', titulo: 'Sal (g/día)', ancho: 14, alineacion: 'right', formato: 'numero' },
      { clave: 'completa', titulo: 'Valoración', ancho: 16 },
    ],
    filas: resumenFilas,
    resumen: [
      { etiqueta: 'Menús registrados', valor: String(menus.length) },
      { etiqueta: 'Con objetivos configurados', valor: String(menus.filter(m => m.objetivos?.fuente).length) },
    ],
  });

  const desviacionFilas: Record<string, string | number | null>[] = [];
  for (const v of valoraciones) {
    for (const desv of v.desviaciones) {
      desviacionFilas.push({
        menu: v.menu.nombre, nutriente: desv.nutriente, objetivo: redondear(desv.objetivo),
        valor: redondear(desv.valor), desviacion: redondear(desv.desviacionPorcentaje),
        estado: desv.dentroDeObjetivo ? 'Dentro del objetivo' : 'Fuera del objetivo',
        fuente: v.fuentesObjetivos ?? '—',
      });
    }
  }
  if (desviacionFilas.length) {
    secciones.push({
      titulo: 'Desviaciones respecto a los objetivos configurados',
      columnas: [
        { clave: 'menu', titulo: 'Menú', ancho: 30 },
        { clave: 'nutriente', titulo: 'Nutriente', ancho: 26 },
        { clave: 'objetivo', titulo: 'Objetivo', ancho: 16, alineacion: 'right', formato: 'numero' },
        { clave: 'valor', titulo: 'Media diaria', ancho: 18, alineacion: 'right', formato: 'numero' },
        { clave: 'desviacion', titulo: 'Desviación (%)', ancho: 18, alineacion: 'right', formato: 'numero' },
        { clave: 'estado', titulo: 'Estado', ancho: 22 },
        { clave: 'fuente', titulo: 'Fuente de los objetivos', ancho: 36 },
      ],
      filas: desviacionFilas,
    });
  }

  const compraFilas: Record<string, string | number | null>[] = [];
  for (const v of valoraciones) {
    for (const c of v.listadoCompras) {
      compraFilas.push({ menu: v.menu.nombre, materiaPrima: c.nombre, cantidad: redondear(c.cantidad), unidad: c.unidad });
    }
  }
  if (compraFilas.length) {
    secciones.push({
      titulo: 'Listados de compras por menú (comensales previstos)',
      columnas: [
        { clave: 'menu', titulo: 'Menú', ancho: 32 },
        { clave: 'materiaPrima', titulo: 'Materia prima', ancho: 40 },
        { clave: 'cantidad', titulo: 'Cantidad', ancho: 18, alineacion: 'right', formato: 'numero' },
        { clave: 'unidad', titulo: 'Unidad', ancho: 14 },
      ],
      filas: compraFilas,
    });
  }

  const frecuenciaFilas: Record<string, string | number | null>[] = [];
  for (const v of valoraciones) {
    for (const fr of v.frecuenciaGrupos) {
      frecuenciaFilas.push({ menu: v.menu.nombre, grupo: fr.grupo, apariciones: fr.apariciones });
    }
  }
  if (frecuenciaFilas.length) {
    secciones.push({
      titulo: 'Frecuencia de grupos de alimentos por menú',
      columnas: [
        { clave: 'menu', titulo: 'Menú', ancho: 32 },
        { clave: 'grupo', titulo: 'Grupo de alimentos (categoría de receta)', ancho: 44 },
        { clave: 'apariciones', titulo: 'Apariciones', ancho: 16, alineacion: 'right', formato: 'numero' },
      ],
      filas: frecuenciaFilas,
    });
  }

  const ordenMenuFilas: Record<string, string | number | null>[] = [];
  for (const v of valoraciones) {
    for (const o of v.ordenesRelacionadas) {
      ordenMenuFilas.push({
        menu: v.menu.nombre, orden: o.codigo, receta: o.recetaCodigo, estado: o.estado,
        cantidad: redondear(o.cantidadPrevista), unidad: o.unidadPrevista,
        origen: o.origenMenuFecha ? `${o.origenMenuFecha} · ${o.origenMenuComida ?? ''}` : '—',
      });
    }
  }
  if (ordenMenuFilas.length) {
    secciones.push({
      titulo: 'Órdenes de elaboración vinculadas a los menús',
      columnas: [
        { clave: 'menu', titulo: 'Menú', ancho: 32 },
        { clave: 'orden', titulo: 'Orden', ancho: 14 },
        { clave: 'receta', titulo: 'Receta', ancho: 16 },
        { clave: 'estado', titulo: 'Estado', ancho: 16 },
        { clave: 'cantidad', titulo: 'Cantidad prevista', ancho: 20, alineacion: 'right', formato: 'numero' },
        { clave: 'unidad', titulo: 'Unidad', ancho: 12 },
        { clave: 'origen', titulo: 'Día y comida de origen', ancho: 30 },
      ],
      filas: ordenMenuFilas,
    });
  }

  return baseInforme(d, 'menus', 'Valoración nutricional de menús', 'Valoración nutricional de los menús de colectividades por plato, comida, día y periodo, con media diaria por comensal, distribución porcentual de la energía, frecuencia de grupos de alimentos, desviaciones frente a los objetivos configurados (con su fuente y versión), matriz de alérgenos y listados de compras. Los menús se relacionan con las recetas maestras, las órdenes de elaboración y el inventario.', f, secciones,
    ['Este módulo no inventa recomendaciones nutricionales ni requisitos legales: los objetivos los configura el usuario identificando la fuente y la versión utilizadas.']);
}

/** Genera el informe solicitado con los filtros indicados. */
export async function generarInforme(tipo: TipoInforme, filtros: FiltrosInforme = {}): Promise<InformeGenerado> {
  const d = await cargarDatos();
  switch (tipo) {
    case 'inventario_general': return informeInventario(d, filtros, 'general');
    case 'inventario_establecimiento': return informeInventario(d, filtros, 'establecimiento');
    case 'inventario_almacen': return informeInventario(d, filtros, 'almacen');
    case 'stock_lotes': return informeStockLotes(d, filtros);
    case 'caducados': return informeCaducados(d, filtros);
    case 'proximos_caducar': return informeProximos(d, filtros);
    case 'consumo_preferente': return informeConsumoPreferente(d, filtros);
    case 'entradas_salidas': return informeEntradasSalidas(d, filtros);
    case 'historico_movimientos': return informeHistorico(d, filtros);
    case 'proveedores': return informeProveedores(d, filtros);
    case 'alergenos': return await informeAlergenos(d, filtros);
    case 'trazabilidad': return await informeTrazabilidad(d, filtros);
    case 'retirada': return await informeRetirada(d, filtros);
    case 'valoracion': return informeValoracion(d, filtros);
    case 'perdidas': return informePerdidas(d, filtros);
    case 'incidencias': return informeIncidencias(d, filtros);
    case 'nutricion': return informeNutricion(d, filtros);
    case 'recetas': return await informeRecetas(d, filtros);
    case 'escandallos': return await informeEscandallos(d, filtros);
    case 'ordenes_elaboracion': return await informeOrdenes(d, filtros);
    case 'fichas_etiquetas': return await informeFichasEtiquetas(d, filtros);
    case 'menus': return await informeMenus(d, filtros);
  }
}

export const CATALOGO_INFORMES: { tipo: TipoInforme; titulo: string; descripcion: string; grupo: string }[] = [
  { tipo: 'inventario_general', titulo: 'Inventario general', descripcion: 'Existencias actuales por lote en todo el ámbito.', grupo: 'Inventario' },
  { tipo: 'inventario_establecimiento', titulo: 'Inventario por establecimiento', descripcion: 'Existencias agrupadas por establecimiento.', grupo: 'Inventario' },
  { tipo: 'inventario_almacen', titulo: 'Inventario por almacén', descripcion: 'Existencias agrupadas por almacén y zona.', grupo: 'Inventario' },
  { tipo: 'stock_lotes', titulo: 'Stock por lotes', descripcion: 'Detalle completo de cada lote y su ubicación.', grupo: 'Inventario' },
  { tipo: 'caducados', titulo: 'Productos caducados', descripcion: 'Lotes con caducidad o límite tras apertura superados.', grupo: 'Caducidades' },
  { tipo: 'proximos_caducar', titulo: 'Productos próximos a caducar', descripcion: 'Lotes que vencen en el plazo de anticipación configurado.', grupo: 'Caducidades' },
  { tipo: 'consumo_preferente', titulo: 'Consumo preferente superado', descripcion: 'Lotes con consumo preferente superado y su evaluación.', grupo: 'Caducidades' },
  { tipo: 'entradas_salidas', titulo: 'Entradas y salidas', descripcion: 'Movimientos de entrada y salida del periodo.', grupo: 'Movimientos' },
  { tipo: 'historico_movimientos', titulo: 'Histórico de movimientos', descripcion: 'Todos los movimientos registrados, en orden cronológico.', grupo: 'Movimientos' },
  { tipo: 'proveedores', titulo: 'Proveedores', descripcion: 'Ficha resumida de proveedores y homologación.', grupo: 'Proveedores y calidad' },
  { tipo: 'alergenos', titulo: 'Alérgenos', descripcion: 'Declaración de los 14 grupos por producto.', grupo: 'Proveedores y calidad' },
  { tipo: 'trazabilidad', titulo: 'Trazabilidad completa', descripcion: 'Cadena completa, cobertura y relaciones rotas.', grupo: 'Proveedores y calidad' },
  { tipo: 'retirada', titulo: 'Retirada de productos', descripcion: 'Alcance de la retirada de un lote: lotes, elaboraciones, productos y clientes afectados.', grupo: 'Proveedores y calidad' },
  { tipo: 'valoracion', titulo: 'Valoración económica de existencias', descripcion: 'Valor del stock actual a coste.', grupo: 'Economía' },
  { tipo: 'perdidas', titulo: 'Pérdidas económicas', descripcion: 'Caducidades, mermas, roturas y retiradas valoradas.', grupo: 'Economía' },
  { tipo: 'incidencias', titulo: 'Incidencias y medidas correctoras', descripcion: 'Incidencias de proveedores, recepciones, movimientos y documentos.', grupo: 'Proveedores y calidad' },
  { tipo: 'nutricion', titulo: 'Valoración nutricional', descripcion: 'Composición por 100 g/ml con procedencia y cálculo de elaboraciones.', grupo: 'Proveedores y calidad' },
  { tipo: 'recetas', titulo: 'Recetas maestras y subrecetas', descripcion: 'Composición recursiva, rendimiento, mermas, raciones y coste de las recetas maestras.', grupo: 'Proveedores y calidad' },
  { tipo: 'escandallos', titulo: 'Escandallos económicos', descripcion: 'Coste completo por receta con método de precio identificado, precio de venta, IVA, beneficio, margen y recargo.', grupo: 'Economía' },
  { tipo: 'ordenes_elaboracion', titulo: 'Órdenes de elaboración', descripcion: 'Órdenes de trabajo vinculadas a recetas maestras: cantidades previstas y reales, lotes consumidos, mermas, incidencias y controles.', grupo: 'Producción' },
  { tipo: 'fichas_etiquetas', titulo: 'Fichas técnicas y etiquetado', descripcion: 'Resumen de fichas técnicas automáticas y etiquetas alimentarias generadas, con datos manuales y calculados distinguidos.', grupo: 'Producción' },
  { tipo: 'menus', titulo: 'Valoración nutricional de menús', descripcion: 'Composición de menús de colectividades por plato, comida, día y periodo, con objetivos configurados, alérgenos y compras.', grupo: 'Producción' },
];
