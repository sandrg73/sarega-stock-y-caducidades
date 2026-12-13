import type { Empresa, MateriaPrima, ProductoTerminado } from '@/db/schema';
import { GRUPOS_ALERGENOS } from '@/lib/alergenos';
import { NUTRIENTES } from '@/lib/nutricion';
import { ambitoInventario } from './empresaHelper';
import { recetaService, calcularRecetaMaestra } from './recetaService';
import type { Receta } from './recetaService';
import { ordenElaboracionService } from './ordenElaboracionService';
import type { ResultadoNutricional } from './nutricionService';

/**
 * Etiquetado alimentario (módulo 27).
 *
 * Genera la información de la etiqueta de un producto elaborado a partir de
 * los datos disponibles (receta maestra, orden de elaboración y lote de
 * producto terminado): denominación, lista de ingredientes ordenada por
 * peso decreciente con declaración cuantitativa (QUID) cuando procede,
 * alérgenos destacados tipográficamente, cantidad neta, fecha de caducidad
 * o consumo preferente, lote, conservación, instrucciones, operador
 * alimentario, origen cuando es obligatorio, declaración nutricional según
 * el Reglamento (UE) 1169/2011, advertencias, código de barras y QR.
 *
 * La tabla nutricional respeta el orden, las unidades y el formato del
 * Anexo XV del Reglamento (UE) 1169/2011. Se distingue la información
 * obligatoria de la voluntaria y se contemplan las excepciones aplicables
 * según el producto (p. ej., bebidas con >1,2 % vol. de alcohol, productos
 * con un único ingrediente, envases pequeños…). Una etiqueta generada
 * NUNCA se presenta como legalmente validada sin revisión técnica: la
 * vista previa lo advierte expresamente.
 */

export type TipoFechaEtiqueta = 'caducidad' | 'consumo_preferente';

export interface IngredienteEtiqueta {
  nombre: string;
  porcentaje?: number;
  /** Nombres de alérgenos presentes como ingrediente en esta materia prima. */
  alergenosIngrediente: string[];
  ruta: string[];
}

export interface EtiquetaAlimentaria {
  empresa: Empresa;
  denominacion: string;
  denominacionLegal?: string;
  ingredientes: IngredienteEtiqueta[];
  /** Lista de ingredientes con alérgenos marcados para destacar (texto con **). */
  listaIngredientesTexto: string;
  quid: { nombre: string; porcentaje: number }[];
  alergenosIngrediente: string[];
  alergenosTrazas: string[];
  alergenosContaminacion: string[];
  alergenosSinDeclarar: string[];
  cantidadNeta?: string;
  fechaEtiqueta?: string;
  tipoFecha?: TipoFechaEtiqueta;
  lote?: string;
  codigoInterno?: string;
  ean?: string;
  condicionesConservacion?: string;
  instruccionesUtilizacion?: string;
  operador: string;
  origen?: string;
  /** Declaración nutricional por 100 g/ml (Anexo XV, Reglamento (UE) 1169/2011). */
  nutricional: { nombre: string; valor?: number; unidad: string; obligatorio: boolean }[];
  nutricionalPorRacion?: { nombre: string; valor?: number; unidad: string }[];
  advertencias: string[];
  /** Información obligatoria ausente o no verificable (revisar antes de imprimir). */
  faltantes: string[];
  /** Excepciones aplicables identificadas según el producto. */
  excepciones: string[];
  /** Aviso permanente: la etiqueta no está legalmente validada. */
  avisoLegal: string;
  /** Origen de los datos de la etiqueta. */
  fuente: string;
}

const num = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 });

