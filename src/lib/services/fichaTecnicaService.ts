import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { Empresa, MateriaPrima } from '@/db/schema';
import { GRUPOS_ALERGENOS } from '@/lib/alergenos';
import { NUTRIENTES, etiquetaProcedencia } from '@/lib/nutricion';
import { ambitoInventario } from './empresaHelper';
import { recetaService, calcularRecetaMaestra } from './recetaService';
import type { Receta } from './recetaService';
import { escandalloService } from './escandalloService';
import { etiquetaMetodo } from '@/lib/escandallo';
import type { Escandallo } from '@/lib/escandallo';
import { documentosDeEntidad } from './documentoService';
import type { DocumentoEnriquecido } from './documentoService';

/**
 * Fichas técnicas automáticas (módulo 26).
 *
 * Genera la ficha técnica profesional de un producto elaborado (receta
 * maestra) en PDF y en Word (.doc), con el logotipo de la empresa,
 * identificación del producto, código, versión, fecha de revisión,
 * denominación legal, descripción, lista de ingredientes con porcentajes,
 * ingredientes compuestos, alérgenos destacados y trazas, composición
 * nutricional, características organolépticas y fisicoquímicas, criterios
 * microbiológicos documentados, proceso de elaboración, conservación, vida
 * útil, formato comercial, envasado, transporte, instrucciones de
 * utilización, población destinataria e identificación y firma del
 * responsable técnico.
 *
 * Cada dato se etiqueta como MANUAL (introducido por el responsable técnico)
 * o CALCULADO (derivado automáticamente de las materias primas finales).
 * Nunca se inventan criterios microbiológicos, límites legales ni
 * resultados analíticos: si no están documentados, la ficha lo indica
 * expresamente. Desde la ficha se accede a la receta, el escandallo, las
 * materias primas, los documentos y la trazabilidad.
 */

export interface IngredienteFicha {
  nombre: string;
  cantidad: number;
  unidad: string;
  porcentaje?: number;
  ruta: string[];
  /** Alérgenos de esta materia prima final (ingrediente/trazas/contaminación). */
  alergenos: string[];
}

export interface FichaTecnica {
  empresa: Empresa;
  receta: Receta;
  /** Origen de cada bloque: manual o calculado. */
  origen: Record<string, 'manual' | 'calculado' | 'mixto' | 'sin_datos'>;
  denominacionLegal?: string;
  descripcion?: string;
  ingredientes: IngredienteFicha[];
  ingredientesCompuestos?: string;
  alergenosIngrediente: string[];
  alergenosTrazas: string[];
  alergenosContaminacion: string[];
  alergenosSinDeclarar: string[];
  nutricional: {
    por100g?: Record<string, number>;
    por100ml?: Record<string, number>;
    porRacion?: Record<string, number>;
    porUnidad?: Record<string, number>;
    unidadFinal: string;
    pesoFinal: number;
    desconocidos: string[];
    completa: boolean;
    advertencias: string[];
    fuentes: string[];
  };
  caracteristicasOrganolepticas?: string;
  caracteristicasFisicoquimicas?: string;
  criteriosMicrobiologicos?: string;
  fuenteMicrobiologica?: string;
  procesoElaboracion?: string;
  equipos?: string;
  tiempoMinutos?: number;
  temperaturaCelsius?: number;
  condicionesConservacion?: string;
  vidaUtilDias?: number;
  formatoComercial?: string;
  formatoEnvasado?: string;
  condicionesTransporte?: string;
  instruccionesUtilizacion?: string;
  poblacionDestinataria?: string;
  responsableTecnico?: string;
  firmaResponsableTecnico?: string;
  fechaRevisionFicha: string;
  escandallo?: Escandallo;
  documentos: DocumentoEnriquecido[];
  materiasFinales: { materiaPrimaId: string; nombre: string; ruta: string[] }[];
  subrecetasUsadas: { recetaId: string; nombre: string; codigo: string; cantidad: number; unidad: string }[];
  generadoEn: string;
}

