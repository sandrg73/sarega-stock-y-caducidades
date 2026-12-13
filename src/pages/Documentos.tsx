import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Download, Eye, FileText, FolderOpen, HardDrive, Search, Trash2, Upload } from 'lucide-react';
import type { CategoriaDocumentoArchivo } from '@/db/schema';
import {
  CATEGORIAS_DOCUMENTO, ETIQUETA_CATEGORIA, catalogoRelaciones, descargarDocumento,
  eliminarDocumento, espacioDocumentos, esPrevisualizable, formatearTamano,
  listarDocumentos, migrarAdjuntosLegados, urlVistaPrevia,
} from '@/lib/services/documentoService';
import type { DocumentoEnriquecido, EspacioInfo } from '@/lib/services/documentoService';
import { DocumentoSubida } from '@/components/DocumentoSubida';
import type { CatalogoRelaciones } from '@/components/DocumentoSubida';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const SELECT = 'h-10 w-full rounded-xl border border-input bg-background px-3 text-sm';
const fecha = (s?: string) => s ? s.slice(0, 10).split('-').reverse().join('/') : '—';
const fechaHora = (s: string) => new Date(s).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const VACIO: CatalogoRelaciones = { proveedores: [], materiasPrimas: [], productosTerminados: [], lotes: [] };

