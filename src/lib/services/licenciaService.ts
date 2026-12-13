/**
 * Periodo de prueba y activación con clave (100 % local, sin servidor).
 *
 * - Al abrir la app por primera vez se guarda la fecha de inicio y se concede
 *   un periodo de prueba de DIAS_PRUEBA días.
 * - Al agotarse, la app se bloquea hasta introducir una clave de activación
 *   válida (formato SAREGA-XXXX-XXXX-XXXX con dígito de control).
 * - La clave se valida con una suma de comprobación: no hay lista de claves
 *   en el código y cualquier clave bien formada con su dígito correcto activa.
 *
 * Limitación conocida: al ser todo local, borrar los datos del navegador
 * reinicia el contador. Es un candado de buena fe, no una protección absoluta.
 */

export const DIAS_PRUEBA = 7;

const CLAVE_INICIO = 'sarega_licencia_inicio';
const CLAVE_ACTIVADA = 'sarega_licencia_activada';
const CLAVE_ULTIMA_FECHA = 'sarega_licencia_ultima_fecha';
const CLAVE_INTENTOS = 'sarega_licencia_intentos';
const CLAVE_PROPIETARIO = 'sarega_licencia_propietario';
const CLAVE_INTENTOS_PROPIETARIO = 'sarega_licencia_intentos_propietario';

/**
 * Contraseña de propietario (solo la conoce la propietaria).
 * Se guarda como códigos numéricos para que no aparezca en texto claro al
 * buscar en el código. Protege el generador de claves y la activación
 * directa: sin ella, un cliente no puede autoactivarse ni emitir sus
 * propias claves pulsando un botón.
 * Limitación: al ser todo local, una persona muy técnica que inspeccione
 * el código podría encontrarla; es un candado de buena fe para el uso
 * normal, no una protección absoluta.
 */
const CODIGOS_PROPIETARIO = [83, 97, 114, 101, 103, 97, 45, 50, 48, 50, 54, 45, 80, 114, 111, 112, 105, 101, 116, 97, 114, 105, 97];

const MS_DIA = 24 * 60 * 60 * 1000;

export type EstadoLicencia =
  | { tipo: 'prueba'; diasRestantes: number; finPrueba: string }
  | { tipo: 'activada' }
  | { tipo: 'expirada'; finPrueba: string };

function leer(clave: string): string | null {
  try {
    return window.localStorage.getItem(clave);
  } catch {
    return null;
  }
}

function guardar(clave: string, valor: string): void {
  try {
    window.localStorage.setItem(clave, valor);
  } catch {
    // Sin almacenamiento disponible: la app sigue funcionando en modo prueba.
  }
}

function borrar(clave: string): void {
  try {
    window.localStorage.removeItem(clave);
  } catch {
    // Sin almacenamiento disponible.
  }
}

/** Días completos transcurridos entre dos fechas (ignora la hora). */
function diasEntre(desdeIso: string, hasta: Date): number {
  const desde = new Date(desdeIso);
  if (!Number.isFinite(desde.getTime())) return 0;
  const inicioDia = new Date(desde.getFullYear(), desde.getMonth(), desde.getDate()).getTime();
  const hoyDia = new Date(hasta.getFullYear(), hasta.getMonth(), hasta.getDate()).getTime();
  return Math.max(0, Math.floor((hoyDia - inicioDia) / MS_DIA));
}

/**
 * Estado actual de la licencia. Si es la primera apertura, inicia el periodo
 * de prueba. Si el reloj del dispositivo retrocede respecto a la última
 * apertura registrada, se conserva el avance mayor (anti-retroceso básico).
 */
export function obtenerEstadoLicencia(ahora: Date = new Date()): EstadoLicencia {
  if (leer(CLAVE_ACTIVADA) === '1') return { tipo: 'activada' };

  let inicio = leer(CLAVE_INICIO);
  if (!inicio || !Number.isFinite(Date.parse(inicio))) {
    inicio = ahora.toISOString();
    guardar(CLAVE_INICIO, inicio);
    guardar(CLAVE_ULTIMA_FECHA, inicio);
  }

  // Anti-retroceso: si hoy es anterior a la última fecha vista, se usa esa.
  const ultima = leer(CLAVE_ULTIMA_FECHA);
  let referencia = ahora;
  if (ultima && Number.isFinite(Date.parse(ultima)) && Date.parse(ultima) > ahora.getTime()) {
    referencia = new Date(ultima);
  } else {
    guardar(CLAVE_ULTIMA_FECHA, ahora.toISOString());
  }

  const transcurridos = diasEntre(inicio, referencia);
  const fin = new Date(inicio);
  fin.setDate(fin.getDate() + DIAS_PRUEBA);
  const finIso = fin.toISOString();

  if (transcurridos >= DIAS_PRUEBA) return { tipo: 'expirada', finPrueba: finIso };
  return { tipo: 'prueba', diasRestantes: DIAS_PRUEBA - transcurridos, finPrueba: finIso };
}

/** Normaliza una clave: mayúsculas, sin espacios, con guiones entre grupos. */
export function normalizarClave(valor: string): string {
  const limpio = valor.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const cuerpo = limpio.startsWith('SAREGA') ? limpio.slice('SAREGA'.length) : limpio;
  if (cuerpo.length !== 12) return limpio;
  return `SAREGA-${cuerpo.slice(0, 4)}-${cuerpo.slice(4, 8)}-${cuerpo.slice(8, 12)}`;
}

/**
 * Dígito de control de una clave: suma ponderada de los 11 primeros
 * caracteres (sin el prefijo SAREGA) módulo 36, en base 36.
 */