/** Orden y obligatoriedad de la declaración nutricional (Anexo XV). */
const ORDEN_NUTRICIONAL: { clave: string; nombre: string; unidad: string; obligatorio: boolean }[] = [
  { clave: 'energiaKj', nombre: 'Valor energético', unidad: 'kJ', obligatorio: true },
  { clave: 'energiaKcal', nombre: 'Valor energético', unidad: 'kcal', obligatorio: true },
  { clave: 'grasas', nombre: 'Grasas', unidad: 'g', obligatorio: true },
  { clave: 'saturadas', nombre: 'de las cuales: ácidos grasos saturados', unidad: 'g', obligatorio: true },
  { clave: 'hidratos', nombre: 'Hidratos de carbono', unidad: 'g', obligatorio: true },
  { clave: 'azucares', nombre: 'de los cuales: azúcares', unidad: 'g', obligatorio: true },
  { clave: 'proteinas', nombre: 'Proteínas', unidad: 'g', obligatorio: true },
  { clave: 'sal', nombre: 'Sal', unidad: 'g', obligatorio: true },
  { clave: 'monoinsaturadas', nombre: 'Ácidos grasos monoinsaturados', unidad: 'g', obligatorio: false },
  { clave: 'poliinsaturadas', nombre: 'Ácidos grasos poliinsaturados', unidad: 'g', obligatorio: false },
  { clave: 'polialcoholes', nombre: 'Polialcoholes', unidad: 'g', obligatorio: false },
  { clave: 'almidon', nombre: 'Almidón', unidad: 'g', obligatorio: false },
  { clave: 'fibra', nombre: 'Fibra alimentaria', unidad: 'g', obligatorio: false },
  { clave: 'sodio', nombre: 'Sodio', unidad: 'mg', obligatorio: false },
];

function operadorTexto(empresa: Empresa): string {
  const partes = [empresa.razonSocial || empresa.nombre, empresa.direccion, empresa.cif ? `CIF/NIF: ${empresa.cif}` : null]
    .filter(Boolean) as string[];
  return partes.join(' · ');
}

/**
 * Construye la etiqueta alimentaria de un producto terminado (o de una
 * receta maestra si aún no hay lote). Prioriza la foto histórica de la
 * elaboración (orden de elaboración) cuando existe.
 */
