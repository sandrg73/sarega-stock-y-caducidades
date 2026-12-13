import type { GrupoAlergeno } from '@/db/schema';

/** Catálogo de los 14 grupos de alérgenos de declaración obligatoria (Anexo II, Reglamento (UE) 1169/2011). */
export interface GrupoAlergenoInfo {
  codigo: GrupoAlergeno;
  nombre: string;
  detalle: string;
  /** Particularidad del grupo en el Anexo II (excepciones y notas de declaración). */
  particularidad: string;
  /** Símbolo corto identificativo (se muestra junto al icono). */
  simbolo: string;
}

export const GRUPOS_ALERGENOS: GrupoAlergenoInfo[] = [
  { codigo: 'gluten', nombre: 'Cereales con gluten', detalle: 'Trigo, centeno, cebada, avena, espelta, kamut y derivados', particularidad: 'Excepciones del Anexo II: jarabes de glucosa a base de trigo (incluida la dextrosa), maltodextrinas a base de trigo, jarabes de glucosa a base de cebada y cereales utilizados para destilados alcohólicos.', simbolo: 'GLU' },
  { codigo: 'crustaceos', nombre: 'Crustáceos', detalle: 'Gambas, langostinos, cangrejos, langostas y derivados', particularidad: 'Excepción: crustáceos utilizados para destilados alcohólicos.', simbolo: 'CRU' },
  { codigo: 'huevos', nombre: 'Huevos', detalle: 'Huevos y productos derivados', particularidad: 'Excepción: lisozima de huevo utilizada en el vino y la cerveza.', simbolo: 'HUE' },
  { codigo: 'pescado', nombre: 'Pescado', detalle: 'Pescados y productos derivados', particularidad: 'Excepciones: gelatina de pescado como soporte de vitaminas o carotenoides y gelatina o cola de pescado como clarificante en cerveza y vino.', simbolo: 'PES' },
  { codigo: 'cacahuetes', nombre: 'Cacahuetes', detalle: 'Cacahuetes y productos derivados', particularidad: 'Sin excepciones en el Anexo II: se declara siempre que esté presente.', simbolo: 'CAC' },
  { codigo: 'soja', nombre: 'Soja', detalle: 'Soja y productos derivados', particularidad: 'Excepciones: aceite y grasa de soja totalmente refinados, tocoferoles naturales (E306–E309), fitoesteroles y ésteres de fitoesterol derivados de la soja, y ésteres de fitoestanol derivados de la soja.', simbolo: 'SOJ' },
  { codigo: 'leche', nombre: 'Leche', detalle: 'Leche y sus derivados (incluida la lactosa)', particularidad: 'Excepciones: lactosuero utilizado para destilados alcohólicos y lactitol. La lactosa forma parte del grupo «leche».', simbolo: 'LEC' },
  { codigo: 'frutos_cascara', nombre: 'Frutos de cáscara', detalle: 'Almendras, avellanas, nueces, anacardos, pacanas, nueces de Brasil, pistachos, nueces de macadamia y derivados', particularidad: 'Cada fruto de cáscara es un alérgeno distinto: conviene identificar cuál (almendra, avellana…) en la fuente documental.', simbolo: 'FRC' },
  { codigo: 'apio', nombre: 'Apio', detalle: 'Apio y productos derivados', particularidad: 'Sin excepciones en el Anexo II: se declara siempre que esté presente.', simbolo: 'API' },
  { codigo: 'mostaza', nombre: 'Mostaza', detalle: 'Mostaza y productos derivados', particularidad: 'Sin excepciones en el Anexo II: se declara siempre que esté presente.', simbolo: 'MOS' },
  { codigo: 'sesamo', nombre: 'Sésamo', detalle: 'Semillas de sésamo y productos derivados', particularidad: 'Sin excepciones en el Anexo II: se declara siempre que esté presente.', simbolo: 'SES' },
  { codigo: 'sulfitos', nombre: 'Dióxido de azufre y sulfitos', detalle: 'En concentraciones superiores a 10 mg/kg o 10 mg/l', particularidad: 'Solo se declara por encima de 10 mg/kg o 10 mg/l (expresado como SO₂ total en el producto listo para el consumo).', simbolo: 'SUL' },
  { codigo: 'altramuces', nombre: 'Altramuces', detalle: 'Altramuces y productos derivados', particularidad: 'Sin excepciones en el Anexo II: se declara siempre que esté presente.', simbolo: 'ALT' },
  { codigo: 'moluscos', nombre: 'Moluscos', detalle: 'Mejillones, almejas, ostras, calamares, pulpos y derivados', particularidad: 'Sin excepciones en el Anexo II: se declara siempre que esté presente.', simbolo: 'MOL' },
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