export default function Documentos() {
  const [documentos, setDocumentos] = useState<DocumentoEnriquecido[]>([]);
  const [catalogo, setCatalogo] = useState<CatalogoRelaciones>(VACIO);
  const [espacio, setEspacio] = useState<EspacioInfo>();
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [texto, setTexto] = useState('');
  const [categoria, setCategoria] = useState<CategoriaDocumentoArchivo | ''>('');
  const [proveedorId, setProveedorId] = useState('');
  const [materiaPrimaId, setMateriaPrimaId] = useState('');
  const [loteId, setLoteId] = useState('');
  const [mostrarSubida, setMostrarSubida] = useState(false);
  const [visor, setVisor] = useState<DocumentoEnriquecido | null>(null);
  const [aEliminar, setAEliminar] = useState<DocumentoEnriquecido | null>(null);
  const [responsableBorrado, setResponsableBorrado] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [searchParams] = useSearchParams();

  const cargar = useCallback(async () => {
    setCargando(true); setError('');
    try {
      const [docs, cat, esp] = await Promise.all([
        listarDocumentos({ texto, categoria, proveedorId, materiaPrimaId, loteId }),
        catalogoRelaciones(),
        espacioDocumentos(),
      ]);
      setDocumentos(docs); setCatalogo(cat); setEspacio(esp);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron cargar los documentos.');
    } finally { setCargando(false); }
  }, [texto, categoria, proveedorId, materiaPrimaId, loteId]);

  useEffect(() => { void cargar(); }, [cargar]);

  // Apertura directa desde el buscador global (?documento=<id>): abre el visor.
  useEffect(() => {
    const id = searchParams.get('documento');
    if (!id) return;
    const doc = documentos.find(d => d.id === id);
    if (doc && esPrevisualizable(doc)) setVisor(doc);
  }, [searchParams, documentos]);

  // Migración única de adjuntos antiguos (proveedor, materia prima, entrada)
  useEffect(() => {
    let vigente = true;
    void (async () => {
      try {
        const migrados = await migrarAdjuntosLegados();
        if (vigente && migrados > 0) {
          setAviso(`Se han incorporado ${migrados} documento${migrados === 1 ? '' : 's'} adjuntado${migrados === 1 ? '' : 's'} anteriormente en proveedores, materias primas y entradas.`);
          await cargar();
        }
      } catch { /* la migración no debe bloquear la página */ }
    })();
    return () => { vigente = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const porCategoria = useMemo(() => {
    const mapa = new Map<CategoriaDocumentoArchivo, number>();
    for (const d of documentos) mapa.set(d.categoria, (mapa.get(d.categoria) ?? 0) + 1);
    return mapa;
  }, [documentos]);

  const porcentaje = espacio?.cuotaBytes ? Math.min(100, Math.round((espacio.usoBytes / espacio.cuotaBytes) * 100)) : undefined;

  async function confirmarBorrado() {
    if (!aEliminar || ocupado) return;
    setOcupado(true); setError('');
    try {
      await eliminarDocumento(aEliminar.id, responsableBorrado || undefined);
      setAEliminar(null); setResponsableBorrado('');
      setAviso(`Documento «${aEliminar.nombre}» eliminado. Se ha liberado ${formatearTamano(aEliminar.tamanoBytes)}.`);
      await cargar();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo eliminar el documento.');
    } finally { setOcupado(false); }
  }

  const chips = (etiquetas: string[], clase: string) => etiquetas.map((t, i) => (
    <span key={`${t}-${i}`} className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${clase}`}>{t}</span>
  ));

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <header className="flex flex-wrap items-start gap-4 rounded-2xl border bg-card p-5 sm:p-7">
        <div className="rounded-2xl bg-primary/10 p-3 text-primary"><FolderOpen className="size-6" aria-hidden="true" /></div>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold tracking-tight">Gestión documental</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Facturas, albaranes, fichas técnicas, certificados, documentación de proveedores, fotografías,
            informes analíticos, incidencias y documentos de retirada, guardados localmente en este navegador.
          </p>
        </div>
        <Button className="rounded-xl" onClick={() => setMostrarSubida(v => !v)}>
          <Upload className="mr-2 size-4" /> {mostrarSubida ? 'Cerrar subida' : 'Subir documento'}
        </Button>
      </header>

      {error && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      {aviso && <p role="status" className="rounded-xl border bg-card p-3 text-sm">{aviso}</p>}

      <Card className="rounded-2xl">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base"><HardDrive className="size-5 text-primary" /> Espacio de almacenamiento</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {espacio ? (
            <>
              <div className="flex flex-wrap gap-x-6 gap-y-1">
                <span><strong>{espacio.totalDocumentos}</strong> documento{espacio.totalDocumentos === 1 ? '' : 's'} ({formatearTamano(espacio.documentosBytes)})</span>
                <span>Espacio usado por la aplicación: <strong>{formatearTamano(espacio.usoBytes)}</strong></span>
                {espacio.cuotaBytes !== undefined && <span>Cuota del navegador: <strong>{formatearTamano(espacio.cuotaBytes)}</strong></span>}
                {espacio.libreBytes !== undefined && <span>Libre estimado: <strong>{formatearTamano(espacio.libreBytes)}</strong></span>}
              </div>
              {porcentaje !== undefined && (
                <div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={porcentaje} aria-valuemin={0} aria-valuemax={100} aria-label="Espacio usado">
                    <div className={`h-full rounded-full ${porcentaje >= 90 ? 'bg-destructive' : porcentaje >= 70 ? 'bg-amber-500' : 'bg-primary'}`} style={{ width: `${porcentaje}%` }} />
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{porcentaje} % de la cuota del navegador. Si se llena, haz una copia de respaldo en «Copias de respaldo» y elimina documentos antiguos.</p>
                </div>
              )}
            </>
          ) : <p className="text-muted-foreground">Consultando el espacio disponible…</p>}
        </CardContent>
      </Card>

      {mostrarSubida && (
        <DocumentoSubida
          catalogo={catalogo}
          onSubido={() => { setMostrarSubida(false); setAviso('Documento guardado en el almacén local.'); void cargar(); }}
          onError={setError}
        />
      )}

      <Card className="rounded-2xl">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base"><Search className="size-5 text-primary" /> Buscador documental</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 md:grid-cols-[1.6fr_1fr_1fr_1fr_1fr]">
            <div className="space-y-1.5">
              <Label htmlFor="busqueda-documentos">Buscar por nombre, descripción o relación</Label>
              <Input id="busqueda-documentos" value={texto} onChange={e => setTexto(e.target.value)} placeholder="Ej.: factura, certificado, lote…" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="filtro-categoria">Categoría</Label>
              <select id="filtro-categoria" className={SELECT} value={categoria} onChange={e => setCategoria(e.target.value as CategoriaDocumentoArchivo | '')}>
                <option value="">Todas</option>
                {CATEGORIAS_DOCUMENTO.map(c => <option key={c.codigo} value={c.codigo}>{c.etiqueta}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="filtro-proveedor">Proveedor</Label>
              <select id="filtro-proveedor" className={SELECT} value={proveedorId} onChange={e => setProveedorId(e.target.value)}>
                <option value="">Todos</option>
                {catalogo.proveedores.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="filtro-materia">Producto</Label>
              <select id="filtro-materia" className={SELECT} value={materiaPrimaId} onChange={e => setMateriaPrimaId(e.target.value)}>
                <option value="">Todos</option>
                {catalogo.materiasPrimas.map(m => <option key={m.id} value={m.id}>{m.nombre}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="filtro-lote">Lote</Label>
              <select id="filtro-lote" className={SELECT} value={loteId} onChange={e => setLoteId(e.target.value)}>
                <option value="">Todos</option>
                {catalogo.lotes.map(l => <option key={l.id} value={l.id}>{l.etiqueta}</option>)}
              </select>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {CATEGORIAS_DOCUMENTO.filter(c => porCategoria.has(c.codigo)).map(c => (
              <button key={c.codigo} type="button" onClick={() => setCategoria(categoria === c.codigo ? '' : c.codigo)}
                className={`rounded-full px-2.5 py-1 text-xs font-medium ${categoria === c.codigo ? 'bg-primary text-primary-foreground' : 'bg-muted hover:bg-accent'}`}>
                {c.etiqueta}: {porCategoria.get(c.codigo)}
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      <section className="space-y-3" aria-label="Documentos encontrados">
        <p role="status" className="text-sm text-muted-foreground">
          {cargando ? 'Cargando documentos…' : `${documentos.length} documento${documentos.length === 1 ? '' : 's'} encontrado${documentos.length === 1 ? '' : 's'}`}
        </p>
        {!cargando && documentos.length === 0 && (
          <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            No hay documentos que coincidan con la búsqueda. Sube el primero con «Subir documento».
          </p>
        )}
        <div className="grid gap-3 md:grid-cols-2">
          {documentos.map(doc => (
            <article key={doc.id} className="rounded-2xl border bg-card p-4">
              <div className="flex items-start gap-3">
                <div className="rounded-xl bg-primary/10 p-2.5 text-primary"><FileText className="size-5" aria-hidden="true" /></div>
                <div className="min-w-0 flex-1">
                  <h2 className="truncate font-semibold" title={doc.nombre}>{doc.nombre}</h2>
                  <p className="text-xs text-muted-foreground">
                    {ETIQUETA_CATEGORIA[doc.categoria]} · {formatearTamano(doc.tamanoBytes)} · Subido el {fechaHora(doc.createdAt)}
                    {doc.fechaDocumento ? ` · Fecha del documento: ${fecha(doc.fechaDocumento)}` : ''}
                    {doc.establecimientoNombre ? ` · ${doc.establecimientoNombre}` : ''}
                  </p>
                  {doc.descripcion && <p className="mt-1 text-sm">{doc.descripcion}</p>}
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {chips(doc.proveedoresNombres, 'bg-sky-100 text-sky-900')}
                    {chips(doc.materiasNombres, 'bg-emerald-100 text-emerald-900')}
                    {chips(doc.productosNombres, 'bg-violet-100 text-violet-900')}
                    {chips(doc.lotesEtiquetas, 'bg-amber-100 text-amber-900')}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {esPrevisualizable(doc) && (
                      <Button type="button" size="sm" variant="outline" className="rounded-lg" onClick={() => setVisor(doc)}>
                        <Eye className="mr-1.5 size-4" /> Ver
                      </Button>
                    )}
                    <Button type="button" size="sm" variant="outline" className="rounded-lg" onClick={() => { try { descargarDocumento(doc); } catch { setError('No se pudo descargar el documento.'); } }}>
                      <Download className="mr-1.5 size-4" /> Descargar
                    </Button>
                    <Button type="button" size="sm" variant="ghost" className="rounded-lg text-destructive hover:text-destructive" onClick={() => setAEliminar(doc)}>
                      <Trash2 className="mr-1.5 size-4" /> Eliminar
                    </Button>
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      <Dialog open={!!visor} onOpenChange={abierto => { if (!abierto) setVisor(null); }}>
        {visor && (
          <DialogContent className="max-h-[92dvh] w-[calc(100%-1rem)] max-w-3xl overflow-y-auto rounded-2xl p-4 sm:p-6">
            <DialogHeader>
              <DialogTitle className="truncate">{visor.nombre}</DialogTitle>
              <DialogDescription>
                {ETIQUETA_CATEGORIA[visor.categoria]} · {formatearTamano(visor.tamanoBytes)}
                {visor.proveedoresNombres.length ? ` · ${visor.proveedoresNombres.join(', ')}` : ''}
              </DialogDescription>
            </DialogHeader>
            {visor.tipoMime.startsWith('image/') ? (
              <img src={urlVistaPrevia(visor)} alt={visor.nombre} className="max-h-[60dvh] w-full rounded-xl border object-contain" />
            ) : visor.tipoMime === 'application/pdf' ? (
              <iframe src={urlVistaPrevia(visor)} title={visor.nombre} className="h-[60dvh] w-full rounded-xl border" />
            ) : (
              <p className="text-sm text-muted-foreground">Este tipo de archivo no se puede previsualizar. Descárgalo para consultarlo.</p>
            )}
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" className="rounded-xl" onClick={() => setVisor(null)}>Cerrar</Button>
              <Button type="button" className="rounded-xl" onClick={() => { try { descargarDocumento(visor); } catch { setError('No se pudo descargar el documento.'); } }}>
                <Download className="mr-2 size-4" /> Descargar
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>

      <Dialog open={!!aEliminar} onOpenChange={abierto => { if (!abierto) setAEliminar(null); }}>
        {aEliminar && (
          <DialogContent className="w-[calc(100%-1rem)] max-w-md rounded-2xl p-4 sm:p-6">
            <DialogHeader>
              <DialogTitle>Eliminar documento</DialogTitle>
              <DialogDescription>
                Se eliminará «{aEliminar.nombre}» ({formatearTamano(aEliminar.tamanoBytes)}) del almacén local y se liberará el espacio.
                Esta acción queda registrada en el historial de auditoría.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor="responsable-borrado">Responsable de la eliminación</Label>
              <Input id="responsable-borrado" value={responsableBorrado} onChange={e => setResponsableBorrado(e.target.value)} placeholder="Nombre de la persona que elimina el documento" />
            </div>
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" className="rounded-xl" disabled={ocupado} onClick={() => setAEliminar(null)}>Cancelar</Button>
              <Button type="button" variant="destructive" className="rounded-xl" disabled={ocupado} onClick={() => void confirmarBorrado()}>
                {ocupado ? 'Eliminando…' : 'Eliminar definitivamente'}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>

      <p className="text-xs text-muted-foreground">
        Los documentos se guardan solo en este navegador (IndexedDB). Inclúyelos en la copia de respaldo de «Copias de respaldo» para conservarlos fuera del navegador.
        Consulta también <Link className="font-medium text-primary underline" to="/seguridad">Seguridad y copias de respaldo</Link>.
      </p>
    </div>
  );
}
