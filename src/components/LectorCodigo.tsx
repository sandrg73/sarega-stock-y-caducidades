import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, ScanBarcode, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { resolverCodigo } from '@/lib/services/codigoService';
import type { ResultadoCodigo } from '@/lib/services/codigoService';

/**
 * Lector de códigos (módulo 12): tres vías de lectura.
 * - Cámara del móvil (html5-qrcode, carga diferida).
 * - Escáner USB/Bluetooth en modo teclado: captura ráfagas rápidas terminadas en Enter.
 * - Búsqueda manual: escribe el código interno, el EAN o el número de lote.
 * Al reconocer un código abre directamente la ficha correspondiente.
 */
export function LectorCodigo({ onEncontrado, autoFocus = true }: {
  onEncontrado: (resultado: ResultadoCodigo) => void;
  autoFocus?: boolean;
}) {
  const [manual, setManual] = useState('');
  const [camaraActiva, setCamaraActiva] = useState(false);
  const [errorCamara, setErrorCamara] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [buscando, setBuscando] = useState(false);
  const lectorRef = useRef<{ stop: () => Promise<void>; clear: () => void } | null>(null);
  const contenedorRef = useRef<HTMLDivElement>(null);
  const ultimoRef = useRef<{ codigo: string; cuando: number }>({ codigo: '', cuando: 0 });
  const rafagaRef = useRef<{ texto: string; ultimo: number }>({ texto: '', ultimo: 0 });
  const onEncontradoRef = useRef(onEncontrado);
  onEncontradoRef.current = onEncontrado;

  const procesar = useCallback(async (codigoRaw: string) => {
    const codigo = codigoRaw.trim();
    if (!codigo) return;
    const ahora = Date.now();
    // Evita procesar dos veces la misma lectura repetida de la cámara
    if (ultimoRef.current.codigo === codigo && ahora - ultimoRef.current.cuando < 2500) return;
    ultimoRef.current = { codigo, cuando: ahora };
    setBuscando(true); setMensaje(''); setErrorCamara('');
    try {
      const resultado = await resolverCodigo(codigo);
      if (resultado) {
        setMensaje(`Código reconocido: ${resultado.titulo}. Abriendo la ficha…`);
        onEncontradoRef.current(resultado);
      } else {
        setMensaje(`No se ha encontrado ningún lote, producto o materia prima con el código «${codigo}» en el ámbito actual.`);
      }
    } catch (e) {
      setMensaje(e instanceof Error ? e.message : 'No se pudo buscar el código.');
    } finally {
      setBuscando(false);
    }
  }, []);

  // Escáner USB/Bluetooth (modo teclado): pulsaciones muy rápidas + Enter
  useEffect(() => {
    function alTeclar(e: KeyboardEvent) {
      const objetivo = e.target as HTMLElement | null;
      const escribiendo = objetivo && (objetivo.tagName === 'INPUT' || objetivo.tagName === 'TEXTAREA' || objetivo.tagName === 'SELECT' || objetivo.isContentEditable);
      if (escribiendo) return;
      const ahora = Date.now();
      if (e.key === 'Enter') {
        const { texto, ultimo } = rafagaRef.current;
        if (texto.length >= 4 && ahora - ultimo < 120) void procesar(texto);
        rafagaRef.current = { texto: '', ultimo: 0 };
        return;
      }
      if (e.key.length !== 1) return;
      const rafaga = rafagaRef.current;
      if (ahora - rafaga.ultimo > 80) rafaga.texto = '';
      rafaga.texto += e.key;
      rafaga.ultimo = ahora;
    }
    window.addEventListener('keydown', alTeclar);
    return () => window.removeEventListener('keydown', alTeclar);
  }, [procesar]);

  const detenerCamara = useCallback(async () => {
    const lector = lectorRef.current;
    lectorRef.current = null;
    setCamaraActiva(false);
    if (lector) {
      try { await lector.stop(); } catch { /* ya estaba parada */ }
      try { lector.clear(); } catch { /* sin contenido */ }
    }
  }, []);

  const iniciarCamara = useCallback(async () => {
    setErrorCamara(''); setMensaje('');
    try {
      const { Html5Qrcode } = await import('html5-qrcode');
      const id = 'lector-qr-camara';
      const lector = new Html5Qrcode(id);
      lectorRef.current = lector as unknown as { stop: () => Promise<void>; clear: () => void };
      await lector.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 240, height: 240 }, aspectRatio: 1 },
        (texto) => { void procesar(texto); },
        () => { /* lecturas no válidas: se ignoran */ },
      );
      setCamaraActiva(true);
    } catch {
      setErrorCamara('No se pudo abrir la cámara. Comprueba el permiso del navegador o usa el escáner USB o la búsqueda manual.');
      setCamaraActiva(false);
    }
  }, [procesar]);

  useEffect(() => () => { void detenerCamara(); }, [detenerCamara]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {camaraActiva
          ? <Button type="button" variant="outline" className="rounded-xl" onClick={() => void detenerCamara()}><CameraOff className="mr-2 size-4" />Detener cámara</Button>
          : <Button type="button" variant="outline" className="rounded-xl" onClick={() => void iniciarCamara()}><Camera className="mr-2 size-4" />Leer con la cámara</Button>}
        <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1.5 text-xs font-medium text-muted-foreground">
          <ScanBarcode className="size-4" aria-hidden="true" /> Escáner USB listo: escanea en cualquier pantalla
        </span>
      </div>

      {camaraActiva && (
        <div className="overflow-hidden rounded-2xl border bg-black">
          <div id="lector-qr-camara" ref={contenedorRef} className="mx-auto w-full max-w-sm" />
        </div>
      )}
      {errorCamara && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{errorCamara}</p>}

      <form
        className="flex gap-2"
        onSubmit={e => { e.preventDefault(); void procesar(manual); }}
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" aria-hidden="true" />
          <Input
            className="rounded-xl pl-9"
            aria-label="Código a buscar"
            placeholder="Código interno (SG-LT-…), EAN o número de lote…"
            value={manual}
            autoFocus={autoFocus}
            onChange={e => setManual(e.target.value)}
          />
        </div>
        <Button type="submit" className="rounded-xl" disabled={buscando || !manual.trim()}>
          {buscando ? 'Buscando…' : 'Buscar'}
        </Button>
      </form>

      {mensaje && <p role="status" className="rounded-xl bg-muted/60 px-3 py-2 text-sm">{mensaje}</p>}
      <p className="text-xs text-muted-foreground">
        La cámara requiere conexión segura (HTTPS) y permiso del navegador. El escáner USB funciona como teclado: al escanear se abre la ficha directamente.
      </p>
    </div>
  );
}
