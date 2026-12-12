import { Building2, MapPin } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { leerAmbito } from '@/lib/services/empresaHelper';

export type Ambito = Awaited<ReturnType<typeof leerAmbito>>;
const campo = 'min-w-0 w-full rounded-xl border bg-background px-2 py-2 text-sm font-medium';

export function SelectorOrganizacion({ ambito, cambiar }: { ambito?: Ambito; cambiar: (empresa: string, sede: string) => void }) {
  return <section aria-label="Ámbito de trabajo" className="border-b bg-card px-4 py-2 lg:px-8">
    <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
      <label className="min-w-0 flex-1 text-xs text-muted-foreground sm:max-w-xs"><span className="mb-1 flex items-center gap-1"><Building2 className="size-3.5" />Empresa</span><select className={campo} value={ambito?.empresa?.id ?? ''} disabled={!ambito?.empresas.length} onChange={e => cambiar(e.target.value, '')}>
        {!ambito?.empresa && <option value="" disabled>{ambito?.empresas.length ? 'Selecciona una empresa' : 'Sin empresa'}</option>}{ambito?.empresas.map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}
      </select></label>
      <label className="min-w-0 flex-1 text-xs text-muted-foreground sm:max-w-xs"><span className="mb-1 flex items-center gap-1"><MapPin className="size-3.5" />Establecimiento</span><select className={campo} value={ambito?.sedeNoDisponible ? 'no-disponible' : ambito?.establecimiento?.id ?? ''} disabled={!ambito?.empresa || (!ambito.establecimientos.length && !ambito.sedeNoDisponible)} onChange={e => cambiar(ambito?.empresa?.id ?? '', e.target.value)}>
        {ambito?.sedeNoDisponible && <option value="no-disponible" disabled>Establecimiento no disponible</option>}
        <option value="">{ambito?.establecimientos.length ? 'Todos los establecimientos' : 'Sin establecimientos'}</option>{ambito?.establecimientos.map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}
      </select></label>
      <Link to="/empresas" className="rounded-xl bg-primary/10 px-3 py-2 text-sm font-semibold text-primary hover:underline">Gestionar</Link>
    </div>
  </section>;
}