function digitoControl(cuerpo11: string): string {
  let suma = 0;
  for (let i = 0; i < cuerpo11.length; i++) {
    const codigo = cuerpo11.charCodeAt(i);
    suma += codigo * (i + 3);
  }
  return (suma % 36).toString(36).toUpperCase();
}

/** Genera una clave de activación válida (para que el propietario las emita). */
export function generarClave(): string {
  const alfabeto = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let cuerpo = '';
  for (let i = 0; i < 11; i++) {
    cuerpo += alfabeto[Math.floor(Math.random() * alfabeto.length)];
  }
  const completo = cuerpo + digitoControl(cuerpo);
  return `SAREGA-${completo.slice(0, 4)}-${completo.slice(4, 8)}-${completo.slice(8, 12)}`;
}

/** Comprueba el formato y el dígito de control de una clave. */
export function esClaveValida(valor: string): boolean {
  const normalizada = normalizarClave(valor);
  const m = /^SAREGA-([A-Z0-9]{4})-([A-Z0-9]{4})-([A-Z0-9]{4})$/.exec(normalizada);
  if (!m) return false;
  const cuerpo = m[1] + m[2] + m[3];
  return digitoControl(cuerpo.slice(0, 11)) === cuerpo[11];
}

/**
 * Intenta activar con una clave. Devuelve un mensaje de error o null si la
 * activación se ha guardado. Tras 5 intentos fallidos se bloquea 1 minuto.
 */
export function activarConClave(valor: string): string | null {
  const ahora = Date.now();
  const intentosRaw = leer(CLAVE_INTENTOS);
  let intentos = 0;
  let bloqueadoHasta = 0;
  if (intentosRaw) {
    try {
      const parsed = JSON.parse(intentosRaw) as { n?: number; hasta?: number };
      intentos = parsed.n ?? 0;
      bloqueadoHasta = parsed.hasta ?? 0;
    } catch {
      intentos = 0;
    }
  }
  if (bloqueadoHasta > ahora) {
    const segundos = Math.ceil((bloqueadoHasta - ahora) / 1000);
    return `Demasiados intentos. Espera ${segundos} s y vuelve a intentarlo.`;
  }

  if (!esClaveValida(valor)) {
    intentos += 1;
    const nuevoBloqueo = intentos >= 5 ? ahora + 60_000 : 0;
    guardar(CLAVE_INTENTOS, JSON.stringify({ n: intentos >= 5 ? 0 : intentos, hasta: nuevoBloqueo }));
    return 'La clave no es válida. Revisa que la has copiado completa (formato SAREGA-XXXX-XXXX-XXXX).';
  }

  guardar(CLAVE_ACTIVADA, '1');
  borrar(CLAVE_INTENTOS);
  avisarCambio();
  return null;
}

/** Avisa a la interfaz de que el estado de la licencia ha cambiado. */
function avisarCambio(): void {
  try {
    window.dispatchEvent(new Event('sarega-licencia-cambio'));
  } catch {
    // Sin ventana (entorno de pruebas): no pasa nada.
  }
}

/** Marca la licencia como activada sin clave (uso del propietario en su propio equipo). */
export function marcarActivada(): void {
  guardar(CLAVE_ACTIVADA, '1');
  borrar(CLAVE_INTENTOS);
  avisarCambio();
}

/** Reinicia el periodo de prueba (solo para el propietario; no visible al cliente). */
export function reiniciarPrueba(): void {
  borrar(CLAVE_INICIO);
  borrar(CLAVE_ULTIMA_FECHA);
  borrar(CLAVE_INTENTOS);
  avisarCambio();
}

/** Contraseña de propietario reconstruida desde sus códigos numéricos. */
function contrasenaPropietario(): string {
  return String.fromCharCode(...CODIGOS_PROPIETARIO);
}

/** ¿La zona de propietario está desbloqueada en este dispositivo? */
export function propietarioDesbloqueado(): boolean {
  return leer(CLAVE_PROPIETARIO) === '1';
}

/**
 * Intenta desbloquear la zona de propietario con la contraseña.
 * Devuelve un mensaje de error o null si se ha desbloqueado.
 * Tras 5 intentos fallidos se bloquea 1 minuto.
 */
export async function desbloquearPropietario(contrasena: string): Promise<string | null> {
  const ahora = Date.now();
  let intentos = 0;
  let bloqueadoHasta = 0;
  const raw = leer(CLAVE_INTENTOS_PROPIETARIO);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as { n?: number; hasta?: number };
      intentos = parsed.n ?? 0;
      bloqueadoHasta = parsed.hasta ?? 0;
    } catch {
      intentos = 0;
    }
  }
  if (bloqueadoHasta > ahora) {
    const segundos = Math.ceil((bloqueadoHasta - ahora) / 1000);
    return `Demasiados intentos. Espera ${segundos} s y vuelve a intentarlo.`;
  }

  if (contrasena !== contrasenaPropietario()) {
    intentos += 1;
    const nuevoBloqueo = intentos >= 5 ? ahora + 60_000 : 0;
    guardar(CLAVE_INTENTOS_PROPIETARIO, JSON.stringify({ n: intentos >= 5 ? 0 : intentos, hasta: nuevoBloqueo }));
    return 'La contraseña de propietario no es correcta.';
  }

  guardar(CLAVE_PROPIETARIO, '1');
  borrar(CLAVE_INTENTOS_PROPIETARIO);
  return null;
}

/** Bloquea de nuevo la zona de propietario en este dispositivo. */
export function bloquearPropietario(): void {
  borrar(CLAVE_PROPIETARIO);
}
