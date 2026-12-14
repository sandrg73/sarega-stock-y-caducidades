import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Calendar, ClipboardList, CreditCard, FileText, Plus, Search, Trash2, User, Users,
  CheckCircle2, X, AlertTriangle, Truck, Send, RefreshCw, Banknote, BarChart3, Link2, ChefHat, Package,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { useToast } from '@/components/ui/use-toast';
import { ConfirmacionDialog, type SolicitudConfirmacion } from '@/components/ConfirmacionDialog';
import { AyudaContextual } from '@/components/AyudaContextual';
import { ventaService, formatoMoneda, formatoNumero } from '@/lib/services/ventaService';
import type { Cliente, PedidoVenta, AlbaranVenta, FacturaVenta } from '@/lib/services/ventaService';
import { trazabilidadService } from '@/lib/services/trazabilidadService';
import type { CascadaVenta } from '@/lib/services/trazabilidadService';
import type { ProductoTerminado } from '@/db/schema';
import { ambitoInventario } from '@/lib/services/empresaHelper';

const numero = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 });
const fechaES = (iso?: string) => iso ? new Date(iso).toLocaleDateString('es-ES') : '—';
const fechaHoraES = (iso?: string) => iso ? new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

const colorEstadoPedido: Record<string, string> = {
  borrador: 'bg-gray-100 text-gray-800',
  confirmado: 'bg-blue-100 text-blue-800',
  enviado: 'bg-indigo-100 text-indigo-800',
  facturado: 'bg-emerald-100 text-emerald-800',
  cancelado: 'bg-red-100 text-red-800',
};

const colorEstadoAlbaran: Record<string, string> = {
  borrador: 'bg-gray-100 text-gray-800',
  emitido: 'bg-blue-100 text-blue-800',
  entregado: 'bg-emerald-100 text-emerald-800',
  cancelado: 'bg-red-100 text-red-800',
};

const colorEstadoFactura: Record<string, string> = {
  borrador: 'bg-gray-100 text-gray-800',
  emitida: 'bg-blue-100 text-blue-800',
  pagada: 'bg-emerald-100 text-emerald-800',
  vencida: 'bg-red-100 text-red-800',
  cancelada: 'bg-orange-100 text-orange-800',
  anulada: 'bg-gray-100 text-gray-800',
};

