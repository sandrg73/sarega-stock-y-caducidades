import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Printer, QrCode, Search, Tag } from 'lucide-react';
import QRCode from 'qrcode';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { catalogoEtiquetas } from '@/lib/services/codigoService';
import type { EtiquetaItem } from '@/lib/services/codigoService';

type Catalogo = Awaited<ReturnType<typeof catalogoEtiquetas>>;
type FormatoId = 'a4-24' | 'a4-21' | 'a4-14' | 'individual';

const numero = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 9 });
const selector = 'h-10 w-full rounded-xl border border-input bg-background px-3 text-sm';
const normalizar = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const fecha = (s?: string) => s ? s.slice(0, 10).split('-').reverse().join('/') : '—';

/** Formatos de impresión: rejilla A4 (210×297 mm) e individual (etiqueta suelta 100×60 mm). */
const FORMATOS: Record<FormatoId, { etiqueta: string; columnas: number; anchoMm: number; altoMm: number; qrMm: number; descripcion: string }> = {
  'a4-24': { etiqueta: 'A4 · 24 etiquetas', columnas: 3, anchoMm: 63.5, altoMm: 33.9, qrMm: 24, descripcion: '3 × 8 en A4 (63,5 × 33,9 mm)' },
  'a4-21': { etiqueta: 'A4 · 21 etiquetas', columnas: 3, anchoMm: 63.5, altoMm: 38.1, qrMm: 27, descripcion: '3 × 7 en A4 (63,5 × 38,1 mm)' },
  'a4-14': { etiqueta: 'A4 · 14 etiquetas', columnas: 2, anchoMm: 99.1, altoMm: 38.1, qrMm: 30, descripcion: '2 × 7 en A4 (99,1 × 38,1 mm)' },
  individual: { etiqueta: 'Individual', columnas: 1, anchoMm: 100, altoMm: 60, qrMm: 42, descripcion: 'Etiqueta suelta 100 × 60 mm' },
};