const num = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 });
const fechaCorta = (iso?: string) => iso ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—';

async function empresaActual(): Promise<Empresa> {
  const { empresa } = await ambitoInventario();
  if (!empresa) throw new Error('Crea o selecciona una empresa en Empresas y establecimientos.');
  return empresa;
}

/** Construye la ficha técnica completa de una receta maestra. */
export async function construirFichaTecnica(recetaId: string): Promise<FichaTecnica> {
  const empresa = await empresaActual();
  const [recetas, materias] = await Promise.all([recetaService.listarRecetas(), recetaService.materias()]);
  const receta = recetas.find(r => r.id === recetaId);
  if (!receta) throw new Error('No se encontró la receta maestra.');
  const recetasPorId = new Map(recetas.map(r => [r.id, r]));
  const materiasPorId = new Map(materias.map(m => [m.id, m]));
  const calculo = calcularRecetaMaestra(receta, recetasPorId, materiasPorId);
  const manual = receta.fichaTecnicaManual ?? {};

  const ingredientes: IngredienteFicha[] = calculo.resolucion.porcentajes.map(p => {
    const materia = materiasPorId.get(p.materiaPrimaId);
    const detalle = calculo.resolucion.detalle.find(d => d.materiaPrimaId === p.materiaPrimaId);
    const alergenos: string[] = [];
    if (materia) {
      for (const decl of materia.declaracionesAlergenos ?? []) {
        const grupo = GRUPOS_ALERGENOS.find(g => g.codigo === decl.grupo);
        if (grupo) alergenos.push(`${grupo.nombre} (${decl.estado === 'ingrediente' ? 'ingrediente' : decl.estado === 'trazas' ? 'trazas' : decl.estado === 'contaminacion_cruzada' ? 'contaminación cruzada' : 'ausencia documentada'})`);
      }
    }
    return {
      nombre: p.nombre,
      cantidad: detalle?.cantidad ?? 0,
      unidad: detalle?.unidad ?? materia?.unidad ?? '',
      porcentaje: p.porcentaje,
      ruta: p.ruta,
      alergenos,
    };
  });

  const detallePorGrupo = new Map(calculo.alergenosDetalle.map(d => [d.grupo, d]));
  const nombresGrupo = (estado: 'ingrediente' | 'trazas' | 'contaminacion_cruzada' | 'sin_declarar') =>
    GRUPOS_ALERGENOS
      .filter(g => detallePorGrupo.get(g.codigo)?.estado === estado)
      .map(g => g.nombre);

  const fuentesNutricionales = new Set<string>();
  for (const m of materiasPorId.values()) {
    if (m.nutricion?.procedencia) {
      const p = m.nutricion.procedencia;
      fuentesNutricionales.add(`${etiquetaProcedencia(p.tipo)}${p.detalle ? ` — ${p.detalle}` : ''}${p.version ? ` (v. ${p.version})` : ''}`);
    } else if (m.nutricion?.fuente) {
      fuentesNutricionales.add(m.nutricion.fuente);
    }
  }

  let escandallo: Escandallo | undefined;
  try { escandallo = await escandalloService.escandalloDeReceta(receta.id); } catch { escandallo = undefined; }

  let documentos: DocumentoEnriquecido[] = [];
  try {
    const porMateria = await Promise.all(
      [...new Set(calculo.resolucion.detalle.map(d => d.materiaPrimaId))].map(id => documentosDeEntidad('materiaPrima', id)),
    );
    documentos = porMateria.flat();
  } catch { documentos = []; }

  const materiasFinalesMap = new Map<string, { materiaPrimaId: string; nombre: string; ruta: string[] }>();
  for (const d of calculo.resolucion.detalle) {
    if (!materiasFinalesMap.has(d.materiaPrimaId)) {
      materiasFinalesMap.set(d.materiaPrimaId, { materiaPrimaId: d.materiaPrimaId, nombre: d.nombre, ruta: d.ruta });
    }
  }

  const origen: FichaTecnica['origen'] = {
    denominacionLegal: manual.denominacionLegal ? 'manual' : 'sin_datos',
    descripcion: manual.descripcion ? 'manual' : receta.descripcion ? 'manual' : 'sin_datos',
    ingredientes: 'calculado',
    ingredientesCompuestos: manual.ingredientesCompuestos ? 'manual' : 'sin_datos',
    alergenos: 'calculado',
    nutricional: 'calculado',
    organolepticas: manual.caracteristicasOrganolepticas ? 'manual' : 'sin_datos',
    fisicoquimicas: manual.caracteristicasFisicoquimicas ? 'manual' : 'sin_datos',
    microbiologicos: manual.criteriosMicrobiologicos ? 'manual' : 'sin_datos',
    proceso: receta.procedimiento ? 'manual' : 'sin_datos',
    conservacion: receta.condicionesConservacion ? 'manual' : 'sin_datos',
    vidaUtil: receta.vidaUtilDias !== undefined ? 'manual' : 'sin_datos',
    envasado: receta.formatoEnvasado ? 'manual' : 'sin_datos',
    transporte: manual.condicionesTransporte ? 'manual' : 'sin_datos',
    instrucciones: receta.instruccionesUtilizacion ? 'manual' : 'sin_datos',
    poblacion: manual.poblacionDestinataria ? 'manual' : 'sin_datos',
    responsable: manual.responsableTecnico ? 'manual' : 'sin_datos',
    coste: escandallo ? 'calculado' : 'sin_datos',
  };

  return {
    empresa,
    receta,
    origen,
    denominacionLegal: manual.denominacionLegal || receta.nombre,
    descripcion: manual.descripcion || receta.descripcion,
    ingredientes,
    ingredientesCompuestos: manual.ingredientesCompuestos,
    alergenosIngrediente: nombresGrupo('ingrediente'),
    alergenosTrazas: nombresGrupo('trazas'),
    alergenosContaminacion: nombresGrupo('contaminacion_cruzada'),
    alergenosSinDeclarar: nombresGrupo('sin_declarar'),
    nutricional: {
      por100g: calculo.nutricional.por100g as Record<string, number> | undefined,
      por100ml: calculo.nutricional.por100ml as Record<string, number> | undefined,
      porRacion: calculo.nutricional.porRacion as Record<string, number> | undefined,
      porUnidad: calculo.nutricional.porUnidad as Record<string, number> | undefined,
      unidadFinal: calculo.nutricional.unidadFinal,
      pesoFinal: calculo.nutricional.pesoFinal,
      desconocidos: calculo.nutricional.desconocidos,
      completa: calculo.nutricional.completa,
      advertencias: calculo.nutricional.advertencias,
      fuentes: [...fuentesNutricionales],
    },
    caracteristicasOrganolepticas: manual.caracteristicasOrganolepticas,
    caracteristicasFisicoquimicas: manual.caracteristicasFisicoquimicas,
    criteriosMicrobiologicos: manual.criteriosMicrobiologicos,
    fuenteMicrobiologica: manual.fuenteMicrobiologica,
    procesoElaboracion: receta.procedimiento,
    equipos: receta.equipos,
    tiempoMinutos: receta.tiempoMinutos,
    temperaturaCelsius: receta.temperaturaCelsius,
    condicionesConservacion: receta.condicionesConservacion,
    vidaUtilDias: receta.vidaUtilDias,
    formatoComercial: receta.pesoUnidad !== undefined ? `${num.format(receta.pesoUnidad)} ${receta.unidadFinal ?? 'g'} por unidad` : undefined,
    formatoEnvasado: receta.formatoEnvasado,
    condicionesTransporte: manual.condicionesTransporte,
    instruccionesUtilizacion: receta.instruccionesUtilizacion,
    poblacionDestinataria: manual.poblacionDestinataria,
    responsableTecnico: manual.responsableTecnico,
    firmaResponsableTecnico: manual.firmaResponsableTecnico,
    fechaRevisionFicha: manual.fechaRevisionFicha ?? receta.fechaRevision,
    escandallo,
    documentos,
    materiasFinales: [...materiasFinalesMap.values()],
    subrecetasUsadas: calculo.resolucion.subrecetasUsadas,
    generadoEn: new Date().toISOString(),
  };
}

