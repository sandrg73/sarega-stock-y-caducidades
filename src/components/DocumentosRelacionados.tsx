import { useCallback, useEffect, useState } from 'react';
import { Download, Eye, FileText } from 'lucide-react';
import {
  ETIQUETA_CATEGORIA, catalogoRelaciones, descargarDocumento, documentosDeEntidad,
  esPrevisualizable, formatearTamano, urlVistaPrevia,
} from '@/lib/services/documentoService';
import type { DocumentoEnriquecido } from '@/lib/services/documentoService';
import { DocumentoSubida } from '@/components/DocumentoSubida';
import type { CatalogoRelaciones } from '@/components/DocumentoSubida';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const VACIO: CatalogoRelaciones = { proveedores: [], materiasPrimas: [], productosTerminados: [], lotes: [] };

/**
 * Sección reutilizable «Documentos» para las fichas de proveedor, materia
 * prima y lote: lista los documentos relacionados y permite adjuntar nuevos
 * ya vinculados a la entidad abierta.
 */
export function DocumentosRelacionados({ tipo, id, preseleccion }: {
  tipo: 'proveedor' | 'materiaPrima' | 'lote';
  id: string;
  preseleccion?: Parameters<typeof DocumentoSubida>[0]['preseleccion'];
}) {
  const [documentos, setDocumentos] = useState<DocumentoEnriquecido[]>([]);
  const [catalogo, setCatalogo] = useState<CatalogoRelaciones>(VACIO);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [visor, setVisor] = useState<DocumentoEnriquecido | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true); setError('');
    try {
      const [docs, cat] = await Promise.all([documentosDeEntidad(tipo, id), catalogoRelaciones()]);
      setDocumentos(docs); setCatalogo(cat);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron cargar los documentos.');
    } finally { setCargando(false); }
  }, [tipo, id]);

  useEffect(() => { void cargar(); }, [cargar]);

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Documentos guardados en el almacén local y relacionados con esta ficha. También puedes consultarlos y buscarlos en «Gestión documental».
      </p>
      {error && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      {cargando ? (
        <p role="status" className="text-sm text-muted-foreground">Cargando documentos…</p>
      ) : documentos.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aún no hay documentos relacionados.</p>
      ) : (
        <ul className="space-y-2">
          {documentos.map(doc => (
            <li key={doc.id} className="flex items-center gap-2 rounded-xl border p-3 text-sm">
              <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium" title={doc.nombre}>{doc.nombre}</p>
                <p className="text-xs text-muted-foreground">
                  {ETIQUETA_CATEGORIA[doc.categoria]} · {formatearTamano(doc.tamanoBytes)}
                  {doc.fechaDocumento ? ` · ${doc.fechaDocumento.slice(0, 10).split('-').reverse().join('/')}` : ''}
                </p>
              </div>
              {esPrevisualizable(doc) && (
                <Button type="button" size="icon" variant="ghost" aria-label={`Ver ${doc.nombre}`} onClick={() => setVisor(doc)}>
                  <Eye className="size-4" />
                </Button>
              )}
              <Button type="button" size="icon" variant="ghost" aria-label={`Descargar ${doc.nombre}`}
                onClick={() => { try { descargarDocumento(doc); } catch { setError('No se pudo descargar el documento.'); } }}>
                <Download className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <DocumentoSubida catalogo={catalogo} preseleccion={preseleccion} onSubido={() => void cargar()} onError={setError} />

      <Dialog open={!!visor} onOpenChange={abierto => { if (!abierto) setVisor(null); }}>
        {visor && (
          <DialogContent className="max-h-[92dvh] w-[calc(100%-1rem)] max-w-3xl overflow-y-auto rounded-2xl p-4 sm:p-6">
            <DialogHeader>
              <DialogTitle className="truncate">{visor.nombre}</DialogTitle>
              <DialogDescription>{ETIQUETA_CATEGORIA[visor.categoria]} · {formatearTamano(visor.tamanoBytes)}</DialogDescription>
            </DialogHeader>
            {visor.tipoMime.startsWith('image/') ? (
              <img src={urlVistaPrevia(visor)} alt={visor.nombre} className="max-h-[60dvh] w-full rounded-xl border object-contain" />
            ) : (
              <iframe src={urlVistaPrevia(visor)} title={visor.nombre} className="h-[60dvh] w-full rounded-xl border" />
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
    </div>
  );
}
