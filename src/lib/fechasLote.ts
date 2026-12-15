export function hoyCalendario(fecha = new Date()) {
  return `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}-${String(fecha.getDate()).padStart(2, '0')}`;
}

export function diaCalendario(valor: string) {
  const fecha = valor.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return NaN;
  const ms = Date.parse(`${fecha}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === fecha ? ms / 86_400_000 : NaN;
}

export function diasHasta(valor: string) {
  return diaCalendario(valor) - diaCalendario(hoyCalendario());
}

/**
 * Lote de una elaboración: la fecha del día elaborado en formato DDMMAA.
 * Ej.: 15 de diciembre de 2026 → «151226». Acepta una fecha ISO (con o sin
 * hora) o un Date; si no se indica, usa el día actual.
 */
export function loteDesdeFecha(fecha?: string | Date): string {
  const d = fecha instanceof Date ? fecha : fecha ? new Date(fecha) : new Date();
  const valido = Number.isFinite(d.getTime()) ? d : new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(valido.getDate())}${pad(valido.getMonth() + 1)}${String(valido.getFullYear()).slice(-2)}`;
}
