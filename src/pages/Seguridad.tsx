import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Archive, BellRing, CheckCircle2, Database, Download, FileArchive, FileJson, HardDrive,
  History, KeyRound, ShieldCheck, TriangleAlert, UploadCloud, XCircle,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/use-toast';
import { empresasRepository } from '@/db/repositories';
import type { Empresa } from '@/db/schema';
import {
  diasDesdeUltimaCopia, exportarCopia, formatearTamano, guardarRecordatorio,
  obtenerEstadoSeguridad, restaurarCopia, solicitarPersistencia, validarArchivoCopia,
} from '@/lib/services/seguridadService';
import type { EstadoSeguridad, ValidacionCopia } from '@/lib/services/seguridadService';
import {
  DIAS_PRUEBA, activarConClave, bloquearPropietario, desbloquearPropietario, generarClave,
  marcarActivada, obtenerEstadoLicencia, propietarioDesbloqueado, reiniciarPrueba,
} from '@/lib/services/licenciaService';
import type { EstadoLicencia } from '@/lib/services/licenciaService';

const SELECT = 'h-10 w-full rounded-xl border border-input bg-background px-3 text-sm';
const fmtFechaHora = (iso?: string) =>
  iso && Number.isFinite(Date.parse(iso))
    ? new Date(iso).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })
    : 'Sin registrar';

