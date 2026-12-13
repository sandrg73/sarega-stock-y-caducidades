'use client';

import { useMemo, useState } from 'react';
import { FlaskConical, Play, CheckCircle, XCircle, Circle, MinusCircle, Download, Trash2 } from '@/components/ui/icons';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { AyudaContextual } from '@/components/AyudaContextual';
import { ConfirmacionDialog, type SolicitudConfirmacion } from '@/components/ConfirmacionDialog';
import { useToast } from '@/components/ui/use-toast';
import {
  ejecutarBateriaPruebas,
  PRUEBAS_DISPONIBLES,
  PREFIJO_PRUEBA,
  type InformePruebas,
  type ResultadoPrueba,
} from '@/lib/services/pruebasService';
import { VERSION_APP } from '@/lib/version';

const fmtDuracion = (ms?: number) => (ms === undefined ? '' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);

const fmtFechaHora = (iso: string) =>
  new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });

function descargarInforme(informe: InformePruebas) {
  const lineas: string[] = [
    'SAREGA STOCKS Y CADUCIDADES — INFORME DE PRUEBAS Y VALIDACIONES (MÓDULO 19)',
    '='.repeat(72),
    `Versión de la aplicación: ${VERSION_APP}`,
    `Inicio: ${fmtFechaHora(informe.generadoEn)}`,
    `Fin: ${fmtFechaHora(informe.finalizadoEn)}`,
    `Duración total: ${fmtDuracion(informe.duracionMs)}`,
    `Empresa ficticia de pruebas: ${informe.empresaPruebas?.nombre ?? 'no creada'} (eliminada al finalizar)`,
    '',
    'RESULTADOS',
    '-'.repeat(72),
  ];
  for (const r of informe.resultados) {
    lineas.push(`[${r.estado === 'ok' ? 'OK' : 'ERROR'}] ${r.titulo}${r.duracionMs !== undefined ? ` (${fmtDuracion(r.duracionMs)})` : ''}`);
    lineas.push(`  ${r.descripcion}`);
    lineas.push(`  Detalle: ${r.detalle}`);
    lineas.push('');
  }
  const ok = informe.resultados.filter(r => r.estado === 'ok').length;
  lineas.push(`Resumen: ${ok} de ${informe.resultados.length} comprobaciones superadas.`);
  if (informe.limpiezaError) lineas.push(`Aviso: no se pudo eliminar por completo la empresa de pruebas: ${informe.limpiezaError}`);
  lineas.push('');
  lineas.push('Nota: las pruebas se ejecutan sobre una empresa ficticia claramente identificada');
  lineas.push(`(«${PREFIJO_PRUEBA}», CIF de pruebas B00000000), aislada de los datos reales y eliminada`);
  lineas.push('al finalizar. Este informe describe el resultado de las comprobaciones automáticas');
  lineas.push('y no constituye por sí mismo una acreditación de cumplimiento legal.');

  const blob = new Blob(['\uFEFF' + lineas.join('\r\n')], { type: 'text/plain;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `sarega-informe-pruebas-${informe.generadoEn.slice(0, 10)}.txt`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function Pruebas() {
  const { toast } = useToast();
  const [ejecutando, setEjecutando] = useState(false);
  const [resultados, setResultados] = useState<ResultadoPrueba[]>([]);
  const [informe, setInforme] = useState<InformePruebas | null>(null);
  const [confirmacion, setConfirmacion] = useState<SolicitudConfirmacion | null>(null);
  const [soloIdsPendientes, setSoloIdsPendientes] = useState<string[] | undefined>(undefined);

  const porId = useMemo(() => new Map(resultados.map(r => [r.id, r])), [resultados]);
  const totalOk = resultados.filter(r => r.estado === 'ok').length;
  const totalError = resultados.filter(r => r.estado === 'error').length;

  async function ejecutar(soloIds?: string[]) {
    setEjecutando(true);
    setResultados([]);
    setInforme(null);
    try {
      const inf = await ejecutarBateriaPruebas({
        soloIds,
        alProgresar: parciales => setResultados(parciales),
      });
      setInforme(inf);
      setResultados(inf.resultados);
      const ok = inf.resultados.filter(r => r.estado === 'ok').length;
      toast({
        title: ok === inf.resultados.length ? 'Batería de pruebas superada' : 'Batería de pruebas con errores',
        description: `${ok} de ${inf.resultados.length} comprobaciones superadas en ${fmtDuracion(inf.duracionMs)}.`,
        variant: ok === inf.resultados.length ? 'default' : 'destructive',
      });
      if (inf.limpiezaError) {
        toast({
          title: 'Aviso de limpieza',
          description: `No se pudo eliminar por completo la empresa de pruebas: ${inf.limpiezaError}`,
          variant: 'destructive',
        });
      }
    } catch (e) {
      toast({
        title: 'Error',
        description: e instanceof Error ? e.message : 'No se pudo ejecutar la batería de pruebas.',
        variant: 'destructive',
      });
    } finally {
      setEjecutando(false);
    }
  }

  function solicitarEjecutar(soloIds?: string[]) {
    setSoloIdsPendientes(soloIds);
    setConfirmacion({
      titulo: soloIds ? 'Ejecutar comprobación' : 'Ejecutar batería completa de pruebas',
      descripcion:
        'Se creará una empresa ficticia claramente identificada («PRUEBA-FICTICIA», CIF de pruebas B00000000), aislada de tus datos reales, y se eliminará por completo al finalizar. Durante la ejecución se cambia temporalmente el ámbito de trabajo y se restaura al terminar. La prueba de restauración de copias descargará además la copia previa del estado actual, como en el uso real.',
      textoConfirmar: 'Ejecutar pruebas',
    });
  }

  function confirmarEjecucion() {
    const soloIds = soloIdsPendientes;
    setConfirmacion(null);
    setSoloIdsPendientes(undefined);
    void ejecutar(soloIds);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <FlaskConical className="size-6 text-primary" aria-hidden="true" />
            Pruebas y validaciones
            <AyudaContextual texto="Batería automática de comprobaciones del módulo 19. Se ejecuta sobre una empresa ficticia aislada («PRUEBA-FICTICIA») que se elimina al finalizar: nunca se escriben datos de prueba en tus registros reales." />
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Comprueba que todos los botones y módulos funcionan, que los datos permanecen al cerrar y reabrir la
            aplicación, que las fechas de caducidad se calculan bien, que el stock nunca es negativo, que los lotes
            caducados no pueden consumirse, que FIFO y FEFO funcionan, que la trazabilidad mantiene sus relaciones,
            que los informes se generan, que las copias pueden restaurarse, que la aplicación funciona en ordenador
            y móvil, que los datos de cada empresa permanecen separados y que no hay errores de compilación.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button className="rounded-xl" disabled={ejecutando} onClick={() => solicitarEjecutar()}>
            <Play className="mr-2 size-4" aria-hidden="true" />
            {ejecutando ? 'Ejecutando…' : 'Ejecutar batería completa'}
          </Button>
          <Button
            variant="outline"
            className="rounded-xl"
            disabled={ejecutando || !informe}
            onClick={() => informe && descargarInforme(informe)}
          >
            <Download className="mr-2 size-4" aria-hidden="true" />
            Descargar informe
          </Button>
        </div>
      </div>

      <Card className="rounded-2xl border-amber-300 bg-amber-50">
        <CardContent className="flex gap-3 p-4 text-sm text-amber-900">
          <FlaskConical className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <p>
            <strong>Datos ficticios aislados.</strong> Las pruebas crean una empresa ficticia claramente identificada
            («{PREFIJO_PRUEBA}», CIF de pruebas B00000000) con su establecimiento, proveedor y materia prima de
            pruebas. Al finalizar se elimina por completo y se restaura tu ámbito de trabajo anterior. Nunca se
            introducen datos ficticios en tus registros reales.
          </p>
        </CardContent>
      </Card>

      {(resultados.length > 0 || informe) && (
        <Card className="rounded-2xl">
          <CardHeader className="pb-3">
            <CardTitle className="flex flex-wrap items-center gap-2 text-base">
              Resultado de la última ejecución
              {informe && (
                <span className="text-sm font-normal text-muted-foreground">
                  {fmtFechaHora(informe.generadoEn)} · duración {fmtDuracion(informe.duracionMs)}
                </span>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge className="rounded-full bg-emerald-600 text-white hover:bg-emerald-600">
                <CheckCircle className="mr-1 size-3.5" aria-hidden="true" />
                Superadas: {totalOk}
              </Badge>
              <Badge className="rounded-full bg-red-600 text-white hover:bg-red-600">
                <XCircle className="mr-1 size-3.5" aria-hidden="true" />
                Con error: {totalError}
              </Badge>
              <Badge variant="outline" className="rounded-full">
                <MinusCircle className="mr-1 size-3.5" aria-hidden="true" />
                Pendientes: {PRUEBAS_DISPONIBLES.length - resultados.length}
              </Badge>
              {informe?.limpiezaError && (
                <Badge className="rounded-full bg-amber-600 text-white hover:bg-amber-600">
                  <Trash2 className="mr-1 size-3.5" aria-hidden="true" />
                  Limpieza incompleta
                </Badge>
              )}
            </div>
            {informe?.limpiezaError && (
              <p role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                No se pudo eliminar por completo la empresa ficticia de pruebas: {informe.limpiezaError}. Revisa la
                lista de empresas y elimínala manualmente si permanece.
              </p>
            )}
            <div className="h-2.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={totalOk + totalError} aria-valuemin={0} aria-valuemax={PRUEBAS_DISPONIBLES.length}>
              <div
                className="h-full rounded-full bg-emerald-600 transition-all duration-300"
                style={{ width: `${PRUEBAS_DISPONIBLES.length ? ((totalOk + totalError) / PRUEBAS_DISPONIBLES.length) * 100 : 0}%` }}
              />
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        {PRUEBAS_DISPONIBLES.map(prueba => {
          const r = porId.get(prueba.id);
          return (
            <Card key={prueba.id} className="rounded-2xl">
              <CardContent className="space-y-2 p-4">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-sm font-semibold">
                    {r?.estado === 'ok' ? (
                      <CheckCircle className="size-5 shrink-0 text-emerald-600" aria-label="Superada" />
                    ) : r?.estado === 'error' ? (
                      <XCircle className="size-5 shrink-0 text-red-600" aria-label="Con error" />
                    ) : (
                      <Circle className="size-5 shrink-0 text-muted-foreground" aria-label="Pendiente" />
                    )}
                    {prueba.titulo}
                  </h2>
                  <Button
                    variant="outline"
                    size="sm"
                    className="shrink-0 rounded-lg"
                    disabled={ejecutando}
                    onClick={() => solicitarEjecutar([prueba.id])}
                  >
                    <Play className="mr-1 size-3.5" aria-hidden="true" />
                    Ejecutar
                  </Button>
                </div>
                <p className="text-sm text-muted-foreground">{prueba.descripcion}</p>
                {r && (
                  <p className={r.estado === 'ok' ? 'text-sm text-emerald-700' : 'text-sm text-red-700'} role={r.estado === 'error' ? 'alert' : undefined}>
                    {r.detalle}
                    {r.duracionMs !== undefined && <span className="text-muted-foreground"> · {fmtDuracion(r.duracionMs)}</span>}
                  </p>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      <ConfirmacionDialog
        solicitud={confirmacion}
        onConfirmar={confirmarEjecucion}
        onCancelar={() => setConfirmacion(null)}
      />
    </div>
  );
}
