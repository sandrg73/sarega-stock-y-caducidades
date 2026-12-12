import { useEffect, useState, type FormEvent } from 'react';
import { Building2, MapPin, Plus, Warehouse } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { leerAmbito, guardarAmbito } from '@/lib/services/empresaHelper';
import { guardarEmpresa, guardarSede, CAMBIO_ORGANIZACION, type DatosEmpresa, type DatosSede } from '@/lib/services/organizacionService';

type Editor = { tipo: 'empresa'; id?: string; datos: DatosEmpresa } | { tipo: 'sede'; id?: string; empresaId: string; datos: DatosSede };
const contacto = [['direccion','Dirección'],['registroSanitario','Registro sanitario'],['responsable','Responsable'],['telefono','Teléfono'],['email','Correo electrónico']] as const;
const empresaCampos = [['razonSocial','Razón social'],['cif','CIF/NIF'],['nombreComercial','Nombre comercial'], ...contacto] as const;
const sedeCampos = [['nombre','Nombre del establecimiento'], ...contacto] as const;

export default function Empresas() {
  const [ambito, setAmbito] = useState<Awaited<ReturnType<typeof leerAmbito>>>();
  const [editor, setEditor] = useState<Editor>();
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  useEffect(() => { void leerAmbito().then(setAmbito).catch(() => setError('No se pudo consultar la organización.')); }, []);
  const empresa = ambito?.empresa;
  const almacenes = editor?.tipo === 'sede' ? editor.datos.almacenes ?? [] : [];
  const abrir = (valor: Editor) => { setError(''); setMensaje(''); setEditor(valor); };

  async function guardar(e: FormEvent) {
    e.preventDefault();
    if (!editor || ocupado) return;
    setOcupado(true); setError('');
    try {
      if (editor.tipo === 'empresa') {
        const registro = await guardarEmpresa(editor.datos, editor.id);
        if (!editor.id) guardarAmbito(registro.id, '');
      } else {
        const registro = await guardarSede(editor.empresaId, editor.datos, editor.id);
        if (!editor.id) guardarAmbito(editor.empresaId, registro.id);
      }
      setEditor(undefined);
      setMensaje('Ficha guardada.');
      window.dispatchEvent(new Event(CAMBIO_ORGANIZACION));
      setAmbito(await leerAmbito());
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo guardar la ficha.'); }
    finally { setOcupado(false); }
  }

  async function cargarLogo(archivo?: File) {
    if (!archivo) return;
    if (!['image/png','image/jpeg','image/webp'].includes(archivo.type) || archivo.size > 2 * 1024 * 1024) { setError('Selecciona una imagen PNG, JPG o WebP de hasta 2 MB.'); return; }
    setError(''); setOcupado(true);
    try {
      const logo = await new Promise<string>((resolve, reject) => {
        const lector = new FileReader(); lector.onload = () => resolve(String(lector.result)); lector.onerror = reject; lector.readAsDataURL(archivo);
      });
      setEditor(actual => actual?.tipo === 'empresa' ? { ...actual, datos: { ...actual.datos, logo } } : actual);
    } catch { setError('No se pudo leer el logotipo.'); }
    finally { setOcupado(false); }
  }

  return <div className="mx-auto max-w-5xl space-y-5">
    <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-card p-5 sm:p-7"><div className="flex items-start gap-4"><span className="rounded-2xl bg-primary/10 p-3 text-primary"><Building2 className="size-6" /></span><div><h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Empresas y establecimientos</h1><p className="mt-1 text-sm text-muted-foreground">Gestiona las fichas y los espacios de almacenamiento de cada empresa.</p></div></div><Button className="rounded-xl" disabled={ocupado} onClick={() => abrir({ tipo: 'empresa', datos: { cif: '' } })}><Plus className="mr-2 size-4" />Nueva empresa</Button></header>
    {error && <p role="alert" className="rounded-xl border p-3 text-sm text-destructive">{error}</p>}
    {mensaje && <p role="status" className="rounded-xl bg-primary/10 p-3 text-sm text-primary">{mensaje}</p>}
    {editor ? <form onSubmit={guardar} className="space-y-5 rounded-2xl border bg-card p-5 sm:p-7"><h2 className="text-xl font-semibold">{editor.id ? 'Editar' : 'Crear'} {editor.tipo === 'empresa' ? 'empresa' : 'establecimiento'}</h2><fieldset disabled={ocupado} className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">{(editor.tipo === 'empresa' ? empresaCampos : sedeCampos).map(([clave, texto]) => <label key={clave} className="grid gap-1.5 text-sm font-medium">{texto}<Input className="rounded-xl" required={clave === 'cif' || clave === 'razonSocial' || clave === 'nombre'} type={clave === 'email' ? 'email' : clave === 'telefono' ? 'tel' : 'text'} value={(editor.datos as Partial<Record<typeof clave, string>>)[clave] ?? ''} onChange={e => setEditor({ ...editor, datos: { ...editor.datos, [clave]: e.target.value } })} /></label>)}</div>
      {editor.tipo === 'empresa' ? <div className="flex flex-wrap items-end gap-3 rounded-xl border p-3"><label className="grid gap-1.5 text-sm font-medium">Logotipo <Input className="rounded-xl" type="file" accept="image/png,image/jpeg,image/webp" onChange={e => void cargarLogo(e.target.files?.[0])} /></label>{editor.datos.logo && <><img className="size-12 rounded-lg border object-contain" src={editor.datos.logo} alt="Logotipo" /><Button type="button" variant="outline" className="rounded-xl" onClick={() => setEditor({ ...editor, datos: { ...editor.datos, logo: undefined } })}>Quitar logotipo</Button></>}</div> : <section className="space-y-3" aria-label="Almacenes y zonas"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="flex items-center gap-2 font-semibold"><Warehouse className="size-4" />Almacenes y zonas</h3><Button className="rounded-xl" type="button" variant="outline" onClick={() => setEditor({ ...editor, datos: { ...editor.datos, almacenes: [...almacenes, { id: crypto.randomUUID(), nombre: '', zonas: [] }] } })}>Añadir almacén</Button></div>
        {almacenes.map((a, i) => {
          const actualizar = (cambio: Partial<typeof a>) => setEditor({ ...editor, datos: { ...editor.datos, almacenes: almacenes.map(item => item.id === a.id ? { ...item, ...cambio } : item) } });
          return <div key={a.id} className="space-y-3 rounded-xl border bg-muted/25 p-3"><div className="flex flex-wrap items-end gap-2"><label className="grid flex-1 gap-1 text-sm font-medium">Almacén {i + 1}<Input required value={a.nombre} className="rounded-xl" onChange={e => actualizar({ nombre: e.target.value })} /></label><Button type="button" variant="ghost" className="rounded-xl" onClick={() => setEditor({ ...editor, datos: { ...editor.datos, almacenes: almacenes.filter(item => item.id !== a.id) } })}>Quitar almacén</Button></div>{a.zonas.map((z,j) => <div key={z.id} className="ml-3 flex items-end gap-2"><label className="grid flex-1 gap-1 text-sm">Zona {j + 1}<Input required value={z.nombre} className="rounded-xl" onChange={e => actualizar({ zonas: a.zonas.map(item => item.id === z.id ? { ...item, nombre: e.target.value } : item) })} /></label><Button type="button" variant="ghost" className="rounded-xl" onClick={() => actualizar({ zonas: a.zonas.filter(item => item.id !== z.id) })}>Quitar zona</Button></div>)}<Button type="button" variant="outline" className="rounded-xl" onClick={() => actualizar({ zonas: [...a.zonas, { id: crypto.randomUUID(), nombre: '' }] })}>Añadir zona</Button></div>;
        })}
      </section>}
      <div className="flex flex-wrap gap-2"><Button className="rounded-xl" type="submit">Guardar ficha</Button><Button className="rounded-xl" type="button" variant="outline" onClick={() => { setEditor(undefined); setError(''); }}>Cancelar</Button></div>
    </fieldset></form> : empresa ? <><section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-card p-5"><div className="flex items-center gap-3">{empresa.logo ? <img src={empresa.logo} alt="" className="size-12 rounded-xl border object-contain" /> : <Building2 className="size-7 text-primary" />}<div><h2 className="text-lg font-semibold">{empresa.nombre}</h2><p className="text-sm text-muted-foreground">{[empresa.razonSocial !== empresa.nombre ? empresa.razonSocial : '', empresa.cif].filter(Boolean).join(' · ')}</p></div></div><Button variant="outline" className="rounded-xl" onClick={() => abrir({ tipo: 'empresa', id: empresa.id, datos: { razonSocial: empresa.razonSocial ?? empresa.nombre, cif: empresa.cif, nombreComercial: empresa.nombreComercial, direccion: empresa.direccion, telefono: empresa.telefono, email: empresa.email, registroSanitario: empresa.registroSanitario, responsable: empresa.responsable, logo: empresa.logo } })}>Editar empresa</Button></section>
    <section className="space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">Establecimientos de {empresa.nombre}</h2><Button className="rounded-xl" variant="outline" onClick={() => abrir({ tipo: 'sede', empresaId: empresa.id, datos: { nombre: '' } })}><Plus className="mr-2 size-4" />Nuevo establecimiento</Button></div><div className="grid gap-3 sm:grid-cols-2">{ambito?.establecimientos.map(s => <article key={s.id} className="space-y-2 rounded-2xl border bg-card p-4"><h3 className="flex items-center gap-2 font-semibold"><MapPin className="size-4 text-primary" />{s.nombre}</h3>{s.direccion && <p className="text-sm text-muted-foreground">{s.direccion}</p>}{!!s.almacenes?.length && <ul className="space-y-1 text-sm">{s.almacenes.map(a => <li key={a.id}><strong>{a.nombre}</strong>{a.zonas.length ? ` · ${a.zonas.map(z => z.nombre).join(', ')}` : ''}</li>)}</ul>}<Button className="rounded-xl" variant="outline" size="sm" onClick={() => abrir({ tipo: 'sede', id: s.id, empresaId: empresa.id, datos: { nombre: s.nombre, direccion: s.direccion, telefono: s.telefono, email: s.email, responsable: s.responsable, registroSanitario: s.registroSanitario, almacenes: s.almacenes } })}>Editar establecimiento</Button></article>)}</div>{!ambito?.establecimientos.length && <p className="rounded-2xl border p-4 text-sm text-muted-foreground">Crea un establecimiento antes de registrar entradas de inventario.</p>}</section></> : <p className="rounded-2xl border p-5 text-sm text-muted-foreground">{ambito ? 'Crea tu primera empresa para empezar.' : 'Consultando empresas…'}</p>}
  </div>;
}
