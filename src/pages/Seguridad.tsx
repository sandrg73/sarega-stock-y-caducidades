import { useEffect, useState } from 'react';
import { Archive, Database, Download, ShieldCheck, TriangleAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { backupService } from '@/services/backupService';
import type { BackupOptions } from '@/services/backupService';
import { configuracionRepository, empresasRepository } from '@/db/repositories';
import type { Empresa } from '@/db/schema';

const CLAVE_ULTIMA_COPIA = 'ultima_copia_completa';

export default function Seguridad() {
  const [empresas, setEmpresas] = useState<Empresa[]>([]);
  const [ambito, setAmbito] = useState('completo');
  const [ultima, setUltima] = useState<string>();
  const [ocupado, setOcupado] = useState(false);
  const [mensaje, setMensaje] = useState('');
  const [error, setError] = useState('');
  const [persistencia, setPersistencia] = useState('');

  useEffect(() => {
    let vigente = true;
    Promise.all([empresasRepository.findActive(), configuracionRepository.get('', CLAVE_ULTIMA_COPIA)])
      .then(([lista, fecha]) => {
        if (!vigente) return;
        setEmpresas(lista.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')));
        setUltima(fecha);
      })
      .catch(() => { if (vigente) setError('No se pudo consultar la configuración local.'); });
    return () => { vigente = false; };
  }, []);

  async function exportar(formato: BackupOptions['formato']) {
    setOcupado(true);
    setError('');
    setMensaje('');
    try {
      await backupService.descargarBackup({ formato, soloEmpresaId: ambito === 'completo' ? undefined : ambito });
      setMensaje('Archivo generado. Comprueba que se ha descargado y guárdalo fuera del navegador.');
      if (ambito === 'completo') {
        const fecha = new Date().toISOString();
        setUltima(fecha);
        try { await configuracionRepository.set('', CLAVE_ULTIMA_COPIA, fecha); }
        catch { setError('Se generó el archivo, pero no se pudo guardar la fecha en la configuración.'); }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo generar la copia de respaldo.');
    } finally { setOcupado(false); }
  }

  async function solicitarPersistencia() {
    try {
      if (!navigator.storage?.persist) {
        setPersistencia('Este navegador no permite solicitar almacenamiento persistente.');
        return;
      }
      const concedido = await navigator.storage.persist();
      setPersistencia(concedido ? 'Almacenamiento persistente concedido. Mantén también copias externas.' : 'El navegador no concedió la persistencia. Conserva una copia externa.');
    } catch { setPersistencia('No se pudo solicitar la persistencia en este navegador.'); }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <header className="flex items-start gap-4 rounded-2xl border bg-card p-5 sm:p-7">
        <div className="rounded-2xl bg-primary/10 p-3 text-primary"><ShieldCheck className="size-6" aria-hidden="true" /></div>
        <div><h1 className="text-2xl font-bold tracking-tight">Seguridad y copias de respaldo</h1><p className="mt-1 text-sm text-muted-foreground">Protege los datos y documentos guardados en este navegador.</p></div>
      </header>
      <div className="flex gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
        <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
        <p><strong>Los datos son locales.</strong> Pueden perderse si borras los datos de navegación. Una descarga no sincroniza otros dispositivos: conserva el archivo en un lugar seguro.</p>
      </div>
      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <Card className="rounded-2xl"><CardHeader><CardTitle className="flex items-center gap-2 text-lg"><Archive className="size-5 text-primary" /> Exportar respaldo</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">El archivo incluye los registros y adjuntos de IndexedDB. El ZIP comprime la misma información que el JSON.</p>
            <div className="space-y-1.5"><label htmlFor="ambito-copia" className="text-sm font-medium">Datos que se incluirán</label><select id="ambito-copia" disabled={ocupado} value={ambito} onChange={event => setAmbito(event.target.value)} className="block h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"><option value="completo">Todas las empresas · Copia completa</option>{empresas.map(empresa => <option key={empresa.id} value={empresa.id}>{empresa.nombre}</option>)}</select></div>
            <div className="flex flex-wrap gap-2"><Button className="rounded-xl" disabled={ocupado} onClick={() => void exportar('zip')}><Download className="mr-2 size-4" /> {ocupado ? 'Generando…' : 'Descargar ZIP'}</Button><Button className="rounded-xl" variant="outline" disabled={ocupado} onClick={() => void exportar('json')}>Descargar JSON</Button></div>
            <p className="text-xs text-muted-foreground">Última copia completa generada: {ultima ? new Date(ultima).toLocaleString('es-ES') : 'No hay ninguna registrada'}</p>
            {mensaje && <p role="status" className="text-sm text-foreground">{mensaje}</p>}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          </CardContent>
        </Card>
        <Card className="rounded-2xl"><CardHeader><CardTitle className="flex items-center gap-2 text-lg"><Database className="size-5 text-primary" /> Almacenamiento local</CardTitle></CardHeader>
          <CardContent className="space-y-4 text-sm"><p className="text-muted-foreground">Puedes pedir al navegador que conserve los datos ante limpiezas automáticas. Esto no sustituye una copia de respaldo.</p><Button variant="outline" className="rounded-xl" onClick={() => void solicitarPersistencia()}>Solicitar persistencia</Button>{persistencia && <p role="status">{persistencia}</p>}<p className="border-t pt-4 text-muted-foreground">Si quedan datos de la versión antigua, puedes descargar su respaldo desde <Link className="font-medium text-primary underline" to="/migracion">Migración</Link>.</p></CardContent>
        </Card>
      </div>
    </div>
  );
}
