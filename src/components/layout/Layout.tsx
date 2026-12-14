'use client';

import { Fragment, ReactNode, useState, useEffect, useCallback } from 'react';
import { Outlet, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Building2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SelectorOrganizacion, type Ambito } from '@/components/SelectorOrganizacion';
import { leerAmbito, guardarAmbito } from '@/lib/services/empresaHelper';
import { CAMBIO_ORGANIZACION } from '@/lib/services/organizacionService';
import { dashboardService } from '@/lib/services/dashboardService';
import { obtenerEstadoLicencia, DIAS_PRUEBA } from '@/lib/services/licenciaService';
import { VERSION_APP } from '@/lib/version';
import { BuscadorGlobal } from '@/components/BuscadorGlobal';
import {
  LayoutDashboard,
  Truck,
  Package,
  Box,
  AlertTriangle,
  Database,
  History,
  Menu,
  X,
  ChevronLeft,
  ClipboardCheck,
  ArrowRightLeft,
  Link2,
  ShieldAlert,
  ScanBarcode,
  Tag,
  FolderOpen,
  FileBarChart,
  FlaskConical,
  BookOpen,
  Salad,
  ChefHat,
  ReceiptText,
  ClipboardListIcon,
  FileTextIcon,
  CalendarDays,
  CreditCard
} from '@/components/ui/icons';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { LectorCodigo } from '@/components/LectorCodigo';

interface NavItem {
  path: string;
  label: string;
  icon: React.ReactNode;
  badge?: number;
  /** Clave única cuando dos entradas comparten ruta (p. ej. recetas y escandallos). */
  clave?: string;
  /** Parámetro de consulta que distingue la entrada (p. ej. ?seccion=escandallo). */
  seccion?: string;
}

interface NavSeccion {
  titulo: string;
  items: NavItem[];
}

/** Menú lateral organizado por secciones (módulo 18). */
const navSecciones: NavSeccion[] = [
  {
    titulo: 'Operaciones',
    items: [
      { path: '/', label: 'Panel', icon: <LayoutDashboard className="h-5 w-5" /> },
      { path: '/entradas', label: 'Entradas de mercancías', icon: <ClipboardCheck className="h-5 w-5" /> },
      { path: '/movimientos', label: 'Movimientos de almacén', icon: <ArrowRightLeft className="h-5 w-5" /> },
      { path: '/ventas', label: 'Ventas', icon: <CreditCard className="h-5 w-5" /> },
    ],
  },
  {
    titulo: 'Inventario',
    items: [
      { path: '/lotes', label: 'Lotes', icon: <Box className="h-5 w-5" /> },
      { path: '/materias-primas', label: 'Materias Primas', icon: <Package className="h-5 w-5" /> },
      { path: '/proveedores', label: 'Proveedores', icon: <Truck className="h-5 w-5" /> },
      { path: '/etiquetas', label: 'Etiquetas y códigos QR', icon: <Tag className="h-5 w-5" /> },
    ],
  },
  {
    titulo: 'Sanidad y trazabilidad',
    items: [
      { path: '/trazabilidad', label: 'Trazabilidad sanitaria', icon: <Link2 className="h-5 w-5" /> },
      { path: '/nutricion', label: 'Valoración nutricional', icon: <Salad className="h-5 w-5" /> },
      { path: '/recetas', label: 'Recetas maestras', icon: <ChefHat className="h-5 w-5" />, clave: 'recetas' },
      { path: '/recetas?seccion=escandallo', label: 'Escandallos económicos', icon: <ReceiptText className="h-5 w-5" />, clave: 'escandallos', seccion: 'escandallo' },
      { path: '/ordenes', label: 'Órdenes de elaboración', icon: <ClipboardListIcon className="h-5 w-5" /> },
      { path: '/fichas-tecnicas', label: 'Fichas técnicas', icon: <FileTextIcon className="h-5 w-5" /> },
      { path: '/etiquetado', label: 'Etiquetado alimentario', icon: <Tag className="h-5 w-5" /> },
      { path: '/menus', label: 'Menús de colectividades', icon: <CalendarDays className="h-5 w-5" /> },
      { path: '/alergenos', label: 'Control de alérgenos', icon: <ShieldAlert className="h-5 w-5" /> },
      { path: '/alertas', label: 'Alertas', icon: <AlertTriangle className="h-5 w-5" /> },
      { path: '/documentos', label: 'Gestión documental', icon: <FolderOpen className="h-5 w-5" /> },
    ],
  },
  {
    titulo: 'Administración',
    items: [
      { path: '/informes', label: 'Informes y exportaciones', icon: <FileBarChart className="h-5 w-5" /> },
      { path: '/empresas', label: 'Empresas y establecimientos', icon: <Building2 className="h-5 w-5" /> },
      { path: '/seguridad', label: 'Seguridad y copias de respaldo', icon: <Database className="h-5 w-5" /> },
      { path: '/auditoria', label: 'Registro de auditoría', icon: <History className="h-5 w-5" /> },
      { path: '/pruebas', label: 'Pruebas y validaciones', icon: <FlaskConical className="h-5 w-5" /> },
      { path: '/migracion', label: 'Migración', icon: <Database className="h-5 w-5" /> },
      { path: '/ayuda', label: 'Manual de usuario', icon: <BookOpen className="h-5 w-5" /> },
      { path: '/dossier', label: 'Dossier del programa', icon: <FileTextIcon className="h-5 w-5" /> },
    ],
  },
];

