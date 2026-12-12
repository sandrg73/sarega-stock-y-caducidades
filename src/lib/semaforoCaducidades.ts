import { configuracionRepository } from '@/db/repositories/configuracion';
import { CONFIG_KEYS } from '@/db/schema';
import type { Lote } from '@/db/schema';
import { diaCalendario, diasHasta } from '@/lib/fechasLote';

/**
 * Semáforo inteligente de caducidades (5 niveles).
 *
 * - ROJO: producto caducado o que requiere actuación urgente.
 * - NARANJA: próximo a vencer.
 * - AMARILLO: requiere seguimiento.
 * - VERDE: dentro del periodo establecido.
 * - GRIS: agotado, retirado o inactivo.
 *
 * Los días restantes se calculan por fechas de calendario (días UTC),
 * sin horas ni zonas horarias, para evitar errores de cambio de día.
 */
export type NivelSemaforo = 'rojo' | 'naranja' | 'amarillo' | 'verde' | 'gris';

export interface ConfigSemaforo {
  /** Días restantes ≤ este valor → ROJO (urgente). */
  diasRojo: number;
  /** Días restantes ≤ este valor → NARANJA (próximo a vencer). */
  diasNaranja: number;
  /** Días restantes ≤ este valor → AMARILLO (seguimiento). */
  diasAmarillo: number;
}

export const CONFIG_SEMAFORO_DEFECTO: ConfigSemaforo = { diasRojo: 2, diasNaranja: 5, diasAmarillo: 7 };

export const SEMAFORO_LABEL: Record<NivelSemaforo, string> = {
  rojo: 'Rojo · urgente',
  naranja: 'Naranja · próximo a vencer',
  amarillo: 'Amarillo · seguimiento',
  verde: 'Verde · dentro de plazo',
  gris: 'Gris · agotado/retirado',
};

export const SEMAFORO_CLASES: Record<NivelSemaforo, string> = {
  rojo: 'bg-red-100 text-red-800',
  naranja: 'bg-orange-100 text-orange-900',
  amarillo: 'bg-yellow-100 text-yellow-900',
  verde: 'bg-emerald-100 text-emerald-800',
  gris: 'bg-muted text-muted-foreground',
};

export const SEMAFORO_PUNTO: Record<NivelSemaforo, string> = {
  rojo: 'bg-red-500',
  naranja: 'bg-orange-500',
  amarillo: 'bg-yellow-500',
  verde: 'bg-emerald-500',
  gris: 'bg-gray-400',
};

export function normalizarConfigSemaforo(valor: unknown): ConfigSemaforo {
  const base = CONFIG_SEMAFORO_DEFECTO;
  if (!valor || typeof valor !== 'object') return base;
  const v = valor as Partial<ConfigSemaforo>;
  const entero = (n: unknown, defecto: number) => (typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : defecto);
  const diasRojo = entero(v.diasRojo, base.diasRojo);
  const diasNaranja = Math.max(diasRojo, entero(v.diasNaranja, base.diasNaranja));
  const diasAmarillo = Math.max(diasNaranja, entero(v.diasAmarillo, base.diasAmarillo));
  return { diasRojo, diasNaranja, diasAmarillo };
}

export async function obtenerConfigSemaforo(empresaId: string): Promise<ConfigSemaforo> {
  const guardada = await configuracionRepository.getJSON<Partial<ConfigSemaforo>>(empresaId, CONFIG_KEYS.SEMAFORO_CADUCIDADES);
  return normalizarConfigSemaforo(guardada);
}

export async function guardarConfigSemaforo(empresaId: string, config: ConfigSemaforo): Promise<ConfigSemaforo> {
  const normalizada = normalizarConfigSemaforo(config);
  await configuracionRepository.set(empresaId, CONFIG_KEYS.SEMAFORO_CADUCIDADES, normalizada, 'Días de anticipación del semáforo de caducidades');
  return normalizada;
}

export interface EvaluacionCaducidad {
  nivel: NivelSemaforo;
  /** Días de calendario hasta la fecha de vencimiento (caducidad o consumo preferente). */
  diasRestantes: number;
  /** Días de calendario hasta el límite tras apertura, si el envase está abierto. */
  diasTrasApertura?: number;
  /** Fecha que manda en la evaluación (la más restrictiva). */
  fechaCritica: string;
  /** Motivo principal del nivel alcanzado. */
  motivo: 'caducado' | 'consumo_preferente_superado' | 'limite_apertura_superado' | 'proximo' | 'seguimiento' | 'dentro_plazo' | 'inactivo' | 'fecha_no_valida';
  /** True si la fecha de caducidad (no consumo preferente) ya se superó. */
  caducidadSuperada: boolean;
  /** True si el límite de utilización tras apertura ya se superó. */
  limiteAperturaSuperado: boolean;
  /** True si el consumo preferente se superó y aún no hay evaluación que lo autorice. */
  consumoPreferentePendienteEvaluacion: boolean;
}

