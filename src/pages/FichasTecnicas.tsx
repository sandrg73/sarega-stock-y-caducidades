import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Download, FileText, Pencil, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/components/ui/use-toast';
import { AyudaContextual } from '@/components/AyudaContextual';
import {
  construirFichaTecnica, descargarFichaTecnicaPDF, descargarFichaTecnicaWord, lineasFichaTecnica,
} from '@/lib/services/fichaTecnicaService';
import type { FichaTecnica } from '@/lib/services/fichaTecnicaService';
import { recetaService } from '@/lib/services/recetaService';
import type { Receta } from '@/lib/services/recetaService';

const SELECT = 'h-10 w-full rounded-xl border border-input bg-background px-3 text-sm';
const normalizar = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

export default function FichasTecnicas() {
  const [recetas, setRecetas] = useState<Receta[]>([]);
  const [busqueda, setBusqueda] = useState('');
  const [seleccionadaId, setSeleccionadaId] = useState('');
  const [ficha, setFicha] = useState<FichaTecnica | null>(null);
  const [cargando, setCargando] = useState(true);
  const [cargandoFicha, setCargandoFicha] = useState(false);
  const [error, setError] = useState('');
  const [editando, setEditando] = useState(false);
  const { toast } = useToast();

  const cargar = useCallback(async () => {
    setCargando(true); setError('');
    try {
      const r = await recetaService.listarRecetas();
      setRecetas(r);
      if (r.length && !r.some(x => x.id === seleccionadaId)) setSeleccionadaId(r[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar las recetas maestras.');
    } finally { setCargando(false); }
  }, [seleccionadaId]);

  useEffect(() => { void cargar(); }, [cargar]);

  useEffect(() => {
    if (!seleccionadaId) { setFicha(null); return; }
    let vigente = true;
    setCargandoFicha(true);
    void (async () => {
      try {
        const f = await construirFichaTecnica(seleccionadaId);
        if (vigente) setFicha(f);
      } catch (err) {
        if (vigente) { setFicha(null); setError(err instanceof Error ? err.message : 'No se pudo construir la ficha técnica.'); }
      } finally { if (vigente) setCargandoFicha(false); }
    })();
    return () => { vigente = false; };
  }, [seleccionadaId]);

  const visibles = useMemo(() => {
    const filtro = normalizar(busqueda.trim());
    return recetas.filter(r => normalizar([r.codigo, r.nombre, r.categoria ?? ''].join(' ')).includes(filtro));
  }, [recetas, busqueda]);

  const recetaElegida = recetas.find(r => r.id === seleccionadaId);

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-4 rounded-2xl border bg-card p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex items-start gap-3">
          <span className="rounded-xl bg-primary/10 p-2.5 text-primary"><FileText className="size-6" aria-hidden="true" /></span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Fichas técnicas automáticas</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Ficha técnica profesional en PDF y Word de cada producto elaborado, con los datos manuales distinguidos de los calculados automáticamente.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <AyudaContextual titulo="Fichas técnicas" ruta="/ayuda" ancla="fichas">
            <p>La ficha se genera desde la receta maestra: ingredientes con porcentajes, alérgenos, nutrición, escandallo y trazabilidad se calculan automáticamente; la denominación legal, las características y los criterios documentados los introduce el responsable técnico.</p>
            <p className="mt-2">Nunca se inventan criterios microbiológicos, límites legales ni resultados analíticos.</p>
          </AyudaContextual>
          <Button variant="outline" className="rounded-xl" onClick={() => setEditando(true)} disabled={!recetaElegida}>
            <Pencil className="mr-2 size-4" />Datos manuales
          </Button>
          <Button className="rounded-xl" onClick={() => ficha && void descargarFichaTecnicaPDF(ficha)} disabled={!ficha || cargandoFicha}>
            <Download className="mr-2 size-4" />PDF
          </Button>
          <Button variant="outline" className="rounded-xl" onClick={() => ficha && descargarFichaTecnicaWord(ficha)} disabled={!ficha || cargandoFicha}>
            <Download className="mr-2 size-4" />Word
          </Button>
        </div>
      </header>

      {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}

      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <Card className="overflow-hidden rounded-2xl">
          <CardContent className="p-0">
            <div className="border-b p-4">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" aria-hidden="true" />
                <Input className="rounded-xl pl-9" aria-label="Buscar recetas" placeholder="Buscar por código o nombre…" value={busqueda} onChange={e => setBusqueda(e.target.value)} />
              </div>
            </div>
            {cargando ? <p role="status" className="p-4 text-sm text-muted-foreground">Cargando recetas…</p>
              : !visibles.length ? <p className="p-6 text-center font-medium">{recetas.length ? 'Ninguna receta coincide con la búsqueda.' : 'Todavía no hay recetas maestras.'}</p>
              : (
                <ul className="divide-y">
                  {visibles.map(r => (
                    <li key={r.id}>
                      <button
                        type="button"
                        className={`flex w-full items-center justify-between gap-2 px-4 py-3 text-left hover:bg-accent ${r.id === seleccionadaId ? 'bg-primary/5' : ''}`}
                        onClick={() => setSeleccionadaId(r.id)}
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-semibold">{r.nombre}</span>
                          <span className="block text-xs text-muted-foreground">{r.codigo} · v{r.version} · rev. {r.fechaRevision}</span>
                        </span>
                        {r.fichaTecnicaManual?.responsableTecnico && <Badge className="shrink-0 border-0 bg-emerald-100 text-emerald-800">Con responsable</Badge>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
          </CardContent>
        </Card>

        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle>{recetaElegida ? `${recetaElegida.codigo} · ${recetaElegida.nombre}` : 'Vista previa de la ficha técnica'}</CardTitle>
            <CardDescription>
              Los datos marcados [MANUAL] los introduce el responsable técnico; los [CALCULADO] se derivan de las materias primas finales. Desde la ficha se accede a la receta, el escandallo, las materias primas, los documentos y la trazabilidad.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {cargandoFicha ? <p role="status" className="text-sm text-muted-foreground">Generando ficha técnica…</p>
              : !ficha ? <p className="text-sm text-muted-foreground">Selecciona una receta maestra para ver su ficha técnica.</p>
              : (
                <div className="space-y-4">
                  <div className="flex flex-wrap gap-2 text-xs">
                    <Badge variant="outline" className="rounded-lg">Receta: <Link className="ml-1 font-semibold text-primary hover:underline" to={`/recetas?receta=${ficha.receta.id}`}>{ficha.receta.codigo} v{ficha.receta.version}</Link></Badge>
                    <Badge variant="outline" className="rounded-lg">Escandallo: {ficha.escandallo ? 'disponible' : 'sin datos de precio'}</Badge>
                    <Badge variant="outline" className="rounded-lg">Materias primas finales: {ficha.materiasFinales.length}</Badge>
                    <Badge variant="outline" className="rounded-lg">Documentos: {ficha.documentos.length}</Badge>
                    <Badge variant="outline" className="rounded-lg"><Link className="font-semibold text-primary hover:underline" to="/trazabilidad">Trazabilidad</Link></Badge>
                    <Badge variant="outline" className="rounded-lg"><Link className="font-semibold text-primary hover:underline" to="/ordenes">Órdenes de elaboración</Link></Badge>
                  </div>
                  <pre className="max-h-[560px] overflow-auto whitespace-pre-wrap rounded-xl border bg-muted/40 p-4 font-sans text-sm leading-relaxed">
                    {lineasFichaTecnica(ficha).join('\n')}
                  </pre>
                </div>
              )}
          </CardContent>
        </Card>
      </div>

      {editando && recetaElegida && (
        <FormularioDatosManuales
          receta={recetaElegida}
          onCerrar={() => setEditando(false)}
          onGuardado={async mensaje => {
            toast({ title: mensaje });
            setEditando(false);
            await cargar();
          }}
        />
      )}
    </div>
  );
}

/* ------------------------------ Datos manuales ------------------------------ */

function FormularioDatosManuales({ receta, onCerrar, onGuardado }: {
  receta: Receta;
  onCerrar: () => void;
  onGuardado: (mensaje: string) => Promise<void>;
}) {
  const manual = receta.fichaTecnicaManual ?? {};
  const [denominacionLegal, setDenominacionLegal] = useState(manual.denominacionLegal ?? '');
  const [descripcion, setDescripcion] = useState(manual.descripcion ?? '');
  const [ingredientesCompuestos, setIngredientesCompuestos] = useState(manual.ingredientesCompuestos ?? '');
  const [organolepticas, setOrganolepticas] = useState(manual.caracteristicasOrganolepticas ?? '');
  const [fisicoquimicas, setFisicoquimicas] = useState(manual.caracteristicasFisicoquimicas ?? '');
  const [microbiologicos, setMicrobiologicos] = useState(manual.criteriosMicrobiologicos ?? '');
  const [fuenteMicrobiologica, setFuenteMicrobiologica] = useState(manual.fuenteMicrobiologica ?? '');
  const [transporte, setTransporte] = useState(manual.condicionesTransporte ?? '');
  const [poblacion, setPoblacion] = useState(manual.poblacionDestinataria ?? '');
  const [responsableTecnico, setResponsableTecnico] = useState(manual.responsableTecnico ?? '');
  const [firma, setFirma] = useState(manual.firmaResponsableTecnico ?? '');
  const [fechaRevisionFicha, setFechaRevisionFicha] = useState(manual.fechaRevisionFicha ?? receta.fechaRevision);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  async function guardar(e: FormEvent) {
    e.preventDefault();
    if (guardando) return;
    setGuardando(true); setError('');
    try {
      await recetaService.guardarReceta({
        ...receta,
        fichaTecnicaManual: {
          denominacionLegal: denominacionLegal.trim() || undefined,
          descripcion: descripcion.trim() || undefined,
          ingredientesCompuestos: ingredientesCompuestos.trim() || undefined,
          caracteristicasOrganolepticas: organolepticas.trim() || undefined,
          caracteristicasFisicoquimicas: fisicoquimicas.trim() || undefined,
          criteriosMicrobiologicos: microbiologicos.trim() || undefined,
          fuenteMicrobiologica: fuenteMicrobiologica.trim() || undefined,
          condicionesTransporte: transporte.trim() || undefined,
          poblacionDestinataria: poblacion.trim() || undefined,
          responsableTecnico: responsableTecnico.trim() || undefined,
          firmaResponsableTecnico: firma.trim() || undefined,
          fechaRevisionFicha: fechaRevisionFicha || undefined,
        },
      }, receta.id, { responsable: responsableTecnico.trim() || undefined, motivo: 'Actualización de datos manuales de la ficha técnica' });
      await onGuardado('Datos manuales de la ficha técnica guardados.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron guardar los datos manuales.');
    } finally { setGuardando(false); }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open) onCerrar(); }}>
      <DialogContent className="max-h-[92dvh] w-[calc(100%-1rem)] max-w-3xl overflow-y-auto rounded-2xl p-4 sm:p-6">
        <form onSubmit={guardar} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Datos manuales de la ficha técnica</DialogTitle>
            <DialogDescription>
              {receta.codigo} · {receta.nombre}. Estos datos los introduce el responsable técnico y se distinguen de los calculados automáticamente. Los criterios microbiológicos exigen fuente documental: nunca se inventan límites ni resultados.
            </DialogDescription>
          </DialogHeader>
          {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-sm font-medium">Denominación legal
              <Input className="rounded-xl" value={denominacionLegal} onChange={e => setDenominacionLegal(e.target.value)} placeholder={receta.nombre} />
            </label>
            <label className="space-y-1 text-sm font-medium">Fecha de revisión de la ficha
              <Input type="date" className="rounded-xl" value={fechaRevisionFicha} onChange={e => setFechaRevisionFicha(e.target.value)} />
            </label>
            <label className="space-y-1 text-sm font-medium sm:col-span-2">Descripción
              <Textarea className="rounded-xl" value={descripcion} onChange={e => setDescripcion(e.target.value)} rows={2} />
            </label>
            <label className="space-y-1 text-sm font-medium sm:col-span-2">Ingredientes compuestos
              <Textarea className="rounded-xl" value={ingredientesCompuestos} onChange={e => setIngredientesCompuestos(e.target.value)} rows={2} placeholder="Composición documentada de los ingredientes compuestos, si los hay…" />
            </label>
            <label className="space-y-1 text-sm font-medium">Características organolépticas
              <Textarea className="rounded-xl" value={organolepticas} onChange={e => setOrganolepticas(e.target.value)} rows={3} placeholder="Aspecto, olor, sabor, textura…" />
            </label>
            <label className="space-y-1 text-sm font-medium">Características fisicoquímicas
              <Textarea className="rounded-xl" value={fisicoquimicas} onChange={e => setFisicoquimicas(e.target.value)} rows={3} placeholder="pH, aw, °Brix… con su fuente" />
            </label>
            <label className="space-y-1 text-sm font-medium">Criterios microbiológicos (solo documentados)
              <Textarea className="rounded-xl" value={microbiologicos} onChange={e => setMicrobiologicos(e.target.value)} rows={3} placeholder="Criterios aplicables con respaldo documental…" />
            </label>
            <label className="space-y-1 text-sm font-medium">Fuente de los criterios microbiológicos
              <Input className="rounded-xl" value={fuenteMicrobiologica} onChange={e => setFuenteMicrobiologica(e.target.value)} placeholder="Documento / norma que los respalda" />
            </label>
            <label className="space-y-1 text-sm font-medium">Condiciones de transporte
              <Input className="rounded-xl" value={transporte} onChange={e => setTransporte(e.target.value)} placeholder="Ej.: refrigerado 0-4 °C en vehículo isotermo" />
            </label>
            <label className="space-y-1 text-sm font-medium">Población destinataria
              <Input className="rounded-xl" value={poblacion} onChange={e => setPoblacion(e.target.value)} placeholder="Cuando proceda…" />
            </label>
            <label className="space-y-1 text-sm font-medium">Responsable técnico (identificación)
              <Input className="rounded-xl" value={responsableTecnico} onChange={e => setResponsableTecnico(e.target.value)} placeholder="Nombre y cargo" />
            </label>
            <label className="space-y-1 text-sm font-medium">Firma del responsable técnico
              <Input className="rounded-xl" value={firma} onChange={e => setFirma(e.target.value)} placeholder="Texto de la firma" />
            </label>
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" className="rounded-xl" onClick={onCerrar} disabled={guardando}>Cancelar</Button>
            <Button type="submit" className="rounded-xl" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar datos manuales'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
