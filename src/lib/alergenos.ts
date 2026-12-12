import type { GrupoAlergeno } from '@/db/schema';

/** Catálogo de los 14 grupos de alérgenos de declaración obligatoria (Anexo II, Reglamento (UE) 1169/2011). */
export interface GrupoAlergenoInfo {
  codigo: GrupoAlergeno;
  nombre: string;
  detalle: string;
  /** Símbolo corto identificativo (se muestra junto al icono). */
  simbolo: string;
}

export const GRUPOS_ALERGENOS: GrupoAlergenoInfo[] = [
  { codigo: 'gluten', nombre: 'Cereales con gluten', detalle: 'Trigo, centeno, cebada, avena, espelta, kamut y derivados', simbolo: 'GLU' },
  { codigo: 'crustaceos', nombre: 'Crustáceos', detalle: 'Gambas, langostinos, cangrejos, langostas y derivados', simbolo: 'CRU' },
  { codigo: 'huevos', nombre: 'Huevos', detalle: 'Huevos y productos derivados', simbolo: 'HUE' },
  { codigo: 'pescado', nombre: 'Pescado', detalle: 'Pescados y productos derivados', simbolo: 'PES' },
  { codigo: 'cacahuetes', nombre: 'Cacahuetes', detalle: 'Cacahuetes y productos derivados', simbolo: 'CAC' },
  { codigo: 'soja', nombre: 'Soja', detalle: 'Soja y productos derivados', simbolo: 'SOJ' },
  { codigo: 'leche', nombre: 'Leche', detalle: 'Leche y sus derivados (incluida la lactosa)', simbolo: 'LEC' },
  { codigo: 'frutos_cascara', nombre: 'Frutos de cáscara', detalle: 'Almendras, avellanas, nueces, anacardos, pacanas, nueces de Brasil, pistachos, nueces de macadamia y derivados', simbolo: 'FRC' },
  { codigo: 'apio', nombre: 'Apio', detalle: 'Apio y productos derivados', simbolo: 'API' },
  { codigo: 'mostaza', nombre: 'Mostaza', detalle: 'Mostaza y productos derivados', simbolo: 'MOS' },
  { codigo: 'sesamo', nombre: 'Sésamo', detalle: 'Semillas de sésamo y productos derivados', simbolo: 'SES' },
  { codigo: 'sulfitos', nombre: 'Dióxido de azufre y sulfitos', detalle: 'En concentraciones superiores a 10 mg/kg o 10 mg/l', simbolo: 'SUL' },
  { codigo: 'altramuces', nombre: 'Altramuces', detalle: 'Altramuces y productos derivados', simbolo: 'ALT' },
  { codigo: 'moluscos', nombre: 'Moluscos', detalle: 'Mejillones, almejas, ostras, calamares, pulpos y derivados', simbolo: 'MOL' },
];

export const GRUPO_POR_CODIGO: Record<GrupoAlergeno, GrupoAlergenoInfo> = Object.fromEntries(
  GRUPOS_ALERGENOS.map(g => [g.codigo, g]),
) as Record<GrupoAlergeno, GrupoAlergenoInfo>;

/** Nombres legados usados en fichas antiguas → código del grupo. */
const LEGADO_A_CODIGO: Record<string, GrupoAlergeno> = {
  'cereales con gluten': 'gluten',
  'crustaceos': 'crustaceos',
  'huevos': 'huevos',
  'pescado': 'pescado',
  'cacahuetes': 'cacahuetes',
  'soja': 'soja',
  'leche': 'leche',
  'frutos de cascara': 'frutos_cascara',
  'apio': 'apio',
  'mostaza': 'mostaza',
  'sesamo': 'sesamo',
  'dioxido de azufre y sulfitos': 'sulfitos',
  'altramuces': 'altramuces',
  'moluscos': 'moluscos',
};

const normalizarTexto = (s: string) => s.toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

/** Convierte un nombre legado (o un código) al código de grupo; devuelve undefined si no se reconoce. */
export function codigoDesdeLegado(valor: string): GrupoAlergeno | undefined {
  const clave = normalizarTexto(valor);
  if ((GRUPOS_ALERGENOS.some(g => g.codigo === clave))) return clave as GrupoAlergeno;
  return LEGADO_A_CODIGO[clave];
}
