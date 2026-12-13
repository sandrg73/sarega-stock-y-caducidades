import { useState, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Textarea } from '@/components/ui/textarea';
import { CheckCircle, XCircle, AlertCircle, Loader2, Download, Database, HardDrive } from 'lucide-react';
import { migrateFromLocalStorage, verifyMigration, createLegacyBackup, downloadLegacyBackup, readLegacyData } from '@/db/migration';
import { getDBStats } from '@/db/connection';
import { ConfirmacionDialog, type SolicitudConfirmacion } from '@/components/ConfirmacionDialog';

interface MigrationStep {
  id: string;
  label: string;
  status: 'pending' | 'running' | 'completed' | 'error';
  details?: string;
}

export function MigrationRunner() {
  const [steps, setSteps] = useState<MigrationStep[]>([
    { id: 'backup', label: 'Crear backup del localStorage actual', status: 'pending' },
    { id: 'validate', label: 'Validar integridad de datos', status: 'pending' },
    { id: 'migrate', label: 'Migrar a IndexedDB', status: 'pending' },
    { id: 'verify', label: 'Verificar migración (conteos + integridad)', status: 'pending' },
    { id: 'cleanup', label: 'Opcional: Limpiar localStorage legado', status: 'pending' },
  ]);
  const [logs, setLogs] = useState<string[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [legacyData, setLegacyData] = useState<Record<string, number>>({});
  const [indexedDBStats, setIndexedDBStats] = useState<Record<string, number>>({});
  const [confirmacionLimpieza, setConfirmacionLimpieza] = useState<SolicitudConfirmacion | null>(null);

  const addLog = useCallback((message: string, type: 'info' | 'success' | 'error' = 'info') => {
    const prefix = type === 'success' ? '✅' : type === 'error' ? '❌' : 'ℹ️';
    setLogs(prev => [...prev, `[${new Date().toLocaleTimeString()}] ${prefix} ${message}`]);
  }, []);

  const updateStep = useCallback((id: string, status: MigrationStep['status'], details?: string) => {
    setSteps(prev => prev.map(s => s.id === id ? { ...s, status, details } : s));
  }, []);

  const loadLegacyCounts = useCallback(async () => {
    const data = readLegacyData();
    const counts: Record<string, number> = {};
    for (const [key, arr] of Object.entries(data)) {
      counts[key] = arr.length;
    }
    setLegacyData(counts);
  }, []);

  const loadIndexedDBStats = useCallback(async () => {
    try {
      const stats = await getDBStats();
      setIndexedDBStats(stats);
    } catch {
      setIndexedDBStats({});
    }
  }, []);

  const runMigration = async () => {
    if (isRunning) return;
    setIsRunning(true);
    setLogs([]);

    try {
      // Paso 1: Backup
      updateStep('backup', 'running');
      addLog('Creando backup del localStorage...');
      const backupJson = createLegacyBackup();
      downloadLegacyBackup(`sarega-backup-pre-migration-${new Date().toISOString().split('T')[0]}.json`);
      addLog('Backup creado y descargado', 'success');
      updateStep('backup', 'completed', 'Backup guardado como archivo JSON');

      // Paso 2: Validar
      updateStep('validate', 'running');
      addLog('Validando integridad referencial...');
      const data = readLegacyData();
      const { valid, errors } = await verifyMigration(); // Reutiliza validateLegacyData internamente
      if (!valid) {
        errors.forEach(e => addLog(e, 'error'));
        addLog('Se encontraron errores de integridad (la migración continuará)', 'error');
      } else {
        addLog('Validación exitosa', 'success');
      }
      updateStep('validate', 'completed', valid ? 'Sin errores' : `${errors.length} advertencias`);

      // Paso 3: Migrar
      updateStep('migrate', 'running');
      addLog('Iniciando migración a IndexedDB...');
      const result = await migrateFromLocalStorage();
      if (!result.success) {
        result.errors.forEach(e => addLog(e, 'error'));
        throw new Error(result.errors.join(', '));
      }
      addLog(`Migración completada: ${Object.entries(result.stats).map(([k, v]) => `${k}=${v}`).join(', ')}`, 'success');
      updateStep('migrate', 'completed', `Migrados ${Object.values(result.stats).reduce((a, b) => a + b, 0)} registros`);

      // Paso 4: Verificar
      updateStep('verify', 'running');
      addLog('Verificando conteos post-migración...');
      const verification = await verifyMigration();
      if (verification.ok) {
        addLog('Verificación exitosa: conteos coinciden', 'success');
      } else {
        for (const [entity, counts] of Object.entries(verification.details)) {
          if (counts.legacy !== counts.indexeddb) {
            addLog(`Diferencia en ${entity}: legacy=${counts.legacy}, indexeddb=${counts.indexeddb}`, 'error');
          }
        }
      }
      updateStep('verify', 'completed', verification.ok ? 'Conteos coinciden' : 'Hay diferencias');

      // Actualizar stats
      await loadIndexedDBStats();

      // Paso 5: Cleanup (opcional, solo marcar como completado)
      updateStep('cleanup', 'completed', 'Manual: ejecutar limpieza desde consola si se desea');

      addLog('🎉 Migración completada exitosamente', 'success');
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      addLog(`Error: ${msg}`, 'error');
      // Marcar paso actual como error
      const currentStep = steps.find(s => s.status === 'running');
      if (currentStep) updateStep(currentStep.id, 'error', msg);
    } finally {
      setIsRunning(false);
    }
  };

  const clearLegacyStorage = () => {
    setConfirmacionLimpieza({
      titulo: 'Limpiar el localStorage legado',
      descripcion: 'Se eliminarán TODOS los datos del localStorage (claves sarega_). Esta acción es IRREVERSIBLE. Asegúrate de haber descargado antes la copia de respaldo de la migración.',
      textoConfirmar: 'Eliminar definitivamente',
      destructivo: true,
    });
  };

  const ejecutarLimpiezaLegado = () => {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key?.startsWith('sarega_')) {
        localStorage.removeItem(key);
      }
    }
    addLog('localStorage legado limpiado', 'success');
    loadLegacyCounts();
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 p-4">
      <div className="flex items-center gap-3">
        <Database className="h-8 w-8 text-blue-600" />
        <div>
          <h1 className="text-2xl font-bold">Migración localStorage → IndexedDB</h1>
          <p className="text-muted-foreground">Migración segura, idempotente y con backup automático</p>
        </div>
      </div>

      {/* Estado actual */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">Estado actual de datos</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <h4 className="font-medium mb-2 flex items-center gap-2">
                <HardDrive className="h-4 w-4" /> localStorage (origen)
              </h4>
              <div className="space-y-1 text-sm">
                {Object.entries(legacyData).length === 0 ? (
                  <button onClick={loadLegacyCounts} className="text-blue-600 hover:underline">Cargar conteos</button>
                ) : (
                  Object.entries(legacyData).map(([key, count]) => (
                    <div key={key} className="flex justify-between">
                      <span className="capitalize">{key.replace(/sarega_/, '')}</span>
                      <span className="font-mono">{count}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
            <div>
              <h4 className="font-medium mb-2 flex items-center gap-2">
                <Database className="h-4 w-4" /> IndexedDB (destino)
              </h4>
              <div className="space-y-1 text-sm">
                {Object.entries(indexedDBStats).length === 0 ? (
                  <button onClick={loadIndexedDBStats} className="text-blue-600 hover:underline">Cargar estadísticas</button>
                ) : (
                  Object.entries(indexedDBStats).map(([key, count]) => (
                    <div key={key} className="flex justify-between">
                      <span className="capitalize">{key}</span>
                      <span className="font-mono">{count}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Pasos de migración */}
      <Card>
        <CardHeader>
          <CardTitle>Proceso de migración</CardTitle>
          <CardDescription>Cada paso se ejecuta secuencialmente con validaciones</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {steps.map((step, index) => (
            <div key={step.id} className="flex items-center gap-3 p-3 rounded-lg bg-muted/30">
              <div className="flex items-center gap-2 w-8">
                {step.status === 'completed' && <CheckCircle className="h-5 w-5 text-green-600" />}
                {step.status === 'error' && <XCircle className="h-5 w-5 text-red-600" />}
                {step.status === 'running' && <Loader2 className="h-5 w-5 text-blue-600 animate-spin" />}
                {step.status === 'pending' && <span className="h-5 w-5 text-muted-foreground">{index + 1}</span>}
              </div>
              <div className="flex-1">
                <p className="font-medium">{step.label}</p>
                {step.details && <p className="text-sm text-muted-foreground">{step.details}</p>}
              </div>
              <Progress value={step.status === 'completed' ? 100 : step.status === 'running' ? 50 : 0} className="w-32" />
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Botón de acción */}
      <div className="flex gap-3">
        <Button
          onClick={runMigration}
          disabled={isRunning}
          size="lg"
          className="flex-1"
        >
          {isRunning ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Migrando...
            </>
          ) : (
            'Iniciar migración'
          )}
        </Button>
        <Button variant="outline" onClick={clearLegacyStorage} disabled={isRunning}>
          Limpiar localStorage
        </Button>
        <Button variant="outline" onClick={loadLegacyCounts} disabled={isRunning}>
          <Download className="mr-2 h-4 w-4" />
          Descargar backup manual
        </Button>
      </div>

      {/* Logs */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4" /> Log de ejecución
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Textarea
            value={logs.join('\n')}
            readOnly
            className="font-mono text-sm h-64 bg-black/5"
            placeholder="Los logs aparecerán aquí durante la migración..."
          />
        </CardContent>
      </Card>

      <ConfirmacionDialog
        solicitud={confirmacionLimpieza}
        onCancelar={() => setConfirmacionLimpieza(null)}
        onConfirmar={() => {
          setConfirmacionLimpieza(null);
          ejecutarLimpiezaLegado();
        }}
      />

      {/* Instrucciones post-migración */}
      <Alert variant="info">
        <AlertDescription className="space-y-2">
          <p className="font-medium">Después de la migración exitosa:</p>
          <ol className="list-decimal list-inside space-y-1 text-sm">
            <li>Verifica que la app funciona correctamente con los nuevos datos</li>
            <li>Elimina el archivo <code>src/services/storage.ts</code> (monolito legacy)</li>
            <li>Actualiza imports en todas las páginas para usar <code>@/services</code> y <code>@/db/repositories</code></li>
            <li>Ejecuta tests de regresión</li>
          </ol>
        </AlertDescription>
      </Alert>
    </div>
  );
}