export default function Seguridad() {
  const [empresas, setEmpresas] = useState<Empresa[]>([]);
  const [estado, setEstado] = useState<EstadoSeguridad>();
  const [ambito, setAmbito] = useState('completo');
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [persistenciaMsg, setPersistenciaMsg] = useState('');
  const [recordatorioActivo, setRecordatorioActivo] = useState(false);
  const [recordatorioDias, setRecordatorioDias] = useState('7');
  const [guardandoRecordatorio, setGuardandoRecordatorio] = useState(false);

  const [licencia, setLicencia] = useState<EstadoLicencia>(() => obtenerEstadoLicencia());
  const [claveActivacion, setClaveActivacion] = useState('');
  const [errorLicencia, setErrorLicencia] = useState('');
  const [clavesGeneradas, setClavesGeneradas] = useState<string[]>([]);
  const [copiada, setCopiada] = useState('');
  const [propietario, setPropietario] = useState(() => propietarioDesbloqueado());
  const [contrasenaPropietario, setContrasenaPropietario] = useState('');
  const [errorPropietario, setErrorPropietario] = useState('');

  const [validacion, setValidacion] = useState<ValidacionCopia>();
  const [validando, setValidando] = useState(false);
  const [confirmacion, setConfirmacion] = useState('');
  const [restaurando, setRestaurando] = useState(false);
  const inputArchivo = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  const cargar = useCallback(async () => {
    try {
      const [lista, est] = await Promise.all([empresasRepository.findActive(), obtenerEstadoSeguridad()]);
      setEmpresas(lista.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')));
      setEstado(est);
      setRecordatorioActivo(est.recordatorio.activo);
      setRecordatorioDias(String(est.recordatorio.dias || 7));
    } catch {
      setError('No se pudo consultar el estado de seguridad.');
    }
  }, []);
  useEffect(() => { void cargar(); }, [cargar]);

  const diasSinCopia = estado ? diasDesdeUltimaCopia(estado) : null;
  const recordatorioVencido = !!estado?.recordatorio.activo && diasSinCopia !== null && diasSinCopia >= estado.recordatorio.dias;
  const sinCopiaNunca = estado !== undefined && !estado.ultimaCopiaCompleta;

  async function exportar(formato: 'zip' | 'json') {
    setOcupado(true); setError(''); setMensaje('');
    try {
      const copia = await exportarCopia({ formato, empresaId: ambito === 'completo' ? undefined : ambito });
      setMensaje(`Copia generada: ${copia.nombreArchivo} (${copia.manifiesto.totalRegistros} registros, ${copia.manifiesto.documentosAdjuntos} documentos adjuntos). Guárdala fuera del navegador.`);
      toast({ title: 'Copia de seguridad descargada', description: copia.nombreArchivo });
      await cargar();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo generar la copia de respaldo.');
    } finally { setOcupado(false); }
  }

  async function guardarRecordatorioClick() {
    setGuardandoRecordatorio(true); setError('');
    try {
      await guardarRecordatorio({ activo: recordatorioActivo, dias: Number(recordatorioDias) || 0 });
      toast({ title: 'Recordatorio guardado', description: recordatorioActivo ? `Te avisaremos si pasan ${recordatorioDias} días sin copia completa.` : 'Recordatorio desactivado.' });
      await cargar();
    } catch {
      setError('No se pudo guardar la configuración del recordatorio.');
    } finally { setGuardandoRecordatorio(false); }
  }

  async function solicitarPersistenciaClick() {
    setPersistenciaMsg('');
    try {
      const concedido = await solicitarPersistencia();
      setPersistenciaMsg(concedido
        ? 'Almacenamiento persistente concedido por el navegador. Mantén también copias externas.'
        : 'El navegador no concedió la persistencia. Conserva una copia externa descargada.');
      await cargar();
    } catch (e) {
      setPersistenciaMsg(e instanceof Error ? e.message : 'No se pudo solicitar la persistencia en este navegador.');
    }
  }

  async function seleccionarArchivo(archivo: File | undefined) {
    if (!archivo) return;
    setValidando(true); setError(''); setMensaje(''); setConfirmacion('');
    try {
      const resultado = await validarArchivoCopia(archivo);
      setValidacion(resultado);
      if (!resultado.valido) {
        toast({ title: 'La copia no es válida', description: resultado.errores[0] ?? 'Revisa los errores de integridad.', variant: 'destructive' });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo validar el archivo.');
      setValidacion(undefined);
    } finally {
      setValidando(false);
      if (inputArchivo.current) inputArchivo.current.value = '';
    }
  }

  async function restaurar() {
    if (!validacion?.valido) return;
    setRestaurando(true); setError('');
    try {
      const resultado = await restaurarCopia(validacion);
      setMensaje(`Restauración completada: ${resultado.registrosRestaurados} registros. Antes se descargó una copia previa del estado anterior (${resultado.copiaPrevia.nombreArchivo}). Recarga la página para ver los datos restaurados.`);
      toast({ title: 'Copia restaurada', description: `Copia previa guardada: ${resultado.copiaPrevia.nombreArchivo}` });
      setValidacion(undefined);
      setConfirmacion('');
      await cargar();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo completar la restauración.');
    } finally { setRestaurando(false); }
  }

  function activarLicencia() {
    const problema = activarConClave(claveActivacion);
    if (problema) {
      setErrorLicencia(problema);
    } else {
      setErrorLicencia('');
      setClaveActivacion('');
      setLicencia(obtenerEstadoLicencia());
      toast({ title: 'Licencia activada', description: 'La aplicación queda activada en este dispositivo.' });
    }
  }

  async function desbloquearZonaPropietario() {
    const problema = await desbloquearPropietario(contrasenaPropietario);
    if (problema) {
      setErrorPropietario(problema);
    } else {
      setErrorPropietario('');
      setContrasenaPropietario('');
      setPropietario(true);
      toast({ title: 'Zona de propietario desbloqueada', description: 'Ya puedes generar claves y activar tu instalación.' });
    }
  }

  function bloquearZonaPropietario() {
    bloquearPropietario();
    setPropietario(false);
    setClavesGeneradas([]);
    setCopiada('');
  }

  function generarClaves() {
    const nuevas = Array.from({ length: 5 }, () => generarClave());
    setClavesGeneradas(nuevas);
    setCopiada('');
  }

  async function copiarClave(clave: string) {
    try {
      await navigator.clipboard.writeText(clave);
      setCopiada(clave);
    } catch {
      setCopiada('');
    }
  }

  const puedeRestaurar = !!validacion?.valido && confirmacion.trim().toLocaleUpperCase('es') === 'RESTAURAR' && !restaurando;
  const porcentajeUso = estado?.cuotaBytes ? Math.min(100, Math.round(((estado.usoBytes ?? 0) / estado.cuotaBytes) * 100)) : undefined;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <header className="flex items-start gap-4 rounded-2xl border bg-card p-5 sm:p-7">
        <div className="rounded-2xl bg-primary/10 p-3 text-primary"><ShieldCheck className="size-6" aria-hidden="true" /></div>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Seguridad y copias de respaldo</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Exporta, valida y restaura copias completas o por empresa, con documentos adjuntos incluidos.
          </p>
        </div>
      </header>

      <div className="flex gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950" role="alert">
        <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
        <p>
          <strong>Advertencia:</strong> los datos se almacenan en este navegador (IndexedDB) y pueden perderse si se borran
          los datos de navegación, se limpia el almacenamiento del sitio o cambia de dispositivo. Haz copias de respaldo
          periódicas y guárdalas fuera del navegador. La exportación/importación manual <strong>no es sincronización automática</strong>:
          cada dispositivo conserva su propia copia local.
        </p>
      </div>

      {(recordatorioVencido || sinCopiaNunca) && (
        <div className="flex gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive" role="alert">
          <BellRing className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <p>
            {sinCopiaNunca
              ? 'Todavía no se ha generado ninguna copia de seguridad completa. Haz una ahora para proteger tus datos.'
              : `Han pasado ${diasSinCopia} días desde la última copia completa (recordatorio cada ${estado?.recordatorio.dias} días). Haz una copia de respaldo.`}
          </p>
        </div>
      )}

      {error && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{error}</p>}
      {mensaje && <p role="status" className="rounded-xl border border-primary/30 bg-primary/5 p-4 text-sm">{mensaje}</p>}

      <Card className="rounded-2xl">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg"><KeyRound className="size-5 text-primary" aria-hidden="true" /> Licencia y periodo de prueba</CardTitle>
          <CardDescription>
            Al abrir la aplicación por primera vez comienza un periodo de prueba de {DIAS_PRUEBA} días.
            Al terminar, la app se bloquea hasta introducir una clave de activación válida.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          {licencia.tipo === 'activada' && (
            <p className="flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 p-3 font-medium text-emerald-900" role="status">
              <CheckCircle2 className="size-5 shrink-0" aria-hidden="true" /> Licencia activada en este dispositivo.
            </p>
          )}
          {licencia.tipo === 'prueba' && (
            <p className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 font-medium text-amber-900" role="status">
              <TriangleAlert className="size-5 shrink-0" aria-hidden="true" />
              Periodo de prueba: quedan {licencia.diasRestantes} de {DIAS_PRUEBA} días (hasta el {new Date(licencia.finPrueba).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })}).
            </p>
          )}
          {licencia.tipo === 'expirada' && (
            <p className="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 font-medium text-destructive" role="alert">
              <TriangleAlert className="size-5 shrink-0" aria-hidden="true" /> El periodo de prueba ha terminado. Introduce una clave de activación para seguir usando la aplicación.
            </p>
          )}

          {licencia.tipo !== 'activada' && (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="clave-seguridad">Clave de activación</Label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    id="clave-seguridad"
                    value={claveActivacion}
                    onChange={e => setClaveActivacion(e.target.value)}
                    placeholder="SAREGA-XXXX-XXXX-XXXX"
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    className="rounded-xl font-mono uppercase"
                  />
                  <Button className="rounded-xl" disabled={!claveActivacion.trim()} onClick={activarLicencia}>
                    <KeyRound className="mr-2 size-4" aria-hidden="true" /> Activar
                  </Button>
                </div>
              </div>
              {errorLicencia && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-destructive">{errorLicencia}</p>}
            </div>
          )}

          {!propietario ? (
            <div className="space-y-3 border-t pt-4">
              <p className="font-medium">Zona de propietario</p>
              <p className="text-muted-foreground">
                El generador de claves y la activación directa de la propietaria están protegidos con contraseña.
                Si eres cliente, introduce la clave de activación que te haya entregado la propietaria.
              </p>
              <div className="space-y-1.5">
                <Label htmlFor="contrasena-propietario">Contraseña de propietario</Label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    id="contrasena-propietario"
                    type="password"
                    value={contrasenaPropietario}
                    onChange={e => setContrasenaPropietario(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter' && contrasenaPropietario) void desbloquearZonaPropietario(); }}
                    placeholder="Solo para la propietaria"
                    autoComplete="off"
                    className="rounded-xl"
                  />
                  <Button variant="outline" className="rounded-xl" disabled={!contrasenaPropietario} onClick={() => void desbloquearZonaPropietario()}>
                    <KeyRound className="mr-2 size-4" aria-hidden="true" /> Desbloquear
                  </Button>
                </div>
              </div>
              {errorPropietario && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-destructive">{errorPropietario}</p>}
            </div>
          ) : (
            <>
              <div className="space-y-3 border-t pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">Generador de claves (solo para el propietario)</p>
                  <Button variant="ghost" size="sm" className="rounded-lg" onClick={bloquearZonaPropietario}>
                    Bloquear zona de propietario
                  </Button>
                </div>
                <p className="text-muted-foreground">
                  Genera claves de activación para entregar a tus clientes. Cada clave es válida en cualquier instalación.
                  Guárdalas en un lugar seguro: quien tenga una clave puede activar la aplicación.
                </p>
                <Button variant="outline" className="rounded-xl" onClick={generarClaves}>
                  <KeyRound className="mr-2 size-4" aria-hidden="true" /> Generar 5 claves nuevas
                </Button>
                {clavesGeneradas.length > 0 && (
                  <ul className="space-y-2">
                    {clavesGeneradas.map(clave => (
                      <li key={clave} className="flex items-center justify-between gap-2 rounded-xl bg-muted/60 px-3 py-2">
                        <span className="font-mono text-sm font-medium">{clave}</span>
                        <Button variant="ghost" size="sm" className="rounded-lg" onClick={() => void copiarClave(clave)}>
                          {copiada === clave ? 'Copiada' : 'Copiar'}
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="space-y-2 border-t pt-4 text-xs text-muted-foreground">
                <p>
                  <strong className="text-foreground">Uso propio:</strong> puedes activar tu instalación directamente
                  o reiniciar el periodo de prueba cuando lo necesites.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="rounded-xl"
                    onClick={() => { marcarActivada(); setLicencia(obtenerEstadoLicencia()); toast({ title: 'Licencia activada', description: 'Activación directa guardada en este dispositivo.' }); }}
                  >
                    Activar mi instalación (propietario)
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="rounded-xl"
                    onClick={() => { reiniciarPrueba(); setLicencia(obtenerEstadoLicencia()); toast({ title: 'Periodo de prueba reiniciado', description: `Tienes ${DIAS_PRUEBA} días de prueba en este dispositivo.` }); }}
                  >
                    Reiniciar periodo de prueba
                  </Button>
                </div>
                <p>
                  Nota: la prueba se guarda en este navegador. Si se borran los datos del navegador, el contador vuelve a empezar;
                  es un sistema de buena fe para uso local, no una protección absoluta.
                </p>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg"><Archive className="size-5 text-primary" aria-hidden="true" /> Exportar copia de respaldo</CardTitle>
            <CardDescription>
              El ZIP incluye manifiesto versionado con suma SHA-256, los datos y los documentos adjuntos en base64.
              El JSON contiene la misma información sin comprimir.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="ambito-copia">Datos que se incluirán</Label>
              <select id="ambito-copia" disabled={ocupado} value={ambito} onChange={e => setAmbito(e.target.value)} className={SELECT}>
                <option value="completo">Todas las empresas · Copia completa</option>
                {empresas.map(empresa => <option key={empresa.id} value={empresa.id}>{empresa.nombre} · Solo esta empresa</option>)}
              </select>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button className="rounded-xl" disabled={ocupado} onClick={() => void exportar('zip')}>
                <FileArchive className="mr-2 size-4" aria-hidden="true" /> {ocupado ? 'Generando…' : 'Descargar ZIP'}
              </Button>
              <Button className="rounded-xl" variant="outline" disabled={ocupado} onClick={() => void exportar('json')}>
                <FileJson className="mr-2 size-4" aria-hidden="true" /> Descargar JSON
              </Button>
            </div>
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              <div className="rounded-xl bg-muted/60 px-3 py-2">
                <dt className="text-xs text-muted-foreground">Última copia completa</dt>
                <dd className="font-medium">{fmtFechaHora(estado?.ultimaCopiaCompleta)}</dd>
              </div>
              <div className="rounded-xl bg-muted/60 px-3 py-2">
                <dt className="text-xs text-muted-foreground">Última copia de la empresa seleccionada</dt>
                <dd className="font-medium">{ambito === 'completo' ? '—' : fmtFechaHora(estado?.ultimaCopiaPorEmpresa[ambito])}</dd>
              </div>
            </dl>
            <p className="text-xs text-muted-foreground">
              Para mover los datos a otro dispositivo: exporta aquí el archivo y en el otro dispositivo impórtalo desde
              «Restaurar copia». No hay sincronización automática entre dispositivos.
            </p>
          </CardContent>
        </Card>

        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg"><HardDrive className="size-5 text-primary" aria-hidden="true" /> Almacenamiento local</CardTitle>
            <CardDescription>Puedes pedir al navegador que conserve los datos ante limpiezas automáticas. Esto no sustituye una copia de respaldo.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>
              Estado: {estado?.persistente === null || estado?.persistente === undefined
                ? 'No disponible en este navegador'
                : estado.persistente ? 'Persistente concedido' : 'Sin persistencia (el navegador puede limpiar los datos)'}
            </p>
            {estado?.cuotaBytes !== undefined && (
              <div>
                <div className="mb-1 flex justify-between text-xs text-muted-foreground">
                  <span>Uso del almacenamiento</span>
                  <span>{formatearTamano(estado.usoBytes ?? 0)} de {formatearTamano(estado.cuotaBytes)}{porcentajeUso !== undefined ? ` · ${porcentajeUso} %` : ''}</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={porcentajeUso ?? 0} aria-valuemin={0} aria-valuemax={100}>
                  <div className="h-full rounded-full bg-primary" style={{ width: `${porcentajeUso ?? 0}%` }} />
                </div>
              </div>
            )}
            <Button variant="outline" className="rounded-xl" disabled={!estado?.persistenciaDisponible} onClick={() => void solicitarPersistenciaClick()}>
              Solicitar almacenamiento persistente
            </Button>
            {persistenciaMsg && <p role="status">{persistenciaMsg}</p>}
            <p className="border-t pt-4 text-muted-foreground">
              Si quedan datos de la versión antigua, puedes descargar su respaldo desde{' '}
              <Link className="font-medium text-primary underline" to="/migracion">Migración</Link>.
            </p>
          </CardContent>
        </Card>
      </div>

      <Card className="rounded-2xl">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg"><BellRing className="size-5 text-primary" aria-hidden="true" /> Recordatorio de copias</CardTitle>
          <CardDescription>Configura un aviso para que no se te olvide hacer copias de respaldo.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
            <label className="flex items-center gap-2 pb-2 text-sm">
              <input type="checkbox" className="size-4 rounded border-input" checked={recordatorioActivo} onChange={e => setRecordatorioActivo(e.target.checked)} />
              Activar recordatorio
            </label>
            <div className="space-y-1.5">
              <Label htmlFor="recordatorio-dias">Recordar cada (días)</Label>
              <Input id="recordatorio-dias" type="number" min={1} max={365} className="w-32" value={recordatorioDias} disabled={!recordatorioActivo} onChange={e => setRecordatorioDias(e.target.value)} />
            </div>
            <Button variant="outline" className="rounded-xl" disabled={guardandoRecordatorio} onClick={() => void guardarRecordatorioClick()}>
              {guardandoRecordatorio ? 'Guardando…' : 'Guardar recordatorio'}
            </Button>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            Última copia completa: {fmtFechaHora(estado?.ultimaCopiaCompleta)}
            {diasSinCopia !== null ? ` · hace ${diasSinCopia} día(s)` : ''}.
          </p>
        </CardContent>
      </Card>

      <Card className="rounded-2xl">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg"><UploadCloud className="size-5 text-primary" aria-hidden="true" /> Restaurar copia</CardTitle>
          <CardDescription>
            Selecciona un archivo ZIP o JSON generado por esta aplicación. Primero se validará su integridad;
            no se sobrescribirá ningún dato sin tu confirmación expresa y se creará una copia previa del estado actual.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <input
            ref={inputArchivo}
            type="file"
            accept=".zip,.json,application/zip,application/json"
            className="hidden"
            aria-label="Archivo de copia de seguridad"
            onChange={e => void seleccionarArchivo(e.target.files?.[0])}
          />
          <Button variant="outline" className="rounded-xl" disabled={validando || restaurando} onClick={() => inputArchivo.current?.click()}>
            <UploadCloud className="mr-2 size-4" aria-hidden="true" /> {validando ? 'Validando…' : 'Seleccionar archivo de copia'}
          </Button>

          {validacion && (
            <div className="space-y-3 rounded-xl border p-4 text-sm">
              <p className="flex items-center gap-2 font-medium">
                {validacion.valido
                  ? <CheckCircle2 className="size-5 text-emerald-600" aria-hidden="true" />
                  : <XCircle className="size-5 text-destructive" aria-hidden="true" />}
                {validacion.nombreArchivo} · {formatearTamano(validacion.tamanoBytes)} · {validacion.esZip ? 'ZIP' : 'JSON'}
              </p>
              {validacion.manifiesto && (
                <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  <div><dt className="text-xs text-muted-foreground">Fecha de la copia</dt><dd className="font-medium">{fmtFechaHora(validacion.manifiesto.fecha)}</dd></div>
                  <div><dt className="text-xs text-muted-foreground">Ámbito</dt><dd className="font-medium">{validacion.manifiesto.empresaId ? `Empresa: ${validacion.manifiesto.empresaNombre ?? validacion.manifiesto.empresaId}` : 'Copia completa'}</dd></div>
                  <div><dt className="text-xs text-muted-foreground">Registros</dt><dd className="font-medium">{validacion.manifiesto.totalRegistros}</dd></div>
                  <div><dt className="text-xs text-muted-foreground">Documentos adjuntos</dt><dd className="font-medium">{validacion.manifiesto.documentosAdjuntos}</dd></div>
                  <div><dt className="text-xs text-muted-foreground">Versión del formato</dt><dd className="font-medium">v{validacion.manifiesto.versionFormato}</dd></div>
                  <div><dt className="text-xs text-muted-foreground">Versión del esquema</dt><dd className="font-medium">v{validacion.manifiesto.versionEsquema}</dd></div>
                </dl>
              )}
              {validacion.errores.length > 0 && (
                <ul className="list-inside list-disc space-y-1 text-destructive" role="alert">
                  {validacion.errores.map((e, i) => <li key={i}>{e}</li>)}
                </ul>
              )}
              {validacion.avisos.length > 0 && (
                <ul className="list-inside list-disc space-y-1 text-amber-800">
                  {validacion.avisos.map((a, i) => <li key={i}>{a}</li>)}
                </ul>
              )}
              {validacion.valido && (
                <div className="space-y-3 border-t pt-3">
                  <p className="text-muted-foreground">
                    {validacion.manifiesto?.empresaId
                      ? 'La restauración reemplazará los datos de esa empresa y creará antes una copia previa de esa empresa.'
                      : 'La restauración reemplazará TODOS los datos actuales. Antes se descargará una copia previa completa del estado actual.'}
                  </p>
                  <div className="space-y-1.5">
                    <Label htmlFor="confirmacion-restaurar">Escribe RESTAURAR para confirmar</Label>
                    <Input id="confirmacion-restaurar" value={confirmacion} onChange={e => setConfirmacion(e.target.value)} placeholder="RESTAURAR" autoComplete="off" />
                  </div>
                  <Button variant="destructive" className="rounded-xl" disabled={!puedeRestaurar} onClick={() => void restaurar()}>
                    <Database className="mr-2 size-4" aria-hidden="true" /> {restaurando ? 'Restaurando…' : 'Crear copia previa y restaurar'}
                  </Button>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="rounded-2xl">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg"><History className="size-5 text-primary" aria-hidden="true" /> Historial de copias generadas</CardTitle>
          <CardDescription>Últimas copias descargadas desde este navegador (versionado del formato incluido).</CardDescription>
        </CardHeader>
        <CardContent>
          {!estado || estado.historial.length === 0 ? (
            <p className="text-sm text-muted-foreground">Todavía no se ha generado ninguna copia desde este navegador.</p>
          ) : (
            <ul className="divide-y">
              {estado.historial.map((registro, i) => (
                <li key={`${registro.fecha}-${i}`} className="flex flex-col gap-1 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
                  <span className="flex items-center gap-2 font-medium">
                    <Download className="size-4 text-muted-foreground" aria-hidden="true" /> {registro.nombreArchivo}
                  </span>
                  <span className="text-muted-foreground">
                    {fmtFechaHora(registro.fecha)} · {registro.empresaNombre ?? (registro.empresaId ? 'Empresa' : 'Completa')} · {registro.totalRegistros} registros · {registro.documentosAdjuntos} adjuntos · {formatearTamano(registro.tamanoBytes)} · formato v{registro.versionFormato}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