const etiquetaOrigen = (o?: string) => o === 'manual' ? ' [MANUAL]' : o === 'calculado' ? ' [CALCULADO]' : o === 'mixto' ? ' [MANUAL + CALCULADO]' : '';

function bloqueTexto(titulo: string, valor: string | undefined, origen?: string): string[] {
  return [`${titulo}${etiquetaOrigen(origen)}:`, valor?.trim() ? valor : 'Sin datos documentados.'];
}

/** Líneas de texto plano de la ficha (para Word y para la vista previa). */
export function lineasFichaTecnica(f: FichaTecnica): string[] {
  const r = f.receta;
  const lineas: string[] = [
    `FICHA TÉCNICA — ${r.nombre}`,
    `Código: ${r.codigo} · Versión: ${r.version} · Fecha de revisión: ${fechaCorta(f.fechaRevisionFicha)}`,
    `Generada el ${fechaCorta(f.generadoEn)} desde la receta maestra ${r.codigo} v${r.version}.`,
    '',
    ...bloqueTexto('Denominación legal', f.denominacionLegal, f.origen.denominacionLegal),
    '',
    ...bloqueTexto('Descripción', f.descripcion, f.origen.descripcion),
    '',
    `Lista de ingredientes${etiquetaOrigen('calculado')} (materias primas finales, con porcentaje sobre el peso inicial):`,
    ...f.ingredientes.map(i => `- ${i.nombre}: ${num.format(i.cantidad)} ${i.unidad}${i.porcentaje !== undefined ? ` (${num.format(i.porcentaje)} %)` : ''}${i.ruta.length > 1 ? ` [vía ${i.ruta.join(' → ')}]` : ''}${i.alergenos.length ? ` — Alérgenos: ${i.alergenos.join('; ')}` : ''}`),
    '',
    ...bloqueTexto('Ingredientes compuestos', f.ingredientesCompuestos, f.origen.ingredientesCompuestos),
    '',
    `Alérgenos como ingrediente${etiquetaOrigen('calculado')}: ${f.alergenosIngrediente.length ? f.alergenosIngrediente.join(', ') : 'Ninguno declarado como ingrediente.'}`,
    `Posibles trazas${etiquetaOrigen('calculado')}: ${f.alergenosTrazas.length ? f.alergenosTrazas.join(', ') : 'Ninguna declarada.'}`,
    `Riesgo de contaminación cruzada${etiquetaOrigen('calculado')}: ${f.alergenosContaminacion.length ? f.alergenosContaminacion.join(', ') : 'Ninguno identificado.'}`,
    `Grupos sin declarar (información desconocida)${etiquetaOrigen('calculado')}: ${f.alergenosSinDeclarar.length ? f.alergenosSinDeclarar.join(', ') : 'Ninguno: todos los grupos están declarados.'}`,
    '',
    `Composición nutricional${etiquetaOrigen('calculado')} (por 100 ${f.nutricional.unidadFinal === 'ml' ? 'ml' : 'g'}):`,
    ...NUTRIENTES.map(([clave, nombre, unidad]) => {
      const valor = f.nutricional.por100g?.[clave] ?? f.nutricional.por100ml?.[clave];
      return `- ${nombre}: ${valor !== undefined ? `${num.format(valor)} ${unidad}` : 'desconocido'}`;
    }),
    ...(f.nutricional.desconocidos.length ? [`Nutrientes desconocidos: ${f.nutricional.desconocidos.join(', ')}. El resultado es parcial.`] : []),
    ...(f.nutricional.fuentes.length ? [`Fuentes: ${f.nutricional.fuentes.join('; ')}.`] : []),
    '',
    ...bloqueTexto('Características organolépticas', f.caracteristicasOrganolepticas, f.origen.organolepticas),
    '',
    ...bloqueTexto('Características fisicoquímicas', f.caracteristicasFisicoquimicas, f.origen.fisicoquimicas),
    '',
    `Criterios microbiológicos${etiquetaOrigen(f.origen.microbiologicos)}: ${f.criteriosMicrobiologicos?.trim() ? f.criteriosMicrobiologicos : 'Sin criterios documentados. No se han inventado límites ni resultados analíticos.'}`,
    ...(f.fuenteMicrobiologica ? [`Fuente documental: ${f.fuenteMicrobiologica}`] : []),
    '',
    ...bloqueTexto('Proceso de elaboración', f.procesoElaboracion, f.origen.proceso),
    ...(f.equipos ? [`Equipos: ${f.equipos}`] : []),
    ...(f.tiempoMinutos !== undefined ? [`Tiempo de elaboración: ${num.format(f.tiempoMinutos)} min`] : []),
    ...(f.temperaturaCelsius !== undefined ? [`Temperatura de elaboración: ${num.format(f.temperaturaCelsius)} °C`] : []),
    '',
    ...bloqueTexto('Condiciones de conservación', f.condicionesConservacion, f.origen.conservacion),
    '',
    `Vida útil${etiquetaOrigen(f.origen.vidaUtil)}: ${f.vidaUtilDias !== undefined ? `${num.format(f.vidaUtilDias)} días (según criterio documentado en la receta)` : 'Sin vida útil asignada: no consta criterio documentado.'}`,
    '',
    ...bloqueTexto('Formato comercial', f.formatoComercial, f.origen.envasado),
    ...bloqueTexto('Envasado', f.formatoEnvasado, f.origen.envasado),
    '',
    ...bloqueTexto('Transporte', f.condicionesTransporte, f.origen.transporte),
    '',
    ...bloqueTexto('Instrucciones de utilización', f.instruccionesUtilizacion, f.origen.instrucciones),
    '',
    ...bloqueTexto('Población destinataria', f.poblacionDestinataria, f.origen.poblacion),
    '',
    `Responsable técnico${etiquetaOrigen(f.origen.responsable)}: ${f.responsableTecnico?.trim() ? f.responsableTecnico : 'Sin identificar.'}`,
    `Firma: ${f.firmaResponsableTecnico?.trim() ? f.firmaResponsableTecnico : '—'}`,
    '',
    `Acceso: receta ${r.codigo} v${r.version} · escandallo ${f.escandallo ? `${etiquetaMetodo(f.escandallo.metodoGlobal)}` : 'sin datos'} · materias primas finales: ${f.materiasFinales.map(m => m.nombre).join(', ') || '—'} · documentos vinculados: ${f.documentos.length} · trazabilidad: elaboraciones y lotes del producto en el módulo de Trazabilidad.`,
    'Nota: los datos marcados [MANUAL] han sido introducidos por el responsable técnico; los marcados [CALCULADO] se derivan automáticamente de las materias primas finales. Esta ficha describe la información registrada y no constituye por sí misma una acreditación de cumplimiento legal.',
  ];
  return lineas;
}

