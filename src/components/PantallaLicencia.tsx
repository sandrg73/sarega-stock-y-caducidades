import { useState } from 'react';
import { KeyRound, Clock3, ShieldCheck, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NOMBRE_APP, VERSION_APP } from '@/lib/version';
import { DIAS_PRUEBA, activarConClave, type EstadoLicencia } from '@/lib/services/licenciaService';

interface Props {
  estado: Exclude<EstadoLicencia, { tipo: 'activada' }>;
  onActivada: () => void;
}

/**
 * Pantalla de bloqueo cuando el periodo de prueba ha terminado.
 * Permite introducir la clave de activación para desbloquear la app.
 */
export function PantallaLicencia({ estado, onActivada }: Props) {
  const [clave, setClave] = useState('');
  const [error, setError] = useState('');
  const [comprobando, setComprobando] = useState(false);

  function intentar() {
    setComprobando(true);
    setError('');
    // Pequeña pausa para que el intento no sea instantáneo.
    window.setTimeout(() => {
      const problema = activarConClave(clave);
      setComprobando(false);
      if (problema) {
        setError(problema);
      } else {
        onActivada();
      }
    }, 350);
  }

  const finPrueba = new Date(estado.finPrueba).toLocaleDateString('es-ES', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-md rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
        <div className="flex items-center gap-3">
          <div className="rounded-2xl bg-primary/10 p-3 text-primary">
            <ShieldCheck className="size-6" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight">{NOMBRE_APP}</h1>
            <p className="text-xs text-muted-foreground">Versión {VERSION_APP}</p>
          </div>
        </div>

        <div className="mt-6 flex gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950" role="alert">
          <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <p>
            <strong>El periodo de prueba de {DIAS_PRUEBA} días ha terminado</strong> (finalizó el {finPrueba}).
            Para seguir usando la aplicación, introduce tu clave de activación.
          </p>
        </div>

        <form
          className="mt-6 space-y-4"
          onSubmit={e => {
            e.preventDefault();
            if (!comprobando) intentar();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="clave-activacion">Clave de activación</Label>
            <Input
              id="clave-activacion"
              value={clave}
              onChange={e => setClave(e.target.value)}
              placeholder="SAREGA-XXXX-XXXX-XXXX"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              className="rounded-xl font-mono uppercase"
            />
            <p className="text-xs text-muted-foreground">
              La clave tiene el formato SAREGA-XXXX-XXXX-XXXX. Si no tienes una, contacta con el proveedor del programa.
            </p>
          </div>

          {error && (
            <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
              {error}
            </p>
          )}

          <Button type="submit" className="w-full rounded-xl" disabled={comprobando || !clave.trim()}>
            <KeyRound className="mr-2 size-4" aria-hidden="true" />
            {comprobando ? 'Comprobando…' : 'Activar aplicación'}
          </Button>
        </form>

        <p className="mt-6 flex items-start gap-2 text-xs text-muted-foreground">
          <Clock3 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            Tus datos se conservan en este dispositivo: al activar la clave volverás a verlos tal como los dejaste.
            Haz una copia de seguridad desde Seguridad antes de cambiar de dispositivo.
          </span>
        </p>
      </div>
    </div>
  );
}