const esInactivo = (lote: Lote) =>
  lote.deletedAt !== undefined ||
  lote.cantidadActual <= 0 ||
  lote.estado === 'consumido' ||
  lote.estado === 'merma' ||
  (lote.estadoSanitario ?? 'apto') === 'retirado';

/**
 * Evalúa el semáforo de un lote. La fecha crítica es la más restrictiva entre
 * la fecha de vencimiento y el límite tras apertura (si está abierto).
 */
export function evaluarCaducidad(lote: Lote, config: ConfigSemaforo): EvaluacionCaducidad {
  const diasRestantes = diasHasta(lote.fechaCaducidad);
  const fechaValida = Number.isFinite(diaCalendario(lote.fechaCaducidad));
  const diasTrasApertura = lote.fechaLimiteTrasApertura ? diasHasta(lote.fechaLimiteTrasApertura) : undefined;
  const limiteAperturaSuperado = diasTrasApertura !== undefined && diasTrasApertura < 0;
  const esConsumoPreferente = lote.tipoFecha === 'consumo_preferente';
  const caducidadSuperada = fechaValida && diasRestantes < 0 && !esConsumoPreferente;
  const consumoPreferenteSuperado = fechaValida && diasRestantes < 0 && esConsumoPreferente;
  const evaluacionAutoriza = lote.evaluacionConsumoPreferente?.resultado === 'autorizado';
  const consumoPreferentePendienteEvaluacion = consumoPreferenteSuperado && !evaluacionAutoriza;

  const base = { diasRestantes, diasTrasApertura, caducidadSuperada, limiteAperturaSuperado, consumoPreferentePendienteEvaluacion };

  if (esInactivo(lote)) {
    return { ...base, nivel: 'gris', fechaCritica: lote.fechaCaducidad, motivo: 'inactivo' };
  }
  if (!fechaValida) {
    return { ...base, nivel: 'rojo', fechaCritica: lote.fechaCaducidad, motivo: 'fecha_no_valida' };
  }
  if (caducidadSuperada) {
    return { ...base, nivel: 'rojo', fechaCritica: lote.fechaCaducidad, motivo: 'caducado' };
  }
  if (limiteAperturaSuperado) {
    return { ...base, nivel: 'rojo', fechaCritica: lote.fechaLimiteTrasApertura ?? lote.fechaCaducidad, motivo: 'limite_apertura_superado' };
  }
  if (consumoPreferentePendienteEvaluacion) {
    return { ...base, nivel: 'rojo', fechaCritica: lote.fechaCaducidad, motivo: 'consumo_preferente_superado' };
  }

  const diasCriticos = diasTrasApertura !== undefined ? Math.min(diasRestantes, diasTrasApertura) : diasRestantes;
  const fechaCritica = diasTrasApertura !== undefined && diasTrasApertura < diasRestantes
    ? lote.fechaLimiteTrasApertura ?? lote.fechaCaducidad
    : lote.fechaCaducidad;

  if (diasCriticos <= config.diasRojo) return { ...base, nivel: 'rojo', fechaCritica, motivo: 'proximo' };
  if (diasCriticos <= config.diasNaranja) return { ...base, nivel: 'naranja', fechaCritica, motivo: 'proximo' };
  if (diasCriticos <= config.diasAmarillo) return { ...base, nivel: 'amarillo', fechaCritica, motivo: 'seguimiento' };
  return { ...base, nivel: 'verde', fechaCritica, motivo: 'dentro_plazo' };
}

/** Texto corto del motivo principal, para tablas y tarjetas. */
export function motivoCaducidadTexto(ev: EvaluacionCaducidad): string {
  switch (ev.motivo) {
    case 'caducado': return 'Caducado';
    case 'consumo_preferente_superado': return 'Consumo preferente superado';
    case 'limite_apertura_superado': return 'Límite tras apertura superado';
    case 'fecha_no_valida': return 'Fecha no válida';
    case 'inactivo': return 'Agotado / retirado';
    case 'proximo': return ev.nivel === 'rojo' ? 'Urgente' : 'Próximo a vencer';
    case 'seguimiento': return 'Requiere seguimiento';
    default: return 'Dentro de plazo';
  }
}