export default function Ventas() {
  const [searchParams] = useSearchParams();
  const pestañaInicial = searchParams.get('pestaña') ?? 'resumen';
  const [pestañaActiva, setPestañaActiva] = useState(pestañaInicial);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const { toast } = useToast();

  // Datos compartidos
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [pedidos, setPedidos] = useState<PedidoVenta[]>([]);
  const [albaranes, setAlbaranes] = useState<AlbaranVenta[]>([]);
  const [facturas, setFacturas] = useState<FacturaVenta[]>([]);
  const [productosTerminados, setProductosTerminados] = useState<ProductoTerminado[]>([]);

  // Modales / formularios
  const [clienteModal, setClienteModal] = useState(false);
  const [clienteEditando, setClienteEditando] = useState<Cliente | null>(null);
  const [pedidoModal, setPedidoModal] = useState(false);
  const [pedidoEditando, setPedidoEditando] = useState<PedidoVenta | null>(null);
  const [albaranModal, setAlbaranModal] = useState(false);
  const [albaranDesdePedido, setAlbaranDesdePedido] = useState<PedidoVenta | null>(null);
  const [facturaModal, setFacturaModal] = useState(false);
  const [facturaDesdeAlbaran, setFacturaDesdeAlbaran] = useState<AlbaranVenta | null>(null);

  // Acciones de confirmación
  const [confirmacion, setConfirmacion] = useState<SolicitudConfirmacion | null>(null);
  const [accionConfirmacion, setAccionConfirmacion] = useState<((texto: string) => Promise<void>) | null>(null);

  // Trazabilidad en cascada desde el documento de venta
  const [cascada, setCascada] = useState<CascadaVenta | null>(null);
  const [cascadaCargando, setCascadaCargando] = useState(false);

  const verTrazabilidad = useCallback(async (tipo: 'factura' | 'albaran' | 'pedido', id: string) => {
    setCascadaCargando(true);
    try {
      setCascada(await trazabilidadService.cascadaDesdeVenta(tipo, id));
    } catch (err) {
      toast({ title: 'No se pudo cargar la trazabilidad', description: err instanceof Error ? err.message : undefined, variant: 'destructive' });
    } finally { setCascadaCargando(false); }
  }, [toast]);

  const cargar = useCallback(async () => {
    setCargando(true); setError('');
    try {
      const [c, p, a, f, ambito] = await Promise.all([
        ventaService.listarClientes(),
        ventaService.listarPedidos(),
        ventaService.listarAlbaranes(),
        ventaService.listarFacturas(),
        ambitoInventario(),
      ]);
      setClientes(c); setPedidos(p); setAlbaranes(a); setFacturas(f);
      // Cargar productos terminados disponibles para ventas
      const db = await (await import('@/db/connection')).getDB();
      const todos = await db.getAllFromIndex('productosTerminados', 'by-empresa', ambito.empresa?.id ?? '');
      setProductosTerminados(todos.filter(pt => !pt.deletedAt && pt.estado === 'disponible' && pt.cantidadActual > 0));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar los datos de ventas.');
    } finally { setCargando(false); }
  }, []);

  useEffect(() => { void cargar(); }, [cargar]);

  // Refrescar al cambiar pestaña desde URL
  useEffect(() => {
    const id = searchParams.get('pestaña');
    if (id && ['resumen', 'clientes', 'pedidos', 'albaranes', 'facturas'].includes(id)) setPestañaActiva(id);
  }, [searchParams]);

  const resumen = useMemo(() => {
    const facturacionTotal = facturas
      .filter(f => f.estado === 'emitida' || f.estado === 'pagada')
      .reduce((s, f) => s + f.total, 0);
    return {
      totalClientes: clientes.length,
      totalPedidos: pedidos.length,
      pedidosBorrador: pedidos.filter(p => p.estado === 'borrador').length,
      pedidosConfirmados: pedidos.filter(p => p.estado === 'confirmado' || p.estado === 'enviado').length,
      totalAlbaranes: albaranes.length,
      albaranesPendientes: albaranes.filter(a => a.estado === 'emitido').length,
      totalFacturas: facturas.length,
      facturasPendientes: facturas.filter(f => f.estado === 'emitida').length,
      facturacionTotal,
    };
  }, [clientes, pedidos, albaranes, facturas]);

  function pedirConfirmacion(solicitud: SolicitudConfirmacion, accion: (texto: string) => Promise<void>) {
    setConfirmacion(solicitud);
    setAccionConfirmacion(() => accion);
  }

  /* ========================================================================
     CLIENTES
     ======================================================================== */

  async function crearCliente(datos: { nombre: string; razonSocial?: string; cif?: string; direccion?: string; localidad?: string; codigoPostal?: string; provincia?: string; telefono?: string; email?: string; contacto?: string; notas?: string; estado?: 'activo' | 'inactivo' }) {
    try {
      await ventaService.crearCliente(datos, 'Usuario');
      toast({ title: 'Cliente creado' });
      setClienteModal(false);
      await cargar();
    } catch (err) {
      toast({ title: 'No se pudo crear el cliente', description: err instanceof Error ? err.message : undefined, variant: 'destructive' });
    }
  }

  async function actualizarCliente(id: string, datos: Partial<Cliente>) {
    try {
      await ventaService.actualizarCliente(id, datos, 'Usuario');
      toast({ title: 'Cliente actualizado' });
      setClienteEditando(null);
      await cargar();
    } catch (err) {
      toast({ title: 'No se pudo actualizar el cliente', description: err instanceof Error ? err.message : undefined, variant: 'destructive' });
    }
  }

  async function eliminarCliente(id: string, nombre: string) {
    pedirConfirmacion({
      titulo: `Eliminar cliente «${nombre}»`,
      descripcion: 'El cliente se marcará como eliminado y no aparecerá en los listados de ventas.',
      textoConfirmar: 'Eliminar cliente',
      etiquetaCampo: 'Motivo',
      obligatorio: false,
      destructivo: true,
    }, async () => {
      try {
        await ventaService.eliminarCliente(id, 'Usuario');
        toast({ title: 'Cliente eliminado' });
        await cargar();
      } catch (err) {
        toast({ title: 'No se pudo eliminar el cliente', description: err instanceof Error ? err.message : undefined, variant: 'destructive' });
      }
    });
  }

  /* ========================================================================
     PEDIDOS
     ======================================================================== */

  async function crearPedido(datos: {
    establecimientoId: string; clienteId: string; fechaPedido: string; fechaEntregaPrevista?: string;
    lineas: { productoTerminadoId: string; elaboracionId?: string; nombreProducto: string; loteProducto?: string; cantidad: number; unidad: string; precioUnitario: number; iva: number; descuento: number }[];
    notas?: string; responsable: string;
  }) {
    try {
      await ventaService.crearPedido(datos);
      toast({ title: 'Pedido creado' });
      setPedidoModal(false);
      await cargar();
    } catch (err) {
      toast({ title: 'No se pudo crear el pedido', description: err instanceof Error ? err.message : undefined, variant: 'destructive' });
    }
  }

  async function confirmarPedido(id: string) {
    try {
      await ventaService.confirmarPedido(id, 'Usuario');
      toast({ title: 'Pedido confirmado' });
      await cargar();
    } catch (err) {
      toast({ title: 'No se pudo confirmar el pedido', description: err instanceof Error ? err.message : undefined, variant: 'destructive' });
    }
  }

  async function cancelarPedido(id: string, motivo: string) {
    try {
      await ventaService.cancelarPedido(id, motivo, 'Usuario');
      toast({ title: 'Pedido cancelado' });
      await cargar();
    } catch (err) {
      toast({ title: 'No se pudo cancelar el pedido', description: err instanceof Error ? err.message : undefined, variant: 'destructive' });
    }
  }

  /* ========================================================================
     ALBARANES
     ======================================================================== */

  async function crearAlbaran(datos: {
    establecimientoId: string; pedidoId?: string; clienteId: string; fecha: string;
    lineas: { productoTerminadoId: string; elaboracionId?: string; nombreProducto: string; loteProducto: string; cantidad: number; unidad: string }[];
    notas?: string; responsable: string;
  }) {
    try {
      await ventaService.crearAlbaran(datos);
      toast({ title: 'Albarán creado' });
      setAlbaranModal(false);
      setAlbaranDesdePedido(null);
      await cargar();
    } catch (err) {
      toast({ title: 'No se pudo crear el albarán', description: err instanceof Error ? err.message : undefined, variant: 'destructive' });
    }
  }

  async function entregarAlbaran(id: string) {
    try {
      await ventaService.entregarAlbaran(id, 'Usuario');
      toast({ title: 'Albarán entregado' });
      await cargar();
    } catch (err) {
      toast({ title: 'No se pudo entregar el albarán', description: err instanceof Error ? err.message : undefined, variant: 'destructive' });
    }
  }

  async function cancelarAlbaran(id: string, motivo: string) {
    try {
      await ventaService.cancelarAlbaran(id, motivo, 'Usuario');
      toast({ title: 'Albarán cancelado' });
      await cargar();
    } catch (err) {
      toast({ title: 'No se pudo cancelar el albarán', description: err instanceof Error ? err.message : undefined, variant: 'destructive' });
    }
  }

  /* ========================================================================
     FACTURAS
     ======================================================================== */

  async function crearFactura(datos: {
    establecimientoId: string; albaranId?: string; pedidoId?: string; clienteId: string;
    fecha: string; fechaVencimiento?: string; serie?: string;
    lineas: { productoTerminadoId?: string; elaboracionId?: string; loteProducto?: string; albaranLineaId?: string; nombreProducto: string; cantidad: number; unidad: string; precioUnitario: number; iva: number; descuento: number }[];
    notas?: string; responsable: string;
  }) {
    try {
      await ventaService.crearFactura(datos);
      toast({ title: 'Factura creada' });
      setFacturaModal(false);
      setFacturaDesdeAlbaran(null);
      await cargar();
    } catch (err) {
      toast({ title: 'No se pudo crear la factura', description: err instanceof Error ? err.message : undefined, variant: 'destructive' });
    }
  }

  async function pagarFactura(id: string) {
    try {
      await ventaService.pagarFactura(id, 'Usuario');
      toast({ title: 'Factura pagada' });
      await cargar();
    } catch (err) {
      toast({ title: 'No se pudo pagar la factura', description: err instanceof Error ? err.message : undefined, variant: 'destructive' });
    }
  }

  async function anularFactura(id: string, motivo: string) {
    try {
      await ventaService.anularFactura(id, motivo, 'Usuario');
      toast({ title: 'Factura anulada' });
      await cargar();
    } catch (err) {
      toast({ title: 'No se pudo anular la factura', description: err instanceof Error ? err.message : undefined, variant: 'destructive' });
    }
  }

  /* ========================================================================
     RENDER
     ======================================================================== */

  if (cargando) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="rounded-full border-4 border-primary border-t-transparent animate-spin h-10 w-10" />
          <p className="text-sm text-muted-foreground">Cargando ventas…</p>
        </div>
      </div>
    );
  }

  if (error) {
    return <p className="p-4 rounded-xl bg-red-50 text-sm text-red-800">{error}</p>;
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <header className="flex flex-col gap-4 rounded-2xl border bg-card p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex items-start gap-3">
          <span className="rounded-xl bg-primary/10 p-2.5 text-primary"><Users className="size-6" aria-hidden="true" /></span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Ventas</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Gestión completa de clientes, pedidos, albaranes de entrega y facturas de venta, con descuento automático de stock de productos terminados.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <AyudaContextual titulo="Módulo de ventas" ruta="/ayuda" ancla="ventas">
            <p>Crea clientes, genera pedidos de venta, emite albaranes que descuentan el stock de productos terminados y factura las entregas.</p>
          </AyudaContextual>
          <Button className="rounded-xl" onClick={() => setPestañaActiva('clientes')}>
            <Plus className="mr-2 size-4" />Nuevo cliente
          </Button>
          <Button className="rounded-xl" onClick={() => setPestañaActiva('pedidos')}>
            <ClipboardList className="mr-2 size-4" />Nuevo pedido
          </Button>
        </div>
      </header>

      {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}

      {/* Tarjetas de resumen */}
      <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
        <Card className="rounded-2xl p-4">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Clientes</CardTitle>
            <User className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{resumen.totalClientes}</div>
            <p className="text-xs text-muted-foreground">Clientes activos</p>
          </CardContent>
        </Card>
        <Card className="rounded-2xl p-4">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Pedidos</CardTitle>
            <ClipboardList className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{resumen.totalPedidos}</div>
            <p className="text-xs text-muted-foreground">{resumen.pedidosBorrador} borrador · {resumen.pedidosConfirmados} activos</p>
          </CardContent>
        </Card>
        <Card className="rounded-2xl p-4">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Albaranes</CardTitle>
            <Truck className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{resumen.totalAlbaranes}</div>
            <p className="text-xs text-muted-foreground">{resumen.albaranesPendientes} pendientes de entrega</p>
          </CardContent>
        </Card>
        <Card className="rounded-2xl p-4">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Facturas</CardTitle>
            <FileText className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{resumen.totalFacturas}</div>
            <p className="text-xs text-muted-foreground">{resumen.facturasPendientes} pendientes de cobro</p>
          </CardContent>
        </Card>
        <Card className="rounded-2xl p-4 bg-primary text-primary-foreground">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Facturación</CardTitle>
            <Banknote className="h-4 w-4 text-primary-foreground" aria-hidden="true" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatoMoneda.format(resumen.facturacionTotal)}</div>
            <p className="text-xs text-primary-foreground/70">Facturas emitidas y pagadas</p>
          </CardContent>
        </Card>
      </div>

      {/* Pestañas */}
      <Tabs value={pestañaActiva} onValueChange={setPestañaActiva} className="w-full">
        <TabsList className="w-full">
          <TabsTrigger value="resumen" className="w-full">
            <BarChart3 className="mr-2 size-4" />Resumen
          </TabsTrigger>
          <TabsTrigger value="clientes" className="w-full">
            <Users className="mr-2 size-4" />Clientes
          </TabsTrigger>
          <TabsTrigger value="pedidos" className="w-full">
            <ClipboardList className="mr-2 size-4" />Pedidos
          </TabsTrigger>
          <TabsTrigger value="albaranes" className="w-full">
            <Truck className="mr-2 size-4" />Albaranes
          </TabsTrigger>
          <TabsTrigger value="facturas" className="w-full">
            <CreditCard className="mr-2 size-4" />Facturas
          </TabsTrigger>
        </TabsList>

        {/* Resumen */}
        <TabsContent value="resumen" className="mt-4 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="rounded-2xl p-4">
              <CardHeader>
                <CardTitle className="text-sm font-medium">Pedidos por estado</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2 text-sm">
                  {([['borrador', 'Borrador'], ['confirmado', 'Confirmado'], ['enviado', 'Enviado'], ['facturado', 'Facturado'], ['cancelado', 'Cancelado']] as const).map(([estado, label]) => {
                    const count = pedidos.filter(p => p.estado === estado).length;
                    return (
                      <li key={estado} className="flex justify-between">
                        <span>{label}</span>
                        <Badge variant={estado === 'cancelado' ? 'destructive' : 'secondary'}>{count}</Badge>
                      </li>
                    );
                  })}
                </ul>
              </CardContent>
            </Card>
            <Card className="rounded-2xl p-4">
              <CardHeader>
                <CardTitle className="text-sm font-medium">Albaranes por estado</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2 text-sm">
                  {([['emitido', 'Pendiente de entrega'], ['entregado', 'Entregado'], ['cancelado', 'Cancelado']] as const).map(([estado, label]) => {
                    const count = albaranes.filter(a => a.estado === estado).length;
                    return (
                      <li key={estado} className="flex justify-between">
                        <span>{label}</span>
                        <Badge variant={estado === 'emitido' ? 'warning' : 'secondary'}>{count}</Badge>
                      </li>
                    );
                  })}
                </ul>
              </CardContent>
            </Card>
            <Card className="rounded-2xl p-4">
              <CardHeader>
                <CardTitle className="text-sm font-medium">Facturas por estado</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2 text-sm">
                  {([['emitida', 'Pendiente de cobro'], ['pagada', 'Pagada'], ['vencida', 'Vencida'], ['anulada', 'Anulada']] as const).map(([estado, label]) => {
                    const count = facturas.filter(f => f.estado === estado).length;
                    return (
                      <li key={estado} className="flex justify-between">
                        <span>{label}</span>
                        <Badge variant={estado === 'emitida' ? 'warning' : estado === 'pagada' ? 'success' : 'secondary'}>{count}</Badge>
                      </li>
                    );
                  })}
                </ul>
              </CardContent>
            </Card>
            <Card className="rounded-2xl p-4">
              <CardHeader>
                <CardTitle className="text-sm font-medium">Últimos pedidos</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2 text-sm">
                  {pedidos.slice(0, 5).map(p => (
                    <li key={p.id} className="flex justify-between items-start">
                      <div>
                        <p className="font-medium">{p.numero}</p>
                        <p className="text-xs text-muted-foreground">{p.clienteNombre}</p>
                      </div>
                      <Badge className={colorEstadoPedido[p.estado] + ' border-0'}>{p.estado}</Badge>
                    </li>
                  ))}
                  {pedidos.length === 0 && <p className="text-xs text-muted-foreground">Sin pedidos.</p>}
                </ul>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* Clientes */}
        <TabsContent value="clientes" className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" aria-hidden="true" />
              <Input className="rounded-xl pl-9" placeholder="Buscar cliente…" />
            </div>
            <Button className="rounded-xl" onClick={() => { setClienteEditando(null); setClienteModal(true); }}>
              <Plus className="mr-2 size-4" />Nuevo cliente
            </Button>
          </div>

          <Card className="overflow-hidden rounded-2xl">
            <CardContent className="p-0">
              {!clientes.length ? (
                <p className="p-10 text-center text-sm text-muted-foreground">No hay clientes registrados. Crea el primero.</p>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Cliente</TableHead>
                        <TableHead className="text-left">CIF / NIF</TableHead>
                        <TableHead className="text-left">Email</TableHead>
                        <TableHead className="text-left">Teléfono</TableHead>
                        <TableHead className="text-center">Estado</TableHead>
                        <TableHead className="text-right">Acciones</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {clientes.map(c => (
                        <TableRow key={c.id}>
                          <TableCell>
                            <div className="font-medium">{c.nombre}</div>
                            {c.razonSocial && <p className="text-xs text-muted-foreground">{c.razonSocial}</p>}
                          </TableCell>
                          <TableCell className="text-left">{c.cif ?? '—'}</TableCell>
                          <TableCell className="text-left">{c.email ?? '—'}</TableCell>
                          <TableCell className="text-left">{c.telefono ?? '—'}</TableCell>
                          <TableCell className="text-center">
                            <Badge className={c.estado === 'activo' ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-800'} border-0>
                              {c.estado === 'activo' ? 'Activo' : 'Inactivo'}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <Button size="sm" variant="outline" className="rounded-lg" onClick={() => { setClienteEditando(c); setClienteModal(true); }}>
                              <Users className="mr-1 size-3.5" />Editar
                            </Button>
                            <Button size="sm" variant="outline" className="rounded-lg text-red-700" onClick={() => void eliminarCliente(c.id, c.nombre)}>
                              <Trash2 className="mr-1 size-3.5" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Pedidos */}
        <TabsContent value="pedidos" className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" aria-hidden="true" />
              <Input className="rounded-xl pl-9" placeholder="Buscar pedido…" />
            </div>
            <Button className="rounded-xl" onClick={() => { setPedidoEditando(null); setPedidoModal(true); }}>
              <Plus className="mr-2 size-4" />Nuevo pedido
            </Button>
          </div>

          {!pedidos.length ? (
            <p className="p-10 text-center text-sm text-muted-foreground">No hay pedidos de venta. Crea el primero.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Pedido</TableHead>
                    <TableHead className="text-left">Cliente</TableHead>
                    <TableHead className="text-left">Fecha</TableHead>
                    <TableHead className="text-center">Estado</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead className="text-right">Acciones</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pedidos.map(p => {
                    const total = p.lineas.reduce((s, l) => s + l.cantidad * l.precioUnitario * (1 - l.descuento / 100), 0);
                    return (
                      <TableRow key={p.id}>
                        <TableCell>
                          <div className="font-medium">{p.numero}</div>
                          <p className="text-xs text-muted-foreground">{p.fechaEntregaPrevista ? `Entrega prevista: ${fechaES(p.fechaEntregaPrevista)}` : ''}</p>
                        </TableCell>
                        <TableCell className="text-left">{p.clienteNombre}</TableCell>
                        <TableCell className="text-left">{fechaES(p.fechaPedido)}</TableCell>
                        <TableCell className="text-center">
                          <Badge className={colorEstadoPedido[p.estado] + ' border-0'}>{p.estado}</Badge>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{formatoMoneda.format(total)}</TableCell>
                        <TableCell className="text-right">
                          {p.estado === 'borrador' && (
                            <Button size="sm" className="rounded-lg" onClick={() => void confirmarPedido(p.id)}>
                              <CheckCircle2 className="mr-1 size-3.5" />Confirmar
                            </Button>
                          )}
                          {p.estado === 'confirmado' && (
                            <Button size="sm" className="rounded-lg" onClick={() => { setAlbaranDesdePedido(p); setAlbaranModal(true); }}>
                              <Truck className="mr-1 size-3.5" />Crear albarán
                            </Button>
                          )}
                          {(p.estado === 'borrador' || p.estado === 'confirmado') && (
                            <Button size="sm" variant="outline" className="rounded-lg text-red-700" onClick={() => {
                              pedirConfirmacion({
                                titulo: `Cancelar pedido ${p.numero}`,
                                descripcion: 'El pedido quedará cancelado y no podrá generar albaranes ni facturas.',
                                textoConfirmar: 'Cancelar pedido',
                                etiquetaCampo: 'Motivo',
                                obligatorio: true,
                                destructivo: true,
                              }, async (motivo) => { await cancelarPedido(p.id, motivo); });
                            }}>
                              <X className="mr-1 size-3.5" />Cancelar
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        {/* Albaranes */}
        <TabsContent value="albaranes" className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" aria-hidden="true" />
              <Input className="rounded-xl pl-9" placeholder="Buscar albarán…" />
            </div>
            <Button className="rounded-xl" onClick={() => setAlbaranModal(true)}>
              <Plus className="mr-2 size-4" />Nuevo albarán
            </Button>
          </div>

          {!albaranes.length ? (
            <p className="p-10 text-center text-sm text-muted-foreground">No hay albaranes de venta.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Albarán</TableHead>
                    <TableHead className="text-left">Cliente</TableHead>
                    <TableHead className="text-left">Fecha</TableHead>
                    <TableHead className="text-center">Estado</TableHead>
                    <TableHead className="text-right">Líneas</TableHead>
                    <TableHead className="text-right">Acciones</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {albaranes.map(a => (
                    <TableRow key={a.id}>
                      <TableCell>
                        <div className="font-medium">{a.numero}</div>
                        {a.pedidoId && <p className="text-xs text-muted-foreground">Pedido: {a.pedidoId.slice(-6)}</p>}
                      </TableCell>
                      <TableCell className="text-left">{a.clienteNombre}</TableCell>
                      <TableCell className="text-left">{fechaES(a.fecha)}</TableCell>
                      <TableCell className="text-center">
                        <Badge className={colorEstadoAlbaran[a.estado] + ' border-0'}>{a.estado}</Badge>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{a.lineas.length}</TableCell>
                      <TableCell className="text-right">
                        <Button size="sm" variant="outline" className="rounded-lg" onClick={() => void verTrazabilidad('albaran', a.id)}>
                          <Link2 className="mr-1 size-3.5" />Trazabilidad
                        </Button>
                        {a.estado === 'emitido' && (
                          <Button size="sm" className="rounded-lg" onClick={() => void entregarAlbaran(a.id)}>
                            <CheckCircle2 className="mr-1 size-3.5" />Entregar
                          </Button>
                        )}
                        {(a.estado === 'emitido' || a.estado === 'borrador') && (
                          <Button size="sm" variant="outline" className="rounded-lg text-red-700" onClick={() => {
                            pedirConfirmacion({
                              titulo: `Cancelar albarán ${a.numero}`,
                              descripcion: 'El albarán quedará cancelado y no se podrá facturar.',
                              textoConfirmar: 'Cancelar albarán',
                              etiquetaCampo: 'Motivo',
                              obligatorio: true,
                              destructivo: true,
                            }, async (motivo) => { await cancelarAlbaran(a.id, motivo); });
                          }}>
                            <X className="mr-1 size-3.5" />Cancelar
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        {/* Facturas */}
        <TabsContent value="facturas" className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" aria-hidden="true" />
              <Input className="rounded-xl pl-9" placeholder="Buscar factura…" />
            </div>
            <Button className="rounded-xl" onClick={() => setFacturaModal(true)}>
              <Plus className="mr-2 size-4" />Nueva factura
            </Button>
          </div>

          {!facturas.length ? (
            <p className="p-10 text-center text-sm text-muted-foreground">No hay facturas de venta.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Factura</TableHead>
                    <TableHead className="text-left">Cliente</TableHead>
                    <TableHead className="text-left">Fecha</TableHead>
                    <TableHead className="text-center">Estado</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead className="text-right">Acciones</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {facturas.map(f => (
                    <TableRow key={f.id}>
                      <TableCell>
                        <div className="font-medium">{f.serie ? `${f.serie}-` : ''}{f.numero}</div>
                        {f.albaranId && <p className="text-xs text-muted-foreground">Albarán: {f.albaranId.slice(-6)}</p>}
                      </TableCell>
                      <TableCell className="text-left">{f.clienteNombre}</TableCell>
                      <TableCell className="text-left">{fechaES(f.fecha)}</TableCell>
                      <TableCell className="text-center">
                        <Badge className={colorEstadoFactura[f.estado] + ' border-0'}>{f.estado}</Badge>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{formatoMoneda.format(f.total)}</TableCell>
                      <TableCell className="text-right">
                        <Button size="sm" variant="outline" className="rounded-lg" onClick={() => void verTrazabilidad('factura', f.id)}>
                          <Link2 className="mr-1 size-3.5" />Trazabilidad
                        </Button>
                        {f.estado === 'emitida' && (
                          <>
                            <Button size="sm" className="rounded-lg" onClick={() => void pagarFactura(f.id)}>
                              <CreditCard className="mr-1 size-3.5" />Pagar
                            </Button>
                            <Button size="sm" variant="outline" className="rounded-lg text-red-700" onClick={() => {
                              pedirConfirmacion({
                                titulo: `Anular factura ${f.numero}`,
                                descripcion: 'La factura quedará anulada y no podrá pagarse.',
                                textoConfirmar: 'Anular factura',
                                etiquetaCampo: 'Motivo',
                                obligatorio: true,
                                destructivo: true,
                              }, async (motivo) => { await anularFactura(f.id, motivo); });
                            }}>
                              <X className="mr-1 size-3.5" />Anular
                            </Button>
                          </>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* ========================================================================
         MODAL: CLIENTE
         ======================================================================== */}
      <Dialog open={clienteModal} onOpenChange={setClienteModal}>
        <DialogContent className="max-w-md rounded-2xl p-4 sm:p-6">
          <form onSubmit={async (e) => {
            e.preventDefault();
            const formData = new FormData(e.currentTarget);
            const datos = {
              nombre: formData.get('nombre') as string,
              razonSocial: formData.get('razonSocial') as string,
              cif: formData.get('cif') as string,
              direccion: formData.get('direccion') as string,
              localidad: formData.get('localidad') as string,
              codigoPostal: formData.get('codigoPostal') as string,
              provincia: formData.get('provincia') as string,
              telefono: formData.get('telefono') as string,
              email: formData.get('email') as string,
              contacto: formData.get('contacto') as string,
              notas: formData.get('notas') as string,
              estado: (formData.get('estado') as 'activo' | 'inactivo') || 'activo',
            };
            if (clienteEditando) {
              await actualizarCliente(clienteEditando.id, datos);
            } else {
              await crearCliente(datos);
            }
          }} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{clienteEditando ? 'Editar cliente' : 'Nuevo cliente'}</DialogTitle>
              <DialogDescription>
                {clienteEditando ? 'Modifica los datos del cliente.' : 'Registra un nuevo cliente para los pedidos de venta.'}
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Nombre *</Label>
                <Input required defaultValue={clienteEditando?.nombre ?? ''} name="nombre" />
              </div>
              <div className="space-y-2">
                <Label>Razón social</Label>
                <Input defaultValue={clienteEditando?.razonSocial ?? ''} name="razonSocial" />
              </div>
              <div className="space-y-2">
                <Label>CIF / NIF</Label>
                <Input defaultValue={clienteEditando?.cif ?? ''} name="cif" />
              </div>
              <div className="space-y-2">
                <Label>Dirección</Label>
                <Input defaultValue={clienteEditando?.direccion ?? ''} name="direccion" />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label>Localidad / Código postal / Provincia</Label>
                <div className="grid gap-2 sm:grid-cols-3">
                  <Input defaultValue={clienteEditando?.localidad ?? ''} name="localidad" placeholder="Localidad" />
                  <Input defaultValue={clienteEditando?.codigoPostal ?? ''} name="codigoPostal" placeholder="CP" />
                  <Input defaultValue={clienteEditando?.provincia ?? ''} name="provincia" placeholder="Provincia" />
                </div>
              </div>
              <div className="space-y-2">
                <Label>Teléfono</Label>
                <Input type="tel" defaultValue={clienteEditando?.telefono ?? ''} name="telefono" />
              </div>
              <div className="space-y-2">
                <Label>Email</Label>
                <Input type="email" defaultValue={clienteEditando?.email ?? ''} name="email" />
              </div>
              <div className="space-y-2">
                <Label>Contacto</Label>
                <Input defaultValue={clienteEditando?.contacto ?? ''} name="contacto" />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label>Estado</Label>
                <select className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm" name="estado" defaultValue={clienteEditando?.estado ?? 'activo'}>
                  <option value="activo">Activo</option>
                  <option value="inactivo">Inactivo</option>
                </select>
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label>Notas</Label>
                <Textarea defaultValue={clienteEditando?.notas ?? ''} name="notas" rows={2} />
              </div>
            </div>
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" className="rounded-xl" onClick={onClose => setClienteModal(false)}>Cancelar</Button>
              <Button type="submit" className="rounded-xl">{clienteEditando ? 'Guardar cambios' : 'Crear cliente'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ========================================================================
         MODAL: PEDIDO
         ======================================================================== */}
      <Dialog open={pedidoModal} onOpenChange={setPedidoModal}>
        <DialogContent className="max-h-[90dvh] w-[calc(100%-1rem)] max-w-2xl overflow-y-auto rounded-2xl p-4 sm:p-6">
          <form onSubmit={async (e) => {
            e.preventDefault();
            const formData = new FormData(e.currentTarget);
            const ambito = await ambitoInventario();
            const establecimientoId = ambito.establecimiento?.id ?? '';
            const lineasRaw = formData.getAll('lineaProductoId');
            const lineas = lineasRaw.map((productoId, i) => {
              const nombre = formData.getAll('lineaNombre')[i] as string;
              const lote = formData.getAll('lineaLote')[i] as string;
              const cantidad = Number(formData.getAll('lineaCantidad')[i]);
              const unidad = formData.getAll('lineaUnidad')[i] as string;
              const precio = Number(formData.getAll('lineaPrecio')[i]);
              const iva = Number(formData.getAll('lineaIva')[i]);
              const descuento = Number(formData.getAll('lineaDescuento')[i]);
              const prod = productosTerminados.find(p => p.id === productoId);
              return { productoTerminadoId: productoId as string, elaboracionId: prod?.elaboracionId, nombreProducto: nombre || prod?.nombre || '', loteProducto: lote || prod?.numeroLote || undefined, cantidad, unidad: unidad || prod?.unidad || '', precioUnitario: precio, iva, descuento };
            }).filter(l => l.productoTerminadoId && l.cantidad > 0);
            await crearPedido({
              establecimientoId,
              clienteId: formData.get('clienteId') as string,
              fechaPedido: formData.get('fechaPedido') as string,
              fechaEntregaPrevista: formData.get('fechaEntregaPrevista') as string || undefined,
              lineas,
              notas: formData.get('notas') as string || undefined,
              responsable: 'Usuario',
            });
          }} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{pedidoEditando ? 'Editar pedido' : 'Nuevo pedido de venta'}</DialogTitle>
              <DialogDescription>
                Crea un pedido de venta con líneas de productos terminados. Los precios y el IVA se definen por línea.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Cliente *</Label>
                <select required className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm" name="clienteId">
                  <option value="">Selecciona cliente…</option>
                  {clientes.filter(c => c.estado === 'activo').map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                </select>
              </div>
              <div className="space-y-2">
                <Label>Fecha del pedido *</Label>
                <Input required type="date" defaultValue={new Date().toISOString().slice(0, 10)} name="fechaPedido" />
              </div>
              <div className="space-y-2">
                <Label>Fecha de entrega prevista</Label>
                <Input type="date" name="fechaEntregaPrevista" />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label>Notas</Label>
                <Textarea name="notas" rows={2} placeholder="Notas del pedido…" />
              </div>
            </div>

            <Separator className="my-2" />
            <div className="space-y-2">
              <p className="text-sm font-semibold">Líneas del pedido</p>
              <div id="lineas-pedido" className="space-y-2">
                {lineasIniciales.map((_, i) => renderLineaPedido(i))}
              </div>
              <Button type="button" variant="outline" size="sm" className="rounded-lg" onClick={() => {
                // Añadir línea vacía (se maneja en el submit filtrando vacías)
              }}>
                <Plus className="mr-1 size-3.5" />Añadir línea
              </Button>
            </div>
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" className="rounded-xl" onClick={() => setPedidoModal(false)}>Cancelar</Button>
              <Button type="submit" className="rounded-xl">{pedidoEditando ? 'Guardar pedido' : 'Crear pedido'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ========================================================================
         MODAL: ALBARÁN
         ======================================================================== */}
      <Dialog open={albaranModal} onOpenChange={setAlbaranModal}>
        <DialogContent className="max-h-[90dvh] w-[calc(100%-1rem)] max-w-2xl overflow-y-auto rounded-2xl p-4 sm:p-6">
          <form onSubmit={async (e) => {
            e.preventDefault();
            const formData = new FormData(e.currentTarget);
            const ambito = await ambitoInventario();
            const establecimientoId = ambito.establecimiento?.id ?? '';
            const lineasRaw = formData.getAll('albProductoId');
            const lineas = lineasRaw.map((productoId, i) => {
              const nombre = formData.getAll('albNombre')[i] as string;
              const lote = formData.getAll('albLote')[i] as string;
              const cantidad = Number(formData.getAll('albCantidad')[i]);
              const unidad = formData.getAll('albUnidad')[i] as string;
              const prod = productosTerminados.find(p => p.id === productoId);
              return { productoTerminadoId: productoId as string, elaboracionId: prod?.elaboracionId, nombreProducto: nombre || prod?.nombre || '', loteProducto: lote || prod?.numeroLote || '', cantidad, unidad: unidad || prod?.unidad || '' };
            }).filter(l => l.productoTerminadoId && l.cantidad > 0);
            await crearAlbaran({
              establecimientoId,
              pedidoId: albaranDesdePedido?.id || undefined,
              clienteId: formData.get('clienteId') as string,
              fecha: formData.get('fecha') as string,
              lineas,
              notas: formData.get('notas') as string || undefined,
              responsable: 'Usuario',
            });
          }} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{albaranDesdePedido ? 'Crear albarán desde pedido' : 'Nuevo albarán de venta'}</DialogTitle>
              <DialogDescription>
                {albaranDesdePedido ? `Genera el albarán para el pedido ${albaranDesdePedido.numero} de ${albaranDesdePedido.clienteNombre}.` : 'Emite un albarán de entrega que descuenta el stock de productos terminados.'}
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Cliente *</Label>
                <select required className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm" name="clienteId" defaultValue={albaranDesdePedido?.clienteId ?? ''}>
                  <option value="">Selecciona cliente…</option>
                  {clientes.filter(c => c.estado === 'activo').map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                </select>
              </div>
              <div className="space-y-2">
                <Label>Fecha *</Label>
                <Input required type="date" defaultValue={new Date().toISOString().slice(0, 10)} name="fecha" />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label>Notas</Label>
                <Textarea name="notas" rows={2} placeholder="Notas del albarán…" />
              </div>
            </div>

            <Separator className="my-2" />
            <div className="space-y-2">
              <p className="text-sm font-semibold">Líneas del albarán</p>
              <div id="lineas-albaran" className="space-y-2">
                {lineasAlbaranIniciales.map((_, i) => renderLineaAlbaran(i))}
              </div>
              <Button type="button" variant="outline" size="sm" className="rounded-lg">
                <Plus className="mr-1 size-3.5" />Añadir línea
              </Button>
            </div>
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" className="rounded-xl" onClick={() => setAlbaranModal(false)}>Cancelar</Button>
              <Button type="submit" className="rounded-xl">Crear albarán</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ========================================================================
         MODAL: FACTURA
         ======================================================================== */}
      <Dialog open={facturaModal} onOpenChange={setFacturaModal}>
        <DialogContent className="max-h-[90dvh] w-[calc(100%-1rem)] max-w-2xl overflow-y-auto rounded-2xl p-4 sm:p-6">
          <form onSubmit={async (e) => {
            e.preventDefault();
            const formData = new FormData(e.currentTarget);
            const ambito = await ambitoInventario();
            const establecimientoId = ambito.establecimiento?.id ?? '';
            const lineasRaw = formData.getAll('facProductoId');
            const lineas = lineasRaw.map((productoId, i) => {
              const nombre = formData.getAll('facNombre')[i] as string;
              const cantidad = Number(formData.getAll('facCantidad')[i]);
              const unidad = formData.getAll('facUnidad')[i] as string;
              const precio = Number(formData.getAll('facPrecio')[i]);
              const iva = Number(formData.getAll('facIva')[i]);
              const descuento = Number(formData.getAll('facDescuento')[i]);
              const prod = productosTerminados.find(p => p.id === productoId);
              return { productoTerminadoId: (productoId as string) || undefined, elaboracionId: prod?.elaboracionId, loteProducto: prod?.numeroLote, nombreProducto: nombre || prod?.nombre || '', cantidad, unidad: unidad || prod?.unidad || '', precioUnitario: precio, iva, descuento };
            }).filter(l => l.nombreProducto && l.cantidad > 0);
            await crearFactura({
              establecimientoId,
              albaranId: facturaDesdeAlbaran?.id || undefined,
              pedidoId: facturaDesdeAlbaran?.pedidoId || undefined,
              clienteId: formData.get('clienteId') as string,
              fecha: formData.get('fecha') as string,
              fechaVencimiento: formData.get('fechaVencimiento') as string || undefined,
              serie: formData.get('serie') as string || undefined,
              lineas,
              notas: formData.get('notas') as string || undefined,
              responsable: 'Usuario',
            });
          }} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{facturaDesdeAlbaran ? 'Crear factura desde albarán' : 'Nueva factura de venta'}</DialogTitle>
              <DialogDescription>
                {facturaDesdeAlbaran ? `Factura la entrega del albarán ${facturaDesdeAlbaran.numero} para ${facturaDesdeAlbaran.clienteNombre}.` : 'Emite una factura de venta con sus líneas, base imponible, IVA y total.'}
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Cliente *</Label>
                <select required className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm" name="clienteId" defaultValue={facturaDesdeAlbaran?.clienteId ?? ''}>
                  <option value="">Selecciona cliente…</option>
                  {clientes.filter(c => c.estado === 'activo').map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                </select>
              </div>
              <div className="space-y-2">
                <Label>Fecha *</Label>
                <Input required type="date" defaultValue={new Date().toISOString().slice(0, 10)} name="fecha" />
              </div>
              <div className="space-y-2">
                <Label>Fecha de vencimiento</Label>
                <Input type="date" name="fechaVencimiento" />
              </div>
              <div className="space-y-2">
                <Label>Serie</Label>
                <Input defaultValue="A" name="serie" />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label>Notas</Label>
                <Textarea name="notas" rows={2} placeholder="Notas de la factura…" />
              </div>
            </div>

            <Separator className="my-2" />
            <div className="space-y-2">
              <p className="text-sm font-semibold">Líneas de la factura</p>
              <div id="lineas-factura" className="space-y-2">
                {lineasFacturaIniciales.map((_, i) => renderLineaFactura(i))}
              </div>
              <Button type="button" variant="outline" size="sm" className="rounded-lg">
                <Plus className="mr-1 size-3.5" />Añadir línea
              </Button>
            </div>
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" className="rounded-xl" onClick={() => setFacturaModal(false)}>Cancelar</Button>
              <Button type="submit" className="rounded-xl">Crear factura</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ========================================================================
         MODAL: TRAZABILIDAD EN CASCADA DEL DOCUMENTO DE VENTA
         ======================================================================== */}
      <Dialog open={!!cascada || cascadaCargando} onOpenChange={abierto => { if (!abierto) setCascada(null); }}>
        <DialogContent className="max-h-[90dvh] w-[calc(100%-1rem)] max-w-2xl overflow-y-auto rounded-2xl p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Link2 className="size-5 text-primary" />
              Trazabilidad en cascada{cascada ? ` · ${cascada.tipo === 'factura' ? 'Factura' : cascada.tipo === 'albaran' ? 'Albarán' : 'Pedido'} ${cascada.numero}` : ''}
            </DialogTitle>
            <DialogDescription>
              {cascada
                ? `Cliente: ${cascada.clienteNombre} · ${fechaES(cascada.fecha)}. Cadena: documento de venta → producto terminado → elaboración → lotes de materia prima → proveedor.`
                : 'Cargando la cadena de trazabilidad…'}
            </DialogDescription>
          </DialogHeader>

          {cascadaCargando && !cascada && (
            <div className="flex items-center justify-center py-10">
              <div className="rounded-full border-4 border-primary border-t-transparent animate-spin h-8 w-8" />
            </div>
          )}

          {cascada && (
            <div className="space-y-4">
              {cascada.huerfanos.length > 0 && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <p className="font-medium">Eslabones rotos en la cascada</p>
                    <ul className="list-disc pl-5">{cascada.huerfanos.map((h, i) => <li key={i}>{h}</li>)}</ul>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <p className="text-sm font-semibold">Productos entregados/facturados ({cascada.productos.length})</p>
                {cascada.productos.map((p, i) => (
                  <div key={i} className="flex items-start gap-3 rounded-xl border bg-background px-3 py-2">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-pink-100 text-pink-900"><Package className="h-4 w-4" /></span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{p.nombreProducto}{p.loteProducto ? ` · Lote ${p.loteProducto}` : ''}</p>
                      <p className="text-xs text-muted-foreground">
                        {numero.format(p.cantidad)} {p.unidad}
                        {p.elaboracionId ? ' · Con elaboración vinculada' : ' · Sin elaboración vinculada'}
                      </p>
                    </div>
                  </div>
                ))}
                {!cascada.productos.length && <p className="text-sm text-muted-foreground">El documento no tiene líneas.</p>}
              </div>

              <div className="space-y-2">
                <p className="text-sm font-semibold">Elaboraciones ({cascada.elaboraciones.length})</p>
                {cascada.elaboraciones.map(el => (
                  <div key={el.id} className="flex items-start gap-3 rounded-xl border bg-background px-3 py-2">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-orange-100 text-orange-900"><ChefHat className="h-4 w-4" /></span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">Elaboración · Lote producto {el.numeroLoteProducto}</p>
                      <p className="text-xs text-muted-foreground">
                        {fechaHoraES(el.fecha)} · Responsable: {el.responsable} · {numero.format(el.cantidadProducida)} {el.unidadProducto}
                        {el.ordenCodigo ? ` · Orden ${el.ordenCodigo}` : ''}
                      </p>
                    </div>
                  </div>
                ))}
                {!cascada.elaboraciones.length && <p className="text-sm text-muted-foreground">Ninguna elaboración alcanzada desde este documento.</p>}
              </div>

              <div className="space-y-2">
                <p className="text-sm font-semibold">Lotes de materia prima consumidos ({cascada.lotesMateriaPrima.length})</p>
                {cascada.lotesMateriaPrima.map((lm, i) => (
                  <div key={i} className="flex items-start gap-3 rounded-xl border bg-background px-3 py-2">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-violet-100 text-violet-900"><Package className="h-4 w-4" /></span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{lm.materiaPrima?.nombre ?? 'Materia prima'} · Lote {lm.lote.numeroLote}</p>
                      <p className="text-xs text-muted-foreground">
                        Consumido: {numero.format(lm.cantidadConsumida)} {lm.unidad}
                        {lm.proveedor ? ` · Proveedor: ${lm.proveedor.nombre}` : ' · Sin proveedor'}
                        {` · Vence ${fechaES(lm.lote.fechaCaducidad)}`}
                      </p>
                    </div>
                  </div>
                ))}
                {!cascada.lotesMateriaPrima.length && <p className="text-sm text-muted-foreground">Sin lotes de materia prima alcanzados.</p>}
              </div>

              <p className="text-xs text-muted-foreground">
                La cadena completa también está disponible en{' '}
                <Link className="font-semibold text-primary hover:underline" to="/trazabilidad">Trazabilidad sanitaria</Link>,
                buscando por el número de albarán o factura.
              </p>
            </div>
          )}

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" className="rounded-xl" onClick={() => setCascada(null)}>Cerrar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirmación genérica */}
      <ConfirmacionDialog
        solicitud={confirmacion}
        onCancelar={() => { setConfirmacion(null); setAccionConfirmacion(null); }}
        onConfirmar={async texto => {
          const accion = accionConfirmacion;
          setConfirmacion(null); setAccionConfirmacion(null);
          if (accion) await accion(texto);
        }}
      />
    </div>
  );

  /* ==========================================================================
     LÍNEAS DE LOS FORMULARIOS (dentro del componente: usan el estado
     `productosTerminados`, por lo que no pueden vivir fuera de él)
     ========================================================================== */

  function renderLineaPedido(idx: number) {
    return (
      <div key={idx} className="grid gap-2 sm:grid-cols-[1fr_120px_100px_100px_100px_80px_auto] p-2 rounded-lg border">
        <select className="h-9 rounded-xl border border-input px-2 text-sm" name="lineaProductoId">
          <option value="">Producto…</option>
          {productosTerminados.map(p => (
            <option key={p.id} value={p.id}>{p.nombre} (lote {p.numeroLote}) · {p.cantidadActual} {p.unidad}</option>
          ))}
        </select>
        <Input name="lineaNombre" placeholder="Nombre del producto" />
        <Input name="lineaLote" placeholder="Lote (opcional)" />
        <Input type="number" step="any" min="0" name="lineaCantidad" placeholder="Cant." />
        <Input name="lineaUnidad" placeholder="Unidad" />
        <Input type="number" step="any" min="0" name="lineaPrecio" placeholder="Precio" />
        <Input type="number" step="any" min="0" max="100" name="lineaIva" defaultValue="21" placeholder="IVA %" />
        <Input type="number" step="any" min="0" max="100" name="lineaDescuento" defaultValue="0" placeholder="Dto %" />
      </div>
    );
  }

  function renderLineaAlbaran(idx: number) {
    return (
      <div key={idx} className="grid gap-2 sm:grid-cols-[1fr_120px_120px_100px_auto] p-2 rounded-lg border">
        <select className="h-9 rounded-xl border border-input px-2 text-sm" name="albProductoId">
          <option value="">Producto…</option>
          {productosTerminados.map(p => (
            <option key={p.id} value={p.id}>{p.nombre} (lote {p.numeroLote}) · {p.cantidadActual} {p.unidad}</option>
          ))}
        </select>
        <Input name="albNombre" placeholder="Nombre del producto" />
        <Input name="albLote" placeholder="Lote" />
        <Input type="number" step="any" min="0" name="albCantidad" placeholder="Cant." />
        <Input name="albUnidad" placeholder="Unidad" />
      </div>
    );
  }

  function renderLineaFactura(idx: number) {
    return (
      <div key={idx} className="grid gap-2 sm:grid-cols-[1fr_120px_100px_100px_100px_80px_auto] p-2 rounded-lg border">
        <select className="h-9 rounded-xl border border-input px-2 text-sm" name="facProductoId">
          <option value="">Producto…</option>
          {productosTerminados.map(p => (
            <option key={p.id} value={p.id}>{p.nombre} (lote {p.numeroLote}) · {p.cantidadActual} {p.unidad}</option>
          ))}
        </select>
        <Input name="facNombre" placeholder="Nombre del producto" />
        <Input type="number" step="any" min="0" name="facCantidad" placeholder="Cant." />
        <Input name="facUnidad" placeholder="Unidad" />
        <Input type="number" step="any" min="0" name="facPrecio" placeholder="Precio" />
        <Input type="number" step="any" min="0" max="100" name="facIva" defaultValue="21" placeholder="IVA %" />
        <Input type="number" step="any" min="0" max="100" name="facDescuento" defaultValue="0" placeholder="Dto %" />
      </div>
    );
  }
}

/* ============================================================================
   LÍNEAS INICIALES DE LOS FORMULARIOS
   ============================================================================ */

const lineasIniciales: { productoTerminadoId: string; nombreProducto: string; loteProducto: string; cantidad: number; unidad: string; precioUnitario: number; iva: number; descuento: number }[] = [
  { productoTerminadoId: '', nombreProducto: '', loteProducto: '', cantidad: 1, unidad: '', precioUnitario: 0, iva: 21, descuento: 0 },
];

const lineasAlbaranIniciales: { productoTerminadoId: string; nombreProducto: string; loteProducto: string; cantidad: number; unidad: string }[] = [
  { productoTerminadoId: '', nombreProducto: '', loteProducto: '', cantidad: 1, unidad: '' },
];

const lineasFacturaIniciales: { productoTerminadoId?: string; nombreProducto: string; cantidad: number; unidad: string; precioUnitario: number; iva: number; descuento: number }[] = [
  { productoTerminadoId: undefined, nombreProducto: '', cantidad: 1, unidad: '', precioUnitario: 0, iva: 21, descuento: 0 },
];