const navItems: NavItem[] = navSecciones.flatMap(s => s.items);

export function Layout({ children }: { children?: ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const [ambito, setAmbito] = useState<Ambito>();
  const [errorAmbito, setErrorAmbito] = useState(false);
  const [lectorAbierto, setLectorAbierto] = useState(false);
  const [alertasCount, setAlertasCount] = useState(0);
  const [licencia, setLicencia] = useState(() => obtenerEstadoLicencia());

  useEffect(() => {
    setLicencia(obtenerEstadoLicencia());
  }, [location.pathname]);

  useEffect(() => {
    const refrescar = () => setLicencia(obtenerEstadoLicencia());
    window.addEventListener('sarega-licencia-cambio', refrescar);
    window.addEventListener('focus', refrescar);
    return () => {
      window.removeEventListener('sarega-licencia-cambio', refrescar);
      window.removeEventListener('focus', refrescar);
    };
  }, []);

  const cargarAlertas = useCallback(async () => {
    try {
      const datos = await dashboardService.getStats();
      setAlertasCount(datos.alertas.length);
    } catch {
      setAlertasCount(0);
    }
  }, []);

  useEffect(() => {
    void cargarAlertas();
  }, [cargarAlertas, location.pathname]);
  useEffect(() => {
    let revision = 0;
    function actualizar() {
      const token = ++revision;
      void leerAmbito().then(valor => { if (token === revision) { setAmbito(valor); setErrorAmbito(false); } }).catch(() => { if (token === revision) setErrorAmbito(true); });
    }
    actualizar();
    window.addEventListener(CAMBIO_ORGANIZACION, actualizar);
    return () => { revision++; window.removeEventListener(CAMBIO_ORGANIZACION, actualizar); };
  }, [location.pathname]);

  function cambiarAmbito(empresaId: string, sedeId: string) {
    if (!ambito?.empresas.some(e => e.id === empresaId) || (sedeId && (ambito.empresa?.id !== empresaId || !ambito.establecimientos.some(s => s.id === sedeId)))) return;
    guardarAmbito(empresaId, sedeId);
    setAmbito(undefined);
    if (location.search) navigate({ pathname: location.pathname }, { replace: true });
    window.dispatchEvent(new Event(CAMBIO_ORGANIZACION));
  }

  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth < 1024);
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  // Close sidebar on navigation on mobile
  useEffect(() => {
    if (isMobile) setSidebarOpen(false);
  }, [location, isMobile]);

  return (
    <div className="min-h-screen bg-background flex">
      {/* Mobile sidebar overlay */}
      {isMobile && sidebarOpen && (
        <div 
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside
        className={cn(
          'fixed top-0 left-0 lg:sticky lg:top-0 z-50 h-full lg:h-screen w-64 shrink-0 bg-card border-r border-border transition-transform duration-300 ease-in-out flex flex-col',
          isMobile && !sidebarOpen ? '-translate-x-full lg:translate-x-0' : 'translate-x-0'
        )}
      >
        {/* Logo/Header */}
        <div className="flex min-h-16 items-center justify-between px-4 py-2 border-b border-border">
          <NavLink to="/" className="flex items-center gap-2 min-w-0" onClick={() => setSidebarOpen(false)} title="SAREGA STOCKS Y CADUCIDADES">
            <LogoIcon className="h-9 w-9 shrink-0 text-primary" />
            <span className="flex flex-col leading-tight min-w-0">
              <span className="font-bold text-lg tracking-wide text-foreground">SAREGA</span>
              <span className="text-[10px] font-semibold tracking-widest text-muted-foreground whitespace-nowrap">STOCKS Y CADUCIDADES</span>
            </span>
          </NavLink>
          {isMobile && (
            <button
              onClick={() => setSidebarOpen(false)}
              className="p-2 rounded-lg hover:bg-accent text-muted-foreground"
              aria-label="Cerrar menú"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Navigation */}
        <nav className="flex-1 p-3 space-y-4 overflow-y-auto" role="navigation" aria-label="Navegación principal">
          {navSecciones.map(seccion => (
            <div key={seccion.titulo}>
              <p className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
                {seccion.titulo}
              </p>
              <div className="space-y-1">
                {seccion.items.map(item => {
                  const badge = item.path === '/alertas' ? alertasCount : item.badge;
                  const rutaBase = item.path.split('?')[0];
                  const activo = item.seccion
                    ? location.pathname === rutaBase && new URLSearchParams(location.search).get('seccion') === item.seccion
                    : location.pathname === rutaBase && !(rutaBase === '/recetas' && new URLSearchParams(location.search).get('seccion') === 'escandallo');
                  return (
                    <NavLink
                      key={item.clave ?? item.path}
                      to={item.path}
                      onClick={() => setSidebarOpen(false)}
                      aria-current={activo ? 'page' : undefined}
                      className={cn(
                        'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors',
                        activo
                          ? 'bg-primary text-primary-foreground shadow-sm'
                          : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                      )}
                    >
                      <span className="flex-shrink-0">{item.icon}</span>
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      {badge && badge > 0 && (
                        <span
                          className="ml-auto shrink-0 rounded-full bg-red-600 px-2 py-0.5 text-xs font-semibold text-white"
                          aria-label={`${badge} alertas vigentes`}
                        >
                          {badge}
                        </span>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Footer info */}
        <div className="space-y-2 p-3 border-t border-border">
          <Button className="w-full rounded-xl" onClick={() => setLectorAbierto(true)}>
            <ScanBarcode className="mr-2 h-5 w-5" />Escanear código
          </Button>
          {licencia.tipo === 'prueba' && (
            <p
              role="status"
              className={cn(
                'rounded-xl border px-3 py-2 text-center text-xs font-medium',
                licencia.diasRestantes <= 2
                  ? 'border-destructive/40 bg-destructive/10 text-destructive'
                  : 'border-amber-300 bg-amber-50 text-amber-900'
              )}
            >
              Periodo de prueba: {licencia.diasRestantes} de {DIAS_PRUEBA} días restantes
            </p>
          )}
          {licencia.tipo === 'activada' && (
            <p role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-center text-xs font-medium text-emerald-900">
              Licencia activada
            </p>
          )}
          <p className="text-xs text-muted-foreground text-center">
            SAREGA STOCKS Y CADUCIDADES · v{VERSION_APP}
          </p>
        </div>
      </aside>

      {/* Main content */}
      <main className="flex-1 lg:ml-0 min-w-0 flex flex-col">
        {/* Mobile top bar */}
        <header className="lg:hidden h-16 bg-card border-b border-border flex items-center justify-between px-4 sticky top-0 z-30">
          <button
            onClick={() => setSidebarOpen(true)}
            className="p-2 rounded-lg hover:bg-accent text-foreground"
            aria-label="Abrir menú"
            aria-expanded={sidebarOpen}
          >
            <Menu className="h-6 w-6" />
          </button>
          <span className="flex items-center gap-2 min-w-0">
            <LogoIcon className="h-8 w-8 shrink-0 text-primary" />
            <span className="flex flex-col leading-tight">
              <span className="font-bold text-base tracking-wide text-foreground">SAREGA</span>
              <span className="text-[9px] font-semibold tracking-widest text-muted-foreground whitespace-nowrap">STOCKS Y CADUCIDADES</span>
            </span>
          </span>
          <button
            onClick={() => setLectorAbierto(true)}
            className="p-2 rounded-lg hover:bg-accent text-foreground"
            aria-label="Escanear código"
          >
            <ScanBarcode className="h-6 w-6" />
          </button>
        </header>
        <div className="border-b bg-card px-4 py-2.5 lg:hidden">
          <BuscadorGlobal />
        </div>

        <div className="hidden border-b bg-card px-4 py-2.5 lg:block">
          <div className="flex items-center justify-end">
            <BuscadorGlobal />
          </div>
        </div>
        <SelectorOrganizacion ambito={errorAmbito ? undefined : ambito} cambiar={cambiarAmbito} />
        <div id="contenido-principal" className="flex-1 p-4 md:p-6 lg:p-8 pb-24 lg:pb-8">
          {errorAmbito && <p role="alert" className="mb-4 text-sm text-destructive">No se pudo consultar la organización local.</p>}
          {ambito?.sedeNoDisponible && !errorAmbito && <p role="status" className="mb-4 rounded-xl border bg-card p-3 text-sm">El establecimiento seleccionado ya no está disponible. Elige otro establecimiento o selecciona «Todos los establecimientos» para consultar el inventario.</p>}
          {(ambito && !errorAmbito) || ['/seguridad', '/migracion'].includes(location.pathname) ? <Fragment key={JSON.stringify([ambito?.empresa?.id, ambito?.establecimiento?.id, ambito?.sedeNoDisponible])}>{children ?? <Outlet />}</Fragment> : !errorAmbito && <p role="status" className="text-sm text-muted-foreground">Cargando ámbito de trabajo…</p>}
        </div>
      </main>

      {/* Lector de códigos (cámara, escáner USB y búsqueda manual) */}
      <Dialog open={lectorAbierto} onOpenChange={setLectorAbierto}>
        {lectorAbierto && (
          <DialogContent className="max-h-[92dvh] w-[calc(100%-1rem)] max-w-lg overflow-y-auto rounded-2xl p-4 sm:p-6">
            <DialogHeader>
              <DialogTitle>Escanear código</DialogTitle>
              <DialogDescription>Lee el QR de una etiqueta con la cámara, usa el escáner USB o busca el código manualmente. Se abrirá la ficha correspondiente.</DialogDescription>
            </DialogHeader>
            <LectorCodigo onEncontrado={resultado => { setLectorAbierto(false); navigate(resultado.ruta); }} />
          </DialogContent>
        )}
      </Dialog>

      {/* Mobile bottom navigation */}
      {isMobile && (
        <nav 
          className="lg:hidden fixed bottom-0 left-0 right-0 z-50 bg-card border-t border-border safe-area-bottom"
          role="navigation"
          aria-label="Navegación inferior"
        >
          <div className="grid grid-cols-5">
            {navItems.slice(0, 5).map((item) => (
              <NavLink
                key={item.clave ?? item.path}
                to={item.path}
                className={({ isActive }) => cn(
                  'flex flex-col items-center justify-center gap-1 px-2 py-2.5 transition-colors',
                  isActive
                    ? 'text-primary'
                    : 'text-muted-foreground'
                )}
                aria-current={location.pathname === item.path ? 'page' : undefined}
              >
                <span className="relative">{item.icon}</span>
                <span className="text-xs font-medium">{item.label}</span>
              </NavLink>
            ))}
          </div>
        </nav>
      )}
    </div>
  );
}

// Simple logo icon component
function LogoIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="currentColor"/>
      <path d="M10 16L14 20L22 12" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
      <circle cx="16" cy="16" r="8" stroke="white" strokeWidth="1.5"/>
    </svg>
  );
}