export const NUTRIENTES = [
  ['energiaKj', 'Energía', 'kJ'], ['energiaKcal', 'Energía', 'kcal'],
  ['grasas', 'Grasas', 'g'], ['saturadas', 'Grasas saturadas', 'g'],
  ['hidratos', 'Hidratos de carbono', 'g'], ['azucares', 'Azúcares', 'g'],
  ['proteinas', 'Proteínas', 'g'], ['sal', 'Sal', 'g'],
  ['fibra', 'Fibra alimentaria', 'g'], ['sodio', 'Sodio', 'mg'],
] as const;

export type Nutriente = typeof NUTRIENTES[number][0];
export type ValoracionNutricional = {
  base: '100g' | '100ml';
  valores: Partial<Record<Nutriente, number>>;
  fuente?: string;
};

export function normalizarNutricion(datos: ValoracionNutricional | undefined): ValoracionNutricional | undefined {
  if (!datos) return undefined;
  if (datos.base !== '100g' && datos.base !== '100ml') throw new Error('Selecciona una base nutricional válida.');
  const valores: ValoracionNutricional['valores'] = {};
  for (const [clave, etiqueta, unidad] of NUTRIENTES) {
    const valor = datos.valores[clave];
    if (valor === undefined) continue;
    if (!Number.isFinite(valor) || valor < 0) throw new Error(`${etiqueta} (${unidad}): introduce un número igual o mayor que cero.`);
    if (datos.base === '100g' && ((unidad === 'g' && valor > 100) || (clave === 'sodio' && valor > 100_000))) {
      throw new Error(`${etiqueta} (${unidad}): el valor no puede superar el peso de referencia de 100 g.`);
    }
    valores[clave] = valor;
  }
  const fuente = datos.fuente?.trim() || undefined;
  return Object.keys(valores).length || fuente ? { base: datos.base, valores, fuente } : undefined;
}