function descargarBlob(blob: Blob, nombre: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = nombre;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const slug = (s: string) => s.toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Genera y descarga la ficha técnica en PDF (con logotipo de la empresa). */
export async function descargarFichaTecnicaPDF(f: FichaTecnica): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const ancho = doc.internal.pageSize.getWidth();
  const margen = 14;
  const anchoUtil = ancho - margen * 2;
  let y = margen;

  const logo = f.empresa.logo?.trim();
  if (logo?.startsWith('data:image/')) {
    try {
      const formato = logo.startsWith('data:image/png') ? 'PNG' : 'JPEG';
      doc.addImage(logo, formato, margen, y, 34, 20, undefined, 'FAST');
      y += 24;
    } catch { /* logotipo no válido: se omite */ }
  }
  doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor('#8B1C3A');
  doc.text('FICHA TÉCNICA', margen, y); y += 7;
  doc.setFontSize(11); doc.setTextColor('#1e293b');
  doc.text(f.receta.nombre, margen, y); y += 5;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor('#475569');
  const empresaLineas = [
    f.empresa.razonSocial || f.empresa.nombre,
    [f.empresa.cif ? `CIF/NIF: ${f.empresa.cif}` : null, f.empresa.registroSanitario ? `Reg. sanitario: ${f.empresa.registroSanitario}` : null].filter(Boolean).join(' · '),
    f.empresa.direccion ?? '',
  ].filter(Boolean);
  for (const linea of empresaLineas) { doc.text(linea, margen, y); y += 4.5; }
  doc.text(`Código: ${f.receta.codigo} · Versión: ${f.receta.version} · Revisión: ${fechaCorta(f.fechaRevisionFicha)} · Generada: ${fechaCorta(f.generadoEn)}`, margen, y); y += 8;

  const seccion = (titulo: string, cuerpo: string[]) => {
    if (y > 262) { doc.addPage(); y = margen; }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); doc.setTextColor('#8B1C3A');
    doc.text(titulo, margen, y); y += 5;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor('#1e293b');
    for (const linea of cuerpo) {
      const partidas = doc.splitTextToSize(linea, anchoUtil) as string[];
      for (const p of partidas) {
        if (y > 278) { doc.addPage(); y = margen; }
        doc.text(p, margen, y); y += 4.6;
      }
    }
    y += 3;
  };

  seccion('Identificación del producto', [
    `Denominación legal${etiquetaOrigen(f.origen.denominacionLegal)}: ${f.denominacionLegal ?? 'Sin datos documentados.'}`,
    `Descripción${etiquetaOrigen(f.origen.descripcion)}: ${f.descripcion ?? 'Sin datos documentados.'}`,
    `Código: ${f.receta.codigo} · Versión: ${f.receta.version} · Fecha de revisión: ${fechaCorta(f.fechaRevisionFicha)}`,
  ]);

  seccion('Lista de ingredientes [CALCULADO]', f.ingredientes.map(i =>
    `${i.nombre}: ${num.format(i.cantidad)} ${i.unidad}${i.porcentaje !== undefined ? ` (${num.format(i.porcentaje)} %)` : ''}${i.alergenos.length ? ` — Alérgenos: ${i.alergenos.join('; ')}` : ''}`));

  seccion('Ingredientes compuestos', [f.ingredientesCompuestos?.trim() ? f.ingredientesCompuestos : 'Sin datos documentados.']);

  seccion('Alérgenos [CALCULADO]', [
    `Como ingrediente: ${f.alergenosIngrediente.length ? f.alergenosIngrediente.join(', ') : 'Ninguno declarado como ingrediente.'}`,
    `Posibles trazas: ${f.alergenosTrazas.length ? f.alergenosTrazas.join(', ') : 'Ninguna declarada.'}`,
    `Contaminación cruzada: ${f.alergenosContaminacion.length ? f.alergenosContaminacion.join(', ') : 'Ninguna identificada.'}`,
    `Sin declarar (desconocido): ${f.alergenosSinDeclarar.length ? f.alergenosSinDeclarar.join(', ') : 'Ninguno.'}`,
  ]);

  // Tabla nutricional por 100 g/ml.
  if (y > 240) { doc.addPage(); y = margen; }
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); doc.setTextColor('#8B1C3A');
  doc.text(`Composición nutricional [CALCULADO] (por 100 ${f.nutricional.unidadFinal === 'ml' ? 'ml' : 'g'})`, margen, y); y += 5;
  autoTable(doc, {
    startY: y,
    margin: { left: margen, right: margen },
    head: [['Nutriente', 'Cantidad', 'Unidad']],
    body: NUTRIENTES.map(([clave, nombre, unidad]) => {
      const valor = f.nutricional.por100g?.[clave] ?? f.nutricional.por100ml?.[clave];
      return [nombre, valor !== undefined ? num.format(valor) : 'desconocido', unidad];
    }),
    styles: { fontSize: 9, cellPadding: 1.6 },
    headStyles: { fillColor: [139, 28, 58] },
  });
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
  if (f.nutricional.fuentes.length) seccion('Fuentes nutricionales', f.nutricional.fuentes.map(s => `- ${s}`));

  seccion('Características organolépticas', [f.caracteristicasOrganolepticas?.trim() ? f.caracteristicasOrganolepticas : 'Sin datos documentados.']);
  seccion('Características fisicoquímicas', [f.caracteristicasFisicoquimicas?.trim() ? f.caracteristicasFisicoquimicas : 'Sin datos documentados.']);
  seccion('Criterios microbiológicos', [
    f.criteriosMicrobiologicos?.trim() ? f.criteriosMicrobiologicos : 'Sin criterios documentados. No se han inventado límites ni resultados analíticos.',
    ...(f.fuenteMicrobiologica ? [`Fuente documental: ${f.fuenteMicrobiologica}`] : []),
  ]);
  seccion('Proceso de elaboración', [
    f.procesoElaboracion?.trim() ? f.procesoElaboracion : 'Sin procedimiento documentado.',
    ...(f.equipos ? [`Equipos: ${f.equipos}`] : []),
    ...(f.tiempoMinutos !== undefined ? [`Tiempo: ${num.format(f.tiempoMinutos)} min`] : []),
    ...(f.temperaturaCelsius !== undefined ? [`Temperatura: ${num.format(f.temperaturaCelsius)} °C`] : []),
  ]);
  seccion('Conservación y vida útil', [
    `Conservación: ${f.condicionesConservacion?.trim() ? f.condicionesConservacion : 'Sin datos documentados.'}`,
    `Vida útil: ${f.vidaUtilDias !== undefined ? `${num.format(f.vidaUtilDias)} días (criterio documentado en la receta)` : 'Sin vida útil asignada: no consta criterio documentado.'}`,
  ]);
  seccion('Formato comercial y envasado', [
    `Formato comercial: ${f.formatoComercial ?? 'Sin datos documentados.'}`,
    `Envasado: ${f.formatoEnvasado?.trim() ? f.formatoEnvasado : 'Sin datos documentados.'}`,
  ]);
  seccion('Transporte', [f.condicionesTransporte?.trim() ? f.condicionesTransporte : 'Sin datos documentados.']);
  seccion('Instrucciones de utilización', [f.instruccionesUtilizacion?.trim() ? f.instruccionesUtilizacion : 'Sin datos documentados.']);
  seccion('Población destinataria', [f.poblacionDestinataria?.trim() ? f.poblacionDestinataria : 'Sin datos documentados.']);

  if (f.escandallo) {
    seccion('Escandallo económico [CALCULADO]', [
      `Método de precio: ${etiquetaMetodo(f.escandallo.metodoGlobal)}`,
      `Coste total: ${f.escandallo.costeTotal !== undefined ? `${num.format(f.escandallo.costeTotal)} €` : 'incompleto (faltan precios)'}`,
      `Coste por kg: ${f.escandallo.costePorKg !== undefined ? `${num.format(f.escandallo.costePorKg)} €` : '—'} · Por unidad: ${f.escandallo.costePorUnidad !== undefined ? `${num.format(f.escandallo.costePorUnidad)} €` : '—'} · Por ración: ${f.escandallo.costePorRacion !== undefined ? `${num.format(f.escandallo.costePorRacion)} €` : '—'}`,
    ]);
  }

  seccion('Responsable técnico', [
    `Identificación: ${f.responsableTecnico?.trim() ? f.responsableTecnico : 'Sin identificar.'}`,
    `Firma: ${f.firmaResponsableTecnico?.trim() ? f.firmaResponsableTecnico : '—'}`,
    `Fecha de revisión de la ficha: ${fechaCorta(f.fechaRevisionFicha)}`,
  ]);

  seccion('Trazabilidad y documentos vinculados', [
    `Receta maestra: ${f.receta.codigo} v${f.receta.version} (revisión ${fechaCorta(f.receta.fechaRevision)}).`,
    `Materias primas finales: ${f.materiasFinales.map(m => m.nombre).join(', ') || '—'}.`,
    `Subrecetas utilizadas: ${f.subrecetasUsadas.map(s => `${s.codigo} ${s.nombre}`).join(', ') || 'ninguna'}.`,
    `Documentos vinculados: ${f.documentos.length ? f.documentos.map(d => d.nombre).join(', ') : 'ninguno'}.`,
    'Las elaboraciones, lotes y movimientos asociados pueden consultarse en los módulos de Órdenes de elaboración y Trazabilidad.',
  ]);

  const total = doc.getNumberOfPages();
  for (let p = 1; p <= total; p++) {
    doc.setPage(p);
    doc.setFontSize(8); doc.setTextColor('#64748b');
    doc.text(`Ficha técnica ${f.receta.codigo} v${f.receta.version} · ${f.empresa.nombre} · Página ${p} de ${total}`, margen, 290);
  }
  doc.save(`ficha-tecnica_${slug(f.receta.codigo)}_${slug(f.receta.nombre)}.pdf`);
}

