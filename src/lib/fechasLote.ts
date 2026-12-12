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