export async function construirEtiquetaAlimentaria(opciones: {
  productoTerminadoId?: string;
  recetaId?: string;
  cantidadNeta?: string;
  origen?: string;
  ean?: string;
}): Promise<EtiquetaAlimentaria> {
  const { empresa } = await ambitoInventario();
  if (!empresa) throw new Error('Crea o selecciona una empresa en Empresas y establecimientos.');

  const [recetas, materias] = await Promise.all([recetaService.listarRecetas(), recetaService.materias()]);
  const recetasPorId = new Map(recetas.map(r => [r.id, r]));
  const materiasPorId = new Map(materias.map(m => [m.id, m]));

  let producto: ProductoTerminado | undefined;
  let receta: Receta | undefined;
  let nutricional: ResultadoNutricional | undefined;
  let fuente = '';

  if (opciones.productoTerminadoId) {
    const { stockService } = await import('@/services/stockService');
    const productos = await stockService.listarProductosTerminados();
    producto = productos.find(p => p.id === opciones.productoTerminadoId);
    if (!producto) throw new Error('No se encontró el producto terminado.');
    const elaboraciones = await stockService.listarElaboraciones();
    const elaboracion = elaboraciones.find(e => e.id === producto!.elaboracionId);
    if (elaboracion?.recetaId) receta = recetasPorId.get(elaboracion.recetaId);
    if (elaboracion?.nutricionSnapshot) {
      nutricional = elaboracion.nutricionSnapshot as ResultadoNutricional;
      fuente = `Foto histórica de la elaboración ${elaboracion.numeroLoteProducto} (orden ${elaboracion.ordenCodigo ?? '—'}).`;
    } else if (elaboracion) {
      const { calcularNutricionElaboracion } = await import('./nutricionService');
      nutricional = calcularNutricionElaboracion(elaboracion, materiasPorId, {
        pesoFinal: elaboracion.cantidadProducida,
        unidadFinal: elaboracion.unidadProducto === 'ml' ? 'ml' : 'g',
      });
      fuente = `Elaboración ${elaboracion.numeroLoteProducto} (sin foto nutricional histórica).`;
    }
    if (!receta && opciones.recetaId) receta = recetasPorId.get(opciones.recetaId);
  } else if (opciones.recetaId) {
    receta = recetasPorId.get(opciones.recetaId);
    fuente = 'Receta maestra (sin lote de producto terminado).';
  }
  if (!receta) throw new Error('Indica un producto terminado o una receta maestra para generar la etiqueta.');

  const calculo = calcularRecetaMaestra(receta, recetasPorId, materiasPorId);
  if (!nutricional) {
    nutricional = calculo.nutricional;
    fuente = fuente || `Receta maestra ${receta.codigo} v${receta.version}.`;
  }

  const ingredientes: IngredienteEtiqueta[] = calculo.resolucion.porcentajes.map(p => {
    const materia = materiasPorId.get(p.materiaPrimaId);
    const alergenosIngrediente: string[] = [];
    if (materia) {
      for (const decl of materia.declaracionesAlergenos ?? []) {
        if (decl.estado !== 'ingrediente') continue;
        const grupo = GRUPOS_ALERGENOS.find(g => g.codigo === decl.grupo);
        if (grupo) alergenosIngrediente.push(grupo.nombre);
      }
    }
    return { nombre: p.nombre, porcentaje: p.porcentaje, alergenosIngrediente, ruta: p.ruta };
  });

  // Lista de ingredientes ordenada por peso decreciente (ya ordenada en la
  // resolución) con los alérgenos destacados entre ** para la vista previa.
  const listaIngredientesTexto = ingredientes.map(i => {
    let texto = i.nombre;
    if (i.alergenosIngrediente.length) {
      texto = `${i.nombre} (**${i.alergenosIngrediente.join(', ')}**)`;
    }
    return i.porcentaje !== undefined ? `${texto} (${num.format(i.porcentaje)} %)` : texto;
  }).join(', ');

  const quid = ingredientes
    .filter(i => i.porcentaje !== undefined && i.porcentaje > 0)
    .map(i => ({ nombre: i.nombre, porcentaje: i.porcentaje as number }));

  const detallePorGrupo = new Map(calculo.alergenosDetalle.map(d => [d.grupo, d]));
  const nombresGrupo = (estado: string) => GRUPOS_ALERGENOS.filter(g => detallePorGrupo.get(g.codigo)?.estado === estado).map(g => g.nombre);

  const base100 = (nutricional.unidadFinal === 'ml' ? nutricional.por100ml : nutricional.por100g) as Partial<Record<string, number>> | undefined;
  const tablaNutricional = ORDEN_NUTRICIONAL.map(o => ({
    nombre: o.nombre,
    valor: base100?.[o.clave],
    unidad: o.unidad,
    obligatorio: o.obligatorio,
  }));
  const porRacion = nutricional.porRacion as Partial<Record<string, number>> | undefined;
  const tablaRacion = porRacion
    ? ORDEN_NUTRICIONAL.map(o => ({
        nombre: o.nombre,
        valor: porRacion[o.clave],
        unidad: o.unidad,
      }))
    : undefined;

  const faltantes: string[] = [];
  if (!receta.fichaTecnicaManual?.denominacionLegal && !producto) faltantes.push('Denominación legal: no consta en la ficha técnica de la receta (se usa la denominación de la receta).');
  if (!ingredientes.length) faltantes.push('Lista de ingredientes: sin ingredientes calculables.');
  if (nutricional.desconocidos.length) faltantes.push(`Declaración nutricional incompleta: faltan ${nutricional.desconocidos.join(', ')} en alguna materia prima.`);
  if (!producto?.fechaCaducidad) faltantes.push('Fecha de caducidad o consumo preferente: sin asignar (no se asigna vida útil sin criterio documentado).');
  if (!opciones.cantidadNeta && !producto) faltantes.push('Cantidad neta: indícala expresamente para el envase comercial.');
  if (!empresa.direccion) faltantes.push('Operador alimentario: la empresa no tiene dirección registrada.');
  const sinDeclarar = nombresGrupo('sin_declarar');
  if (sinDeclarar.length) faltantes.push(`Alérgenos sin declarar: ${sinDeclarar.join(', ')} (información desconocida, nunca equivale a ausencia).`);

  const excepciones: string[] = [];
  const nombreNormalizado = receta.nombre.toLocaleLowerCase('es');
  if (/vino|cerveza|licor|bebida alcoh/.test(nombreNormalizado)) {
    excepciones.push('Bebidas con más del 1,2 % vol. de alcohol: la declaración nutricional y la lista de ingredientes pueden estar exentas (art. 16.4 del Reglamento (UE) 1169/2011); verifica la aplicabilidad con el responsable técnico.');
  }
  if (ingredientes.length === 1) {
    excepciones.push('Producto con un único ingrediente: la lista de ingredientes puede omitirse si la denominación coincide con el ingrediente (art. 19); se mantiene en esta vista previa a efectos de revisión.');
  }
  excepciones.push('Envases pequeños (superficie mayor < 10 cm²): solo son obligatorios la denominación, los alérgenos, la cantidad neta y la fecha (art. 16.2); el resto puede figurar en el embalaje exterior.');

  const advertencias: string[] = [...nutricional.advertencias];
  if (sinDeclarar.length) advertencias.push('Hay grupos de alérgenos sin declarar en alguna materia prima final: la etiqueta no debe afirmar su ausencia.');

  return {
    empresa,
    denominacion: producto?.nombre ?? receta.nombre,
    denominacionLegal: receta.fichaTecnicaManual?.denominacionLegal,
    ingredientes,
    listaIngredientesTexto,
    quid,
    alergenosIngrediente: nombresGrupo('ingrediente'),
    alergenosTrazas: nombresGrupo('trazas'),
    alergenosContaminacion: nombresGrupo('contaminacion_cruzada'),
    alergenosSinDeclarar: nombresGrupo('sin_declarar'),
    cantidadNeta: opciones.cantidadNeta ?? (producto ? `${num.format(producto.cantidadInicial)} ${producto.unidad}` : undefined),
    fechaEtiqueta: producto?.fechaCaducidad,
    tipoFecha: producto?.tipoFecha,
    lote: producto?.numeroLote,
    codigoInterno: producto?.codigoInterno,
    ean: opciones.ean ?? (materiasPorId.get(receta.ingredientes[0]?.materiaPrimaId ?? '')?.ean),
    condicionesConservacion: producto?.condicionesConservacion ?? receta.condicionesConservacion,
    instruccionesUtilizacion: receta.instruccionesUtilizacion,
    operador: operadorTexto(empresa),
    origen: opciones.origen,
    nutricional: tablaNutricional,
    nutricionalPorRacion: tablaRacion,
    advertencias,
    faltantes,
    excepciones,
    avisoLegal: 'ETIQUETA GENERADA AUTOMÁTICAMENTE: requiere revisión técnica antes de su uso. No se presenta como legalmente validada.',
    fuente,
  };
}