/** Genera y descarga la ficha técnica en Word (.doc, HTML compatible). */
export function descargarFichaTecnicaWord(f: FichaTecnica): void {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const lineas = lineasFichaTecnica(f);
  const cuerpo = lineas.map(l => {
    if (!l.trim()) return '<p>&nbsp;</p>';
    if (/^(FICHA TÉCNICA|Lista de ingredientes|Composición nutricional|Alérgenos|Criterios|Proceso|Conservación|Vida útil|Formato|Envasado|Transporte|Instrucciones|Población|Responsable|Características|Ingredientes compuestos|Denominación|Descripción)/.test(l) && l.length < 90) {
      return `<h2>${esc(l)}</h2>`;
    }
    return `<p>${esc(l)}</p>`;
  }).join('\n');
  const logo = f.empresa.logo?.trim().startsWith('data:image/') ? `<img src="${f.empresa.logo}" style="max-height:60px" alt="Logotipo" />` : '';
  const html = `<!doctype html><html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>Ficha técnica ${esc(f.receta.codigo)}</title><style>body{font-family:Calibri,Arial,sans-serif;color:#1e293b}h1{color:#8B1C3A}h2{color:#8B1C3A;font-size:13pt;margin-top:14pt}p{font-size:11pt;line-height:1.4}</style></head><body>${logo}<h1>Ficha técnica — ${esc(f.receta.nombre)}</h1><p><strong>${esc(f.empresa.razonSocial || f.empresa.nombre)}</strong>${f.empresa.cif ? ` · CIF/NIF: ${esc(f.empresa.cif)}` : ''}${f.empresa.registroSanitario ? ` · Reg. sanitario: ${esc(f.empresa.registroSanitario)}` : ''}</p>${cuerpo}</body></html>`;
  const blob = new Blob(['\ufeff', html], { type: 'application/msword' });
  descargarBlob(blob, `ficha-tecnica_${slug(f.receta.codigo)}_${slug(f.receta.nombre)}.doc`);
}

export const fichaTecnicaService = { construirFichaTecnica, descargarFichaTecnicaPDF, descargarFichaTecnicaWord, lineasFichaTecnica };