export default function Etiquetas() {
  const [catalogo, setCatalogo] = useState<Catalogo>();
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [tipo, setTipo] = useState('');
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set());
  const [copias, setCopias] = useState<Record<string, number>>({});
  const [formato, setFormato] = useState<FormatoId>('a4-24');
  const [qrPorItem, setQrPorItem] = useState<Record<string, string>>({});
  const [params] = useSearchParams();
  const itemEnlazado = params.get('item');

  const cargar = useCallback(async () => {
    setCargando(true); setError('');
    try { setCatalogo(await catalogoEtiquetas()); }
    catch (e) { setError(e instanceof Error ? e.message : 'No se pudieron cargar los lotes.'); }
    finally { setCargando(false); }
  }, []);
  useEffect(() => { void cargar(); }, [cargar]);

  // Elemento enlazado desde Lotes/Movimientos (?item=…): se preselecciona al cargar
  useEffect(() => {
    if (itemEnlazado && catalogo?.items.some(i => i.id === itemEnlazado)) {
      setSeleccion(prev => prev.has(itemEnlazado) ? prev : new Set(prev).add(itemEnlazado));
    }
  }, [itemEnlazado, catalogo]);

  const visibles = useMemo(() => {
    if (!catalogo) return [];
    const filtro = normalizar(busqueda.trim());
    return catalogo.items.filter(i =>
      (!tipo || i.tipo === tipo) &&
      normalizar([i.producto, i.numeroLote, i.codigoInterno, i.establecimiento].join(' ')).includes(filtro));
  }, [catalogo, busqueda, tipo]);

  const seleccionados = useMemo(
    () => (catalogo?.items ?? []).filter(i => seleccion.has(i.id)),
    [catalogo, seleccion],
  );

  // Genera los QR (data URL) de los elementos seleccionados
  useEffect(() => {
    let vigente = true;
    const faltan = seleccionados.filter(i => i.codigoInterno && !qrPorItem[i.codigoInterno]);
    if (!faltan.length) return;
    void (async () => {
      const nuevos: Record<string, string> = {};
      for (const i of faltan) {
        try { nuevos[i.codigoInterno] = await QRCode.toDataURL(i.codigoInterno, { width: 320, margin: 1 }); }
        catch { /* se omite el QR de este elemento */ }
      }
      if (vigente && Object.keys(nuevos).length) setQrPorItem(prev => ({ ...prev, ...nuevos }));
    })();
    return () => { vigente = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seleccionados]);

  const totalEtiquetas = seleccionados.reduce((s, i) => s + (copias[i.id] ?? 1), 0);
  const fmt = FORMATOS[formato];
  const porPagina = formato === 'individual' ? 1 : formato === 'a4-24' ? 24 : formato === 'a4-21' ? 21 : 14;
  const paginas = totalEtiquetas ? Math.ceil(totalEtiquetas / porPagina) : 0;

  function alternar(id: string) {
    setSeleccion(prev => {
      const siguiente = new Set(prev);
      if (siguiente.has(id)) siguiente.delete(id); else siguiente.add(id);
      return siguiente;
    });
  }

  function imprimir() {
    const ventana = window.open('', '_blank', 'width=900,height=700');
    if (!ventana) return;
    const items: EtiquetaItem[] = [];
    for (const i of seleccionados) for (let n = 0; n < (copias[i.id] ?? 1); n++) items.push(i);
    const celdas = items.map(i => `
      <div class="etiqueta">
        <div class="qr">${qrPorItem[i.codigoInterno] ? `<img src="${qrPorItem[i.codigoInterno]}" alt="QR ${i.codigoInterno}">` : '<span class="sinqr">QR</span>'}</div>
        <div class="datos">
          <p class="producto">${escapar(i.producto)}</p>
          <p><strong>Lote:</strong> ${escapar(i.numeroLote)}</p>
          <p><strong>Entrada:</strong> ${fecha(i.fechaEntrada)}</p>
          <p><strong>${i.tipoFecha === 'consumo_preferente' ? 'Consumo preferente' : 'Vencimiento'}:</strong> ${fecha(i.fechaVencimiento)}</p>
          <p class="codigo">${escapar(i.codigoInterno)}</p>
        </div>
      </div>`).join('');
    ventana.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Etiquetas SAREGA</title>
      <style>
        @page { size: A4; margin: 0; }
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body { font-family: Arial, Helvetica, sans-serif; color: #111; }
        .hoja { display: grid; grid-template-columns: repeat(${fmt.columnas}, ${fmt.anchoMm}mm); }
        .etiqueta { width: ${fmt.anchoMm}mm; height: ${fmt.altoMm}mm; display: flex; align-items: center; gap: 3mm; padding: 2.5mm 3mm; overflow: hidden; page-break-inside: avoid; }
        .qr img { width: ${fmt.qrMm}mm; height: ${fmt.qrMm}mm; display: block; }
        .sinqr { display: flex; align-items: center; justify-content: center; width: ${fmt.qrMm}mm; height: ${fmt.qrMm}mm; border: 1px solid #999; font-size: 8pt; }
        .datos { min-width: 0; font-size: 8.5pt; line-height: 1.35; }
        .datos .producto { font-weight: bold; font-size: 10pt; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .datos .codigo { font-family: monospace; font-size: 8pt; color: #333; }
      </style></head><body><div class="hoja">${celdas}</div>
      <script>window.onload = function () { window.focus(); window.print(); };</script>
      </body></html>`);
    ventana.document.close();
  }

  return <div className="space-y-5">
    <header className="flex flex-col gap-4 rounded-2xl border bg-card p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
      <div className="flex items-start gap-3">
        <span className="rounded-xl bg-primary/10 p-2.5 text-primary"><Tag className="size-6" aria-hidden="true" /></span>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Etiquetas con código QR</h1>
          <p className="mt-1 text-sm text-muted-foreground">Genera etiquetas identificativas para lotes y productos terminados. Al leer el QR se abre directamente la ficha.</p>
        </div>
      </div>
      <Button className="rounded-xl" onClick={imprimir} disabled={!seleccionados.length || cargando}>
        <Printer className="mr-2 size-4" />Imprimir {totalEtiquetas > 0 && `(${totalEtiquetas})`}
      </Button>
    </header>

    <Card className="rounded-2xl"><CardContent className="space-y-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1 text-sm font-medium">Formato de impresión
          <select className={selector} value={formato} onChange={e => setFormato(e.target.value as FormatoId)}>
            {Object.entries(FORMATOS).map(([id, f]) => <option key={id} value={id}>{f.etiqueta} — {f.descripcion}</option>)}
          </select>
        </label>
        <p role="status" className="text-sm text-muted-foreground">
          {seleccionados.length ? `${totalEtiquetas} etiqueta(s) en ${paginas} página(s) A4` : 'Selecciona al menos un lote o producto para imprimir.'}
        </p>
      </div>
      <p className="text-xs text-muted-foreground">Cada etiqueta incluye producto, lote, fecha de entrada, fecha de vencimiento y código QR. Ajusta las copias por elemento en la lista.</p>
    </CardContent></Card>

    <Card className="overflow-hidden rounded-2xl"><CardContent className="p-0">
      <div className="grid gap-3 border-b p-4 sm:grid-cols-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" aria-hidden="true" />
          <Input className="rounded-xl pl-9" aria-label="Buscar por producto, lote o código" placeholder="Buscar producto, lote o código…" value={busqueda} onChange={e => setBusqueda(e.target.value)} />
        </div>
        <select className={selector} aria-label="Filtrar por tipo" value={tipo} onChange={e => setTipo(e.target.value)}>
          <option value="">Lotes y productos terminados</option>
          <option value="lote">Solo lotes</option>
          <option value="productoTerminado">Solo productos terminados</option>
        </select>
      </div>

      {cargando ? <p role="status" className="p-6 text-sm text-muted-foreground">Cargando lotes y productos…</p>
        : error ? <div role="alert" className="space-y-2 p-6"><p className="text-sm text-destructive">{error}</p><Button variant="outline" onClick={cargar}>Reintentar</Button></div>
        : !visibles.length ? <p className="p-10 text-center font-medium">{catalogo?.items.length ? 'No hay elementos que coincidan con los filtros.' : 'Todavía no hay lotes ni productos terminados.'}</p>
        : <ul className="divide-y">
          {visibles.map(i => {
            const marcado = seleccion.has(i.id);
            return (
              <li key={i.id} className={`flex flex-wrap items-center gap-3 p-4 ${marcado ? 'bg-primary/5' : ''}`}>
                <input type="checkbox" className="size-5 shrink-0" checked={marcado} onChange={() => alternar(i.id)} aria-label={`Seleccionar ${i.producto} lote ${i.numeroLote}`} />
                {qrPorItem[i.codigoInterno]
                  ? <img src={qrPorItem[i.codigoInterno]} alt={`QR de ${i.codigoInterno}`} className="size-14 shrink-0 rounded-lg border bg-white p-1" />
                  : <span className="flex size-14 shrink-0 items-center justify-center rounded-lg border bg-muted text-muted-foreground"><QrCode className="size-6" aria-hidden="true" /></span>}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{i.producto} <span className="font-normal text-muted-foreground">· Lote {i.numeroLote}</span></p>
                  <p className="text-xs text-muted-foreground">
                    {i.tipo === 'lote' ? 'Lote' : 'Producto terminado'} · Entrada: {fecha(i.fechaEntrada)} · {i.tipoFecha === 'consumo_preferente' ? 'Consumo preferente' : 'Vencimiento'}: {fecha(i.fechaVencimiento)} · {numero.format(i.cantidadActual)} {i.unidad} · {i.establecimiento}
                  </p>
                  <p className="font-mono text-xs text-muted-foreground">{i.codigoInterno}</p>
                </div>
                <label className="flex items-center gap-2 text-sm font-medium">Copias
                  <Input
                    type="number" min={1} max={999} className="w-20 rounded-xl"
                    aria-label={`Copias de ${i.producto}`}
                    value={copias[i.id] ?? 1}
                    onChange={e => setCopias(prev => ({ ...prev, [i.id]: Math.max(1, Math.min(999, Number(e.target.value) || 1)) }))}
                  />
                </label>
              </li>
            );
          })}
        </ul>}
      {!cargando && !error && <p className="border-t px-4 py-3 text-xs text-muted-foreground">{visibles.length} de {catalogo?.items.length ?? 0} elementos · {seleccionados.length} seleccionados</p>}
    </CardContent></Card>
  </div>;
}

function escapar(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