/** HTML imprimible de la etiqueta (vista previa antes de imprimir). */
export function htmlEtiquetaAlimentaria(e: EtiquetaAlimentaria, qrDataUrl?: string, tamano: 'grande' | 'mediano' | 'pequeno' = 'grande'): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const dimensiones = tamano === 'grande'
    ? { ancho: '100mm', alto: '150mm', fuente: '9pt' }
    : tamano === 'mediano'
      ? { ancho: '80mm', alto: '110mm', fuente: '8pt' }
      : { ancho: '60mm', alto: '80mm', fuente: '7pt' };
  const ingredientesHtml = esc(e.listaIngredientesTexto).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  const filasNutricion = e.nutricional.map(n =>
    `<tr${n.obligatorio ? '' : ' class="voluntaria"'}><td>${esc(n.nombre)}</td><td style="text-align:right">${n.valor !== undefined ? `${num.format(n.valor)} ${n.unidad}` : '—'}</td></tr>`).join('');
  const fechaTexto = e.fechaEtiqueta
    ? `${e.tipoFecha === 'consumo_preferente' ? 'Consumo preferente' : 'Caducidad'}: ${e.fechaEtiqueta.split('-').reverse().join('/')}`
    : 'Fecha: sin asignar (requiere criterio documentado)';
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Etiqueta alimentaria</title>
<style>
@page { size: ${dimensiones.ancho} ${dimensiones.alto}; margin: 4mm; }
* { box-sizing: border-box; margin: 0; padding: 0; }
body { font-family: Arial, Helvetica, sans-serif; color: #111; font-size: ${dimensiones.fuente}; line-height: 1.35; }
.etiqueta { width: ${dimensiones.ancho}; padding: 3mm; border: 0.4mm solid #111; }
h1 { font-size: 1.35em; margin-bottom: 1mm; }
.aviso { background: #fef3c7; border: 0.3mm solid #92400e; color: #92400e; padding: 1.5mm; font-weight: bold; margin-bottom: 2mm; }
table { border-collapse: collapse; width: 100%; margin: 1.5mm 0; }
td { border-bottom: 0.2mm solid #999; padding: 0.6mm 1mm; }
tr.voluntaria td { color: #555; font-style: italic; }
.qr { width: 22mm; height: 22mm; }
.fila { display: flex; gap: 3mm; align-items: flex-start; }
small { color: #444; }
</style></head><body>
<div class="etiqueta">
  <p class="aviso">${esc(e.avisoLegal)}</p>
  <h1>${esc(e.denominacionLegal ?? e.denominacion)}</h1>
  <p><strong>Ingredientes:</strong> ${ingredientesHtml}</p>
  ${e.alergenosTrazas.length ? `<p><strong>Puede contener trazas de:</strong> ${esc(e.alergenosTrazas.join(', '))}.</p>` : ''}
  ${e.alergenosContaminacion.length ? `<p><strong>Riesgo de contaminación cruzada:</strong> ${esc(e.alergenosContaminacion.join(', '))}.</p>` : ''}
  ${e.cantidadNeta ? `<p><strong>Cantidad neta:</strong> ${esc(e.cantidadNeta)}</p>` : ''}
  <p><strong>${esc(fechaTexto.split(':')[0])}:</strong> ${esc(fechaTexto.split(':').slice(1).join(':').trim())}</p>
  ${e.lote ? `<p><strong>Lote:</strong> ${esc(e.lote)}</p>` : ''}
  ${e.condicionesConservacion ? `<p><strong>Conservación:</strong> ${esc(e.condicionesConservacion)}</p>` : ''}
  ${e.instruccionesUtilizacion ? `<p><strong>Instrucciones de utilización:</strong> ${esc(e.instruccionesUtilizacion)}</p>` : ''}
  <p><strong>Operador alimentario:</strong> ${esc(e.operador)}</p>
  ${e.origen ? `<p><strong>Origen:</strong> ${esc(e.origen)}</p>` : ''}
  <table><thead><tr><td colspan="2"><strong>Declaración nutricional (por 100 g/ml)</strong></td></tr></thead><tbody>${filasNutricion}</tbody></table>
  <div class="fila">
    ${qrDataUrl ? `<img class="qr" src="${qrDataUrl}" alt="Código QR" />` : ''}
    <div>
      ${e.codigoInterno ? `<p><small>Cód. interno: ${esc(e.codigoInterno)}</small></p>` : ''}
      ${e.ean ? `<p><small>EAN: ${esc(e.ean)}</small></p>` : ''}
      <p><small>Fuente: ${esc(e.fuente)}</small></p>
    </div>
  </div>
  ${e.faltantes.length ? `<p><small><strong>Revisar antes de imprimir:</strong> ${esc(e.faltantes.join(' '))}</small></p>` : ''}
</div>
<script>window.onload = function () { window.focus(); window.print(); };</script>
</body></html>`;
}

export const etiquetadoService = { construirEtiquetaAlimentaria, htmlEtiquetaAlimentaria };
