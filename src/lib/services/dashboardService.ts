import { getDB } from '@/db/connection';
import type { Lote, Movimiento } from '@/db/schema';
import { configuracionRepository } from '@/db/repositories';
import { diasHasta, hoyCalendario } from '@/lib/fechasLote';
import { loteUtilizable } from '@/services/stockService';
import { evaluarCaducidad, obtenerConfigSemaforo } from '@/lib/semaforoCaducidades';
import { ambitoInventario } from './empresaHelper';

export const CLAVE_ULTIMA_COPIA = 'ultima_copia_completa';
export const esPerdida = (m: Movimiento) => m.tipo === 'merma' && m.cantidad < 0;
export const tieneCoste = (valor?: number): valor is number => typeof valor === 'number' && Number.isFinite(valor) && valor >= 0;
export const fechaMovimiento = (m: Movimiento) => hoyCalendario(new Date(m.createdAt));

export class DashboardService {
  async getStats() {
    const { empresa, establecimientos, incluye } = await ambitoInventario();
    const ultimaCopia = await configuracionRepository.get('', CLAVE_ULTIMA_COPIA);
    if (!empresa) return null;
    const empresaId = empresa.id;
    const db = await getDB();
    const tx = db.transaction(['proveedores', 'materiasPrimas', 'lotes', 'movimientos'] as const, 'readonly');
    const [proveedores, materias, registrosLotes, registrosMovimientos] = await Promise.all([
      tx.objectStore('proveedores').index('by-empresa').getAll(empresaId),
      tx.objectStore('materiasPrimas').index('by-empresa').getAll(empresaId),
      tx.objectStore('lotes').index('by-empresa').getAll(empresaId),
      tx.objectStore('movimientos').index('by-empresa').getAll(empresaId),
      tx.done,
    ]);
    const lotes = registrosLotes.filter(incluye);
    const movimientos = registrosMovimientos.filter(incluye);
    const configSemaforo = await obtenerConfigSemaforo(empresaId);
    const horizonte = configSemaforo.diasAmarillo;
    const proveedoresActivos = proveedores.filter(p => p.activo && !p.deletedAt).sort((a,b) => a.nombre.localeCompare(b.nombre, 'es'));
    const catalogo = materias.filter(m => !m.deletedAt).sort((a,b) => a.nombre.localeCompare(b.nombre,'es'));
    const unidadesProducto = new Map(catalogo.map(m => [m.id, m.unidad]));
    const fisicos = lotes.filter(l => !l.deletedAt && Number.isFinite(l.cantidadActual) && l.cantidadActual > 0);
    const disponibles = fisicos.filter(loteUtilizable);
    const caducados: Lote[] = [], preferente: Lote[] = [], proximos: Lote[] = [], alertas: Lote[] = [];
    for (const lote of fisicos) {
      const ev = evaluarCaducidad(lote, configSemaforo);
      if (ev.caducidadSuperada || lote.estado === 'caducado') {
        caducados.push(lote);
        alertas.push(lote);
      } else if (ev.consumoPreferentePendienteEvaluacion) {
        preferente.push(lote);
        alertas.push(lote);
      } else if (ev.limiteAperturaSuperado) {
        caducados.push(lote);
        alertas.push(lote);
      } else if (ev.nivel === 'rojo' || ev.nivel === 'naranja' || ev.nivel === 'amarillo') {
        if (lote.tipoFecha !== 'consumo_preferente') proximos.push(lote);
        alertas.push(lote);
      }
    }
    const porProducto = new Map<string, number>();
    for (const l of disponibles) {
      if (unidadesProducto.get(l.materiaPrimaId) === l.unidad) porProducto.set(l.materiaPrimaId, (porProducto.get(l.materiaPrimaId) ?? 0) + l.cantidadActual);
    }
    const stock = catalogo.filter(m => m.activa).map(m => ({ ...m, disponible: Number((porProducto.get(m.id) ?? 0).toFixed(9)) }));
    const minimo = stock.filter(m => m.disponible > 0 && m.stockMinimo !== undefined && m.disponible <= m.stockMinimo);
    const agotados = stock.filter(m => m.disponible === 0);
    const valor = fisicos.reduce((s, l) => s + (tieneCoste(l.costeUnitario) ? l.costeUnitario * l.cantidadActual : 0), 0);
    const sinCoste = fisicos.filter(l => !tieneCoste(l.costeUnitario)).length;
    return { empresa, establecimientos, ultimaCopia, proveedoresActivos, catalogo, lotes, disponibles, caducados, preferente, proximos, alertas, minimo, agotados, fisicos, valor, sinCoste, horizonte,
      movimientos: movimientos.filter(m => !m.deletedAt && Number.isFinite(Date.parse(m.createdAt)) && Number.isFinite(m.cantidad)).sort((a,b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)) };
  }
}

export const dashboardService = new DashboardService();
export type PanelDatos = NonNullable<Awaited<ReturnType<DashboardService['getStats']>>>;

export function seriesPanel(datos: PanelDatos, unidad: string) {
  const fechas = Array.from({ length: 30 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() - 29 + i); return hoyCalendario(d);
  });
  const hoy = fechas[29];
  const lotes = datos.lotes.filter(l => l.unidad === unidad && (!l.deletedAt || l.cantidadActual === 0));
  const grupos = new Map<string, Movimiento[]>();
  for (const m of datos.movimientos) {
    const grupo = grupos.get(m.loteId) ?? [];
    grupo.push(m); grupos.set(m.loteId, grupo);
  }
  const iguales = (a: number, b: number) => Math.abs(a - b) < 1e-8;
  const conciliados = lotes.filter(l => {
    const ms = grupos.get(l.id);
    if (!ms?.length) return false;
    const primero = ms[ms.length - 1];
    return primero.tipo === 'entrada' && primero.cantidadAnterior === 0 && iguales(ms[0].cantidadPosterior, l.cantidadActual) &&
      ms.every((m,i) => m.unidad === unidad && fechaMovimiento(m) <= hoy &&
        m.cantidadAnterior >= 0 && m.cantidadPosterior >= 0 && iguales(m.cantidadPosterior - m.cantidadAnterior, m.cantidad) &&
        (i === 0 || iguales(ms[i-1].cantidadAnterior, m.cantidadPosterior)));
  });
  const ids = new Set(conciliados.map(l => l.id));
  const porDia = new Map<string, { cambio: number; consumo: number; perdidas: number }>();
  for (const m of datos.movimientos) {
    const d = fechaMovimiento(m);
    if (d < fechas[0] || d > hoy) continue;
    const p = porDia.get(d) ?? { cambio: 0, consumo: 0, perdidas: 0 };
    if (m.unidad === unidad && ids.has(m.loteId)) p.cambio += m.cantidad;
    if (m.unidad === unidad && m.tipo === 'salida' && m.cantidad < 0) p.consumo -= m.cantidad;
    if (esPerdida(m) && tieneCoste(m.costeTotal)) p.perdidas += m.costeTotal;
    porDia.set(d, p);
  }
  let existencia = conciliados.reduce((s,l) => s + l.cantidadActual, 0);
  const historico = [...fechas].reverse().map(d => {
    const p = porDia.get(d);
    const fila = { fecha: d, stock: ids.size ? Number(existencia.toFixed(9)) : null, consumo: p?.consumo ?? 0, perdidas: p?.perdidas ?? 0 };
    existencia -= p?.cambio ?? 0;
    return fila;
  }).reverse();
  const vencimientos = Array.from({ length: 30 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() + i);
    const fecha = hoyCalendario(d);
    const delDia = datos.fisicos.filter(l => l.estado !== 'caducado' && l.fechaCaducidad.slice(0,10) === fecha);
    return { fecha, caducidad: delDia.filter(l => l.tipoFecha !== 'consumo_preferente').length, preferente: delDia.filter(l => l.tipoFecha === 'consumo_preferente').length };
  });
  const perdidasPeriodo = datos.movimientos.filter(m => esPerdida(m) && fechaMovimiento(m) >= fechas[0] && fechaMovimiento(m) <= hoy);
  return { historico, vencimientos, conciliados: ids.size, sinConciliar: lotes.length - ids.size,
    perdidasValoradas: perdidasPeriodo.filter(m => tieneCoste(m.costeTotal)).length,
    perdidasSinCoste: perdidasPeriodo.filter(m => !tieneCoste(m.costeTotal)).length };
}
