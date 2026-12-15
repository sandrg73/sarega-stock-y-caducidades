import { getDB } from '@/db/connection';
import type { Movimiento, ProductoTerminado } from '@/db/schema';
import { ambitoInventario, getCurrentEmpresaId } from './empresaHelper';
import { registrarAccion } from './auditoriaService';

/* ============================================================================
   TIPOS
   ============================================================================ */

export type EstadoCliente = 'activo' | 'inactivo';

export interface Cliente {
  id: string;
  empresaId: string;
  nombre: string;
  razonSocial?: string;
  cif?: string;
  direccion?: string;
  localidad?: string;
  codigoPostal?: string;
  provincia?: string;
  telefono?: string;
  email?: string;
  contacto?: string;
  notas?: string;
  estado: EstadoCliente;
  creadoPor?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

export type EstadoPedido = 'borrador' | 'confirmado' | 'enviado' | 'facturado' | 'cancelado';

export interface LineaPedido {
  id: string;
  productoTerminadoId: string;
  elaboracionId?: string; // trazabilidad en cascada: elaboración que generó el producto
  nombreProducto: string;
  loteProducto?: string; // lote específico del producto terminado, si se conoce
  cantidad: number;
  unidad: string;
  precioUnitario: number;
  iva: number;
  descuento: number; // porcentaje 0-100
  entregado: number; // cantidad ya entregada (albaranes)
  pendiente: number; // cantidad pendiente de entregar
}

export interface PedidoVenta {
  id: string;
  empresaId: string;
  establecimientoId: string;
  numero: string; // PV-0001…
  clienteId: string;
  clienteNombre: string; // denormalizado para listados rápidos
  fechaPedido: string; // ISO date
  fechaEntregaPrevista?: string;
  estado: EstadoPedido;
  lineas: LineaPedido[];
  notas?: string;
  responsable?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

export type EstadoAlbaran = 'borrador' | 'emitido' | 'entregado' | 'cancelado';

export interface LineaAlbaran {
  id: string;
  productoTerminadoId: string;
  elaboracionId?: string; // trazabilidad en cascada: elaboración que generó el producto entregado
  nombreProducto: string;
  loteProducto: string;
  cantidad: number;
  unidad: string;
}

export interface AlbaranVenta {
  id: string;
  empresaId: string;
  establecimientoId: string;
  numero: string; // ALB-0001…
  pedidoId?: string; // pedido de origen, si procede
  clienteId: string;
  clienteNombre: string;
  fecha: string; // ISO date
  estado: EstadoAlbaran;
  lineas: LineaAlbaran[];
  notas?: string;
  responsable?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

export type EstadoFactura = 'borrador' | 'emitida' | 'pagada' | 'vencida' | 'cancelada' | 'anulada';

export interface LineaFactura {
  id: string;
  productoTerminadoId?: string;
  elaboracionId?: string; // trazabilidad en cascada: elaboración que generó el producto facturado
  loteProducto?: string; // lote del producto terminado (heredado del albarán o del producto)
  albaranLineaId?: string; // línea del albarán de origen, si la factura procede de un albarán
  nombreProducto: string;
  cantidad: number;
  unidad: string;
  precioUnitario: number;
  iva: number;
  descuento: number;
  importe: number; // cantidad * precioUnitario * (1 - descuento/100)
  importeIva: number; // importe * iva / 100
  total: number; // importe + importeIva
}

export interface FacturaVenta {
  id: string;
  empresaId: string;
  establecimientoId: string;
  numero: string; // FAC-0001…
  serie?: string;
  fecha: string; // ISO date
  fechaVencimiento?: string;
  clienteId: string;
  clienteNombre: string;
  clienteCif?: string;
  clienteDireccion?: string;
  estado: EstadoFactura;
  albaranId?: string; // albarán de origen, si procede
  pedidoId?: string;
  lineas: LineaFactura[];
  baseImponible: number;
  cuotaIva: number;
  total: number;
  notas?: string;
  responsable?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

/* ============================================================================
   CLAVES DE PERSISTENCIA (mismo almacén `configuracion` que las órdenes)
   ============================================================================ */

const CLAVE_CLIENTES = 'clientes_venta';
const CLAVE_PEDIDOS = 'pedidos_venta';
const CLAVE_ALBARANES = 'albaranes_venta';
const CLAVE_FACTURAS = 'facturas_venta';

const redondear = (n: number) => Number(n.toFixed(2));
const ahora = () => new Date().toISOString();

async function empresaIdActual(): Promise<string> {
  const id = await getCurrentEmpresaId();
  if (!id) throw new Error('Crea o selecciona una empresa en Empresas y establecimientos.');
  return id;
}

async function leerLista<T>(clave: string, empresaId: string): Promise<T[]> {
  const db = await getDB();
  const todas = await db.getAllFromIndex('configuracion', 'by-empresa-clave', [empresaId, clave]);
  const registro = todas.find(r => !r.deletedAt);
  if (!registro) return [];
  try {
    const parsed = JSON.parse(registro.valor) as T[];
    return Array.isArray(parsed) ? parsed.filter((x: any) => !x.deletedAt) : [];
  } catch { return []; }
}

async function guardarLista<T>(clave: string, empresaId: string, items: T[]): Promise<void> {
  const db = await getDB();
  const existentes = await db.getAllFromIndex('configuracion', 'by-empresa-clave', [empresaId, clave]);
  const registroExistente = existentes.find(r => !r.deletedAt);
  const registro = {
    id: registroExistente?.id ?? crypto.randomUUID(),
    empresaId, clave,
    valor: JSON.stringify(items),
    descripcion: `Módulo de ventas: ${clave}`,
    createdAt: registroExistente?.createdAt ?? ahora(), updatedAt: ahora(),
  };
  await db.put('configuracion', registro);
}

function siguienteNumero(items: { numero?: string }[], prefijo: string): string {
  const usados = new Set(items.map(i => i.numero).filter(Boolean));
  let n = 1;
  let numero = `${prefijo}-${String(n).padStart(4, '0')}`;
  while (usados.has(numero)) { n += 1; numero = `${prefijo}-${String(n).padStart(4, '0')}`; }
  return numero;
}

/**
 * Establecimiento efectivo para un documento de venta. Si el ámbito no tiene
 * un establecimiento seleccionado (solo empresa), se usa el primero activo de
 * la empresa; sin establecimientos, se deja vacío y el documento se lista por
 * empresa (ver `incluyeDocumento`).
 */
async function establecimientoEfectivo(establecimientoId?: string): Promise<string> {
  if (establecimientoId) return establecimientoId;
  const { establecimientos } = await ambitoInventario();
  return establecimientos[0]?.id ?? '';
}

/**
 * Un documento sin establecimiento (creado antes de esta corrección o sin
 * establecimientos configurados) se considera visible en el ámbito de empresa.
 */
function incluyeDocumento(
  incluye: (r: { empresaId: string; establecimientoId: string }) => boolean,
  doc: { empresaId: string; establecimientoId: string },
): boolean {
  return incluye(doc) || !doc.establecimientoId;
}

/** Recalcula entregado/pendiente y el estado de un pedido tras un albarán. */
function recalcularPedido(pedido: PedidoVenta, albaran: AlbaranVenta, signo: 1 | -1): PedidoVenta {
  const lineas = pedido.lineas.map(lp => {
    const lineaAlbaran = albaran.lineas.find(la => la.productoTerminadoId === lp.productoTerminadoId);
    if (!lineaAlbaran) return lp;
    const entregado = redondear((lp.entregado ?? 0) + signo * lineaAlbaran.cantidad);
    return { ...lp, entregado: Math.max(0, entregado), pendiente: redondear(lp.cantidad - Math.max(0, entregado)) };
  });
  const todoEntregado = lineas.every(l => l.pendiente <= 0);
  // Parcialmente entregado sigue 'confirmado' (con pendiente visible en la UI);
  // solo pasa a 'enviado' cuando no queda nada pendiente.
  const estado: EstadoPedido = pedido.estado === 'cancelado' || pedido.estado === 'facturado'
    ? pedido.estado
    : todoEntregado ? 'enviado' : 'confirmado';
  return { ...pedido, lineas, estado, updatedAt: ahora() };
}

/* ============================================================================
   CLIENTES
   ============================================================================ */

export class VentaService {
  /* ---------- Clientes ---------- */

  async listarClientes(): Promise<Cliente[]> {
    const empresaId = await empresaIdActual();
    // Los clientes pertenecen a la empresa (no a un establecimiento), por lo que
    // no se filtran por el ámbito de establecimiento: se listan todos los de la empresa.
    const clientes = await leerLista<Cliente>(CLAVE_CLIENTES, empresaId);
    return clientes.sort((a, b) => a.nombre.localeCompare(b.nombre));
  }

  async obtenerCliente(id: string): Promise<Cliente | undefined> {
    const empresaId = await empresaIdActual();
    const clientes = await leerLista<Cliente>(CLAVE_CLIENTES, empresaId);
    return clientes.find(c => c.id === id);
  }

  async crearCliente(datos: Omit<Cliente, 'id' | 'empresaId' | 'createdAt' | 'updatedAt' | 'deletedAt'>, responsable: string): Promise<Cliente> {
    if (!datos.nombre.trim()) throw new Error('Indica el nombre del cliente.');
    const empresaId = await empresaIdActual();
    const clientes = await leerLista<Cliente>(CLAVE_CLIENTES, empresaId);
    const cliente: Cliente = {
      id: crypto.randomUUID(),
      empresaId,
      nombre: datos.nombre.trim(),
      razonSocial: datos.razonSocial?.trim() || undefined,
      cif: datos.cif?.trim() || undefined,
      direccion: datos.direccion?.trim() || undefined,
      localidad: datos.localidad?.trim() || undefined,
      codigoPostal: datos.codigoPostal?.trim() || undefined,
      provincia: datos.provincia?.trim() || undefined,
      telefono: datos.telefono?.trim() || undefined,
      email: datos.email?.trim() || undefined,
      contacto: datos.contacto?.trim() || undefined,
      notas: datos.notas?.trim() || undefined,
      estado: datos.estado ?? 'activo',
      creadoPor: responsable.trim() || undefined,
      createdAt: ahora(), updatedAt: ahora(),
    };
    await guardarLista(CLAVE_CLIENTES, empresaId, [...clientes, cliente]);
    await registrarAccion({
      empresaId, entidad: 'clienteVenta', entidadId: cliente.id, accion: 'create',
      motivo: `Cliente creado: ${cliente.nombre}`, responsable: responsable.trim(),
      cambios: { nombre: { anterior: null, posterior: cliente.nombre } },
    });
    return cliente;
  }

  async actualizarCliente(id: string, datos: Partial<Omit<Cliente, 'id' | 'empresaId' | 'createdAt' | 'deletedAt'>>, responsable: string): Promise<Cliente> {
    const empresaId = await empresaIdActual();
    const clientes = await leerLista<Cliente>(CLAVE_CLIENTES, empresaId);
    const idx = clientes.findIndex(c => c.id === id);
    if (idx < 0) throw new Error('No se encontró el cliente.');
    const anterior = clientes[idx];
    const actualizada: Cliente = { ...anterior, ...datos, updatedAt: ahora() };
    clientes[idx] = actualizada;
    await guardarLista(CLAVE_CLIENTES, empresaId, clientes);
    await registrarAccion({
      empresaId, entidad: 'clienteVenta', entidadId: id, accion: 'update',
      motivo: `Cliente actualizado: ${actualizada.nombre}`, responsable: responsable.trim(),
      cambios: { nombre: { anterior: anterior.nombre, posterior: actualizada.nombre } },
    });
    return actualizada;
  }

  async eliminarCliente(id: string, responsable: string): Promise<void> {
    const empresaId = await empresaIdActual();
    const clientes = await leerLista<Cliente>(CLAVE_CLIENTES, empresaId);
    const idx = clientes.findIndex(c => c.id === id);
    if (idx < 0) throw new Error('No se encontró el cliente.');
    const anterior = clientes[idx];
    clientes[idx] = { ...anterior, deletedAt: ahora(), updatedAt: ahora() };
    await guardarLista(CLAVE_CLIENTES, empresaId, clientes);
    await registrarAccion({
      empresaId, entidad: 'clienteVenta', entidadId: id, accion: 'delete',
      motivo: `Cliente eliminado: ${anterior.nombre}`, responsable: responsable.trim(),
    });
  }

  /* ---------- Pedidos de venta ---------- */

  async listarPedidos(): Promise<PedidoVenta[]> {
    const empresaId = await empresaIdActual();
    const { incluye } = await ambitoInventario();
    const pedidos = await leerLista<PedidoVenta>(CLAVE_PEDIDOS, empresaId);
    return pedidos.filter(p => incluyeDocumento(incluye, p))
      .sort((a, b) => b.fechaPedido.localeCompare(a.fechaPedido));
  }

  async obtenerPedido(id: string): Promise<PedidoVenta | undefined> {
    const empresaId = await empresaIdActual();
    const pedidos = await leerLista<PedidoVenta>(CLAVE_PEDIDOS, empresaId);
    return pedidos.find(p => p.id === id);
  }

  async crearPedido(datos: {
    establecimientoId: string;
    clienteId: string;
    fechaPedido: string;
    fechaEntregaPrevista?: string;
    lineas: { productoTerminadoId: string; elaboracionId?: string; nombreProducto: string; loteProducto?: string; cantidad: number; unidad: string; precioUnitario: number; iva: number; descuento: number }[];
    notas?: string;
    responsable: string;
  }): Promise<PedidoVenta> {
    if (!datos.clienteId) throw new Error('Selecciona un cliente.');
    if (!datos.lineas.length) throw new Error('Añade al menos una línea al pedido.');
    for (const l of datos.lineas) {
      if (!Number.isFinite(l.cantidad) || l.cantidad <= 0) throw new Error(`La cantidad de ${l.nombreProducto} debe ser positiva.`);
      if (!Number.isFinite(l.precioUnitario) || l.precioUnitario < 0) throw new Error(`El precio unitario de ${l.nombreProducto} no puede ser negativo.`);
    }
    const empresaId = await empresaIdActual();
    const establecimientoId = await establecimientoEfectivo(datos.establecimientoId);
    const pedidos = await leerLista<PedidoVenta>(CLAVE_PEDIDOS, empresaId);
    const cliente = await this.obtenerCliente(datos.clienteId);
    if (!cliente) throw new Error('El cliente seleccionado ya no existe.');
    const pedido: PedidoVenta = {
      id: crypto.randomUUID(),
      empresaId,
      establecimientoId,
      numero: siguienteNumero(pedidos, 'PV'),
      clienteId: datos.clienteId,
      clienteNombre: cliente.nombre,
      fechaPedido: datos.fechaPedido,
      fechaEntregaPrevista: datos.fechaEntregaPrevista || undefined,
      estado: 'borrador',
      lineas: datos.lineas.map(l => ({
        id: crypto.randomUUID(),
        productoTerminadoId: l.productoTerminadoId,
        elaboracionId: l.elaboracionId || undefined,
        nombreProducto: l.nombreProducto,
        loteProducto: l.loteProducto || undefined,
        cantidad: l.cantidad,
        unidad: l.unidad,
        precioUnitario: l.precioUnitario,
        iva: l.iva,
        descuento: l.descuento,
        entregado: 0,
        pendiente: l.cantidad,
      })),
      notas: datos.notas?.trim() || undefined,
      responsable: datos.responsable.trim(),
      createdAt: ahora(), updatedAt: ahora(),
    };
    await guardarLista(CLAVE_PEDIDOS, empresaId, [...pedidos, pedido]);
    await registrarAccion({
      empresaId, establecimientoId, entidad: 'pedidoVenta', entidadId: pedido.id,
      accion: 'create', motivo: `Pedido ${pedido.numero} creado para ${cliente.nombre}`, responsable: datos.responsable.trim(),
      cambios: { numero: { anterior: null, posterior: pedido.numero }, cliente: { anterior: null, posterior: cliente.nombre } },
    });
    return pedido;
  }

  async actualizarPedido(id: string, datos: Partial<Omit<PedidoVenta, 'id' | 'empresaId' | 'createdAt' | 'deletedAt'>>, responsable: string): Promise<PedidoVenta> {
    const empresaId = await empresaIdActual();
    const pedidos = await leerLista<PedidoVenta>(CLAVE_PEDIDOS, empresaId);
    const idx = pedidos.findIndex(p => p.id === id);
    if (idx < 0) throw new Error('No se encontró el pedido.');
    const anterior = pedidos[idx];
    if (anterior.estado !== 'borrador') throw new Error('Solo se pueden editar pedidos en borrador.');
    // Normalizar líneas: pendiente = cantidad (aún no hay entregas en borrador)
    // y nombre de cliente denormalizado si cambia el cliente.
    const lineas = datos.lineas?.map(l => ({
      ...l,
      entregado: 0,
      pendiente: l.cantidad,
    }));
    const cliente = datos.clienteId && datos.clienteId !== anterior.clienteId
      ? await this.obtenerCliente(datos.clienteId)
      : undefined;
    const actualizada: PedidoVenta = {
      ...anterior, ...datos,
      ...(lineas ? { lineas } : {}),
      ...(cliente ? { clienteNombre: cliente.nombre } : {}),
      updatedAt: ahora(),
    };
    pedidos[idx] = actualizada;
    await guardarLista(CLAVE_PEDIDOS, empresaId, pedidos);
    await registrarAccion({
      empresaId, establecimientoId: anterior.establecimientoId, entidad: 'pedidoVenta', entidadId: id,
      accion: 'update', motivo: `Pedido ${anterior.numero} actualizado`, responsable: responsable.trim(),
      cambios: { estado: { anterior: anterior.estado, posterior: actualizada.estado } },
    });
    return actualizada;
  }

  async confirmarPedido(id: string, responsable: string): Promise<PedidoVenta> {
    const empresaId = await empresaIdActual();
    const pedidos = await leerLista<PedidoVenta>(CLAVE_PEDIDOS, empresaId);
    const idx = pedidos.findIndex(p => p.id === id);
    if (idx < 0) throw new Error('No se encontró el pedido.');
    const anterior = pedidos[idx];
    if (anterior.estado !== 'borrador') throw new Error('Solo se pueden confirmar pedidos en borrador.');
    const actualizada: PedidoVenta = { ...anterior, estado: 'confirmado', updatedAt: ahora() };
    pedidos[idx] = actualizada;
    await guardarLista(CLAVE_PEDIDOS, empresaId, pedidos);
    await registrarAccion({
      empresaId, establecimientoId: anterior.establecimientoId, entidad: 'pedidoVenta', entidadId: id,
      accion: 'update', motivo: `Pedido ${anterior.numero} confirmado`, responsable: responsable.trim(),
      cambios: { estado: { anterior: anterior.estado, posterior: 'confirmado' } },
    });
    return actualizada;
  }

  async cancelarPedido(id: string, motivo: string, responsable: string): Promise<PedidoVenta> {
    if (!motivo.trim()) throw new Error('Indica el motivo de la cancelación.');
    const empresaId = await empresaIdActual();
    const [pedidos, albaranes, facturas] = await Promise.all([
      leerLista<PedidoVenta>(CLAVE_PEDIDOS, empresaId),
      leerLista<AlbaranVenta>(CLAVE_ALBARANES, empresaId),
      leerLista<FacturaVenta>(CLAVE_FACTURAS, empresaId),
    ]);
    const idx = pedidos.findIndex(p => p.id === id);
    if (idx < 0) throw new Error('No se encontró el pedido.');
    const anterior = pedidos[idx];
    if (anterior.estado === 'facturado') throw new Error('No se puede cancelar un pedido ya facturado.');
    if (anterior.estado === 'cancelado') throw new Error('El pedido ya está cancelado.');

    const albaranesPedido = albaranes.filter(a => a.pedidoId === id && !a.deletedAt);
    const albaranesEntregados = albaranesPedido.filter(a => a.estado === 'entregado');
    const albaranesEmitidos = albaranesPedido.filter(a => a.estado === 'emitido');
    const facturasPedido = facturas.filter(f => f.pedidoId === id && !f.deletedAt);

    if (facturasPedido.length > 0) {
      throw new Error('No se puede cancelar un pedido que tiene facturas emitidas.');
    }
    if (albaranesEntregados.length > 0) {
      throw new Error('No se puede cancelar un pedido con albaranes ya entregados.');
    }

    // Cancelar albaranes emitidos (devuelven el stock descontado al emitir).
    for (const albaran of albaranesEmitidos) {
      const db = await getDB();
      const tx = db.transaction(['productosTerminados', 'movimientos', 'auditLog'] as const, 'readwrite');
      const tarea = (async () => {
        for (const linea of albaran.lineas) {
          const producto = await tx.objectStore('productosTerminados').get(linea.productoTerminadoId);
          if (!producto || producto.deletedAt || producto.empresaId !== empresaId) continue;
          const cantidadActual = redondear(producto.cantidadActual + linea.cantidad);
          const productoActualizado: ProductoTerminado = {
            ...producto, cantidadActual,
            estado: producto.estado === 'vendido' && cantidadActual > 0 ? 'disponible' : producto.estado,
            updatedAt: ahora(),
          };
          const movimiento: Movimiento = {
            id: crypto.randomUUID(), empresaId, establecimientoId: albaran.establecimientoId,
            materiaPrimaId: '', loteId: producto.id, unidad: producto.unidad, tipo: 'entrada', subtipo: 'ajuste',
            cantidad: linea.cantidad, cantidadAnterior: producto.cantidadActual, cantidadPosterior: cantidadActual,
            motivo: `Cancelación del pedido ${anterior.numero}: devolución de stock del albarán ${albaran.numero}`,
            responsable: responsable.trim(), destino: albaran.clienteNombre, referencia: albaran.numero,
            productoTerminadoId: producto.id, elaboracionId: producto.elaboracionId,
            createdAt: ahora(), updatedAt: ahora(),
          };
          const auditoria = {
            id: crypto.randomUUID(), empresaId, establecimientoId: albaran.establecimientoId, entidad: 'productoTerminado', entidadId: producto.id,
            accion: 'update', usuarioId: responsable.trim(), createdAt: ahora(), updatedAt: ahora(),
            cambios: { cantidadActual: { anterior: producto.cantidadActual, posterior: cantidadActual } },
          };
          await Promise.all([
            tx.objectStore('productosTerminados').put(productoActualizado),
            tx.objectStore('movimientos').add(movimiento),
            tx.objectStore('auditLog').add(auditoria),
          ]);
        }
      })();
      await Promise.all([tarea, tx.done]);

      const albaranIdx = albaranes.findIndex(a => a.id === albaran.id);
      albaranes[albaranIdx] = { ...albaran, estado: 'cancelado', updatedAt: ahora() };
    }
    await guardarLista(CLAVE_ALBARANES, empresaId, albaranes);

    const actualizada: PedidoVenta = { ...anterior, estado: 'cancelado', updatedAt: ahora() };
    pedidos[idx] = actualizada;
    await guardarLista(CLAVE_PEDIDOS, empresaId, pedidos);
    await registrarAccion({
      empresaId, establecimientoId: anterior.establecimientoId, entidad: 'pedidoVenta', entidadId: id,
      accion: 'delete', motivo: `Pedido ${anterior.numero} cancelado: ${motivo.trim()}`, responsable: responsable.trim(),
      cambios: { estado: { anterior: anterior.estado, posterior: 'cancelado' } },
    });
    return actualizada;
  }

  /* ---------- Albaranes de venta ---------- */

  async listarAlbaranes(): Promise<AlbaranVenta[]> {
    const empresaId = await empresaIdActual();
    const { incluye } = await ambitoInventario();
    const albaranes = await leerLista<AlbaranVenta>(CLAVE_ALBARANES, empresaId);
    return albaranes.filter(a => incluyeDocumento(incluye, a))
      .sort((a, b) => b.fecha.localeCompare(a.fecha));
  }

  async obtenerAlbaran(id: string): Promise<AlbaranVenta | undefined> {
    const empresaId = await empresaIdActual();
    const albaranes = await leerLista<AlbaranVenta>(CLAVE_ALBARANES, empresaId);
    return albaranes.find(a => a.id === id);
  }

  /**
   * Crea un albarán de venta a partir de un pedido (o directamente).
   * Descuenta la cantidad entregada del stock de productos terminados.
   */
  async crearAlbaran(datos: {
    establecimientoId: string;
    pedidoId?: string;
    clienteId: string;
    fecha: string;
    lineas: { productoTerminadoId: string; elaboracionId?: string; nombreProducto: string; loteProducto: string; cantidad: number; unidad: string }[];
    notas?: string;
    responsable: string;
  }): Promise<AlbaranVenta> {
    if (!datos.clienteId) throw new Error('Selecciona un cliente.');
    if (!datos.lineas.length) throw new Error('Añade al menos una línea al albarán.');
    for (const l of datos.lineas) {
      if (!Number.isFinite(l.cantidad) || l.cantidad <= 0) throw new Error(`La cantidad de ${l.nombreProducto} debe ser positiva.`);
    }
    const empresaId = await empresaIdActual();
    const establecimientoId = await establecimientoEfectivo(datos.establecimientoId);
    const db = await getDB();

    // Leer datos actuales dentro del mismo contexto de transacción
    const [albaranes, pedidos, cliente] = await Promise.all([
      leerLista<AlbaranVenta>(CLAVE_ALBARANES, empresaId),
      leerLista<PedidoVenta>(CLAVE_PEDIDOS, empresaId),
      this.obtenerCliente(datos.clienteId),
    ]);
    if (!cliente) throw new Error('El cliente seleccionado ya no existe.');

    // Si viene de un pedido, validar que las cantidades no superen lo pendiente
    let pedidoOrigen: PedidoVenta | undefined;
    if (datos.pedidoId) {
      pedidoOrigen = pedidos.find(p => p.id === datos.pedidoId);
      if (!pedidoOrigen) throw new Error('El pedido de origen no existe.');
      if (pedidoOrigen.clienteId !== datos.clienteId) throw new Error('El cliente del albarán no coincide con el del pedido.');
      for (const linea of datos.lineas) {
        const lineaPedido = pedidoOrigen.lineas.find(l => l.productoTerminadoId === linea.productoTerminadoId);
        if (!lineaPedido) throw new Error(`El producto ${linea.nombreProducto} no está en el pedido.`);
        if (linea.cantidad > lineaPedido.pendiente) {
          throw new Error(`La cantidad de ${linea.nombreProducto} (${linea.cantidad}) supera lo pendiente de entregar (${lineaPedido.pendiente}).`);
        }
      }
    }

    const albaran: AlbaranVenta = {
      id: crypto.randomUUID(),
      empresaId,
      establecimientoId,
      numero: siguienteNumero(albaranes, 'ALB'),
      pedidoId: datos.pedidoId || undefined,
      clienteId: datos.clienteId,
      clienteNombre: cliente.nombre,
      fecha: datos.fecha,
      estado: 'emitido',
      lineas: datos.lineas.map(l => ({
        id: crypto.randomUUID(),
        productoTerminadoId: l.productoTerminadoId,
        elaboracionId: l.elaboracionId || undefined,
        nombreProducto: l.nombreProducto,
        loteProducto: l.loteProducto,
        cantidad: l.cantidad,
        unidad: l.unidad,
      })),
      notas: datos.notas?.trim() || undefined,
      responsable: datos.responsable.trim(),
      createdAt: ahora(), updatedAt: ahora(),
    };

    const ahoraStr = ahora();

    // Transacción única: descuento de stock + movimientos + auditoría +
    // guardado del albarán y actualización del pedido de origen.
    const tx = db.transaction(['configuracion', 'productosTerminados', 'movimientos', 'auditLog'] as const, 'readwrite');
    const tarea = (async () => {
      // 1. Descontar stock de productos terminados
      for (const linea of albaran.lineas) {
        const producto = await tx.objectStore('productosTerminados').get(linea.productoTerminadoId);
        if (!producto || producto.deletedAt || producto.empresaId !== empresaId) {
          throw new Error(`No se encontró el producto terminado ${linea.nombreProducto}.`);
        }
        if (producto.estado === 'retirado') {
          throw new Error(`El producto ${linea.nombreProducto} está retirado y no se puede entregar.`);
        }
        if (linea.cantidad > producto.cantidadActual) {
          throw new Error(`Stock insuficiente de ${linea.nombreProducto} (lote ${producto.numeroLote}): disponible ${producto.cantidadActual} ${producto.unidad}, solicitado ${linea.cantidad}.`);
        }
        const cantidadActual = redondear(producto.cantidadActual - linea.cantidad);
        const productoActualizado: ProductoTerminado = { ...producto, cantidadActual, estado: cantidadActual === 0 ? 'vendido' : producto.estado, updatedAt: ahoraStr };
        const movimiento: Movimiento = {
          id: crypto.randomUUID(), empresaId, establecimientoId,
          materiaPrimaId: '', loteId: producto.id, unidad: producto.unidad, tipo: 'salida', subtipo: 'venta',
          cantidad: -linea.cantidad, cantidadAnterior: producto.cantidadActual, cantidadPosterior: cantidadActual,
          motivo: `Albarán de venta ${albaran.numero} - entrega a ${cliente.nombre}`, responsable: datos.responsable.trim(),
          destino: cliente.nombre, referencia: albaran.numero, productoTerminadoId: producto.id, elaboracionId: producto.elaboracionId,
          fecha: datos.fecha, createdAt: ahoraStr, updatedAt: ahoraStr,
        };
        const auditoria = {
          id: crypto.randomUUID(), empresaId, establecimientoId, entidad: 'productoTerminado', entidadId: producto.id,
          accion: 'update', usuarioId: datos.responsable.trim(), createdAt: ahoraStr, updatedAt: ahoraStr,
          cambios: { cantidadActual: { anterior: producto.cantidadActual, posterior: cantidadActual } },
        };
        await Promise.all([
          tx.objectStore('productosTerminados').put(productoActualizado),
          tx.objectStore('movimientos').add(movimiento),
          tx.objectStore('auditLog').add(auditoria),
        ]);
      }

      // 2. Guardar el albarán en configuracion (misma transacción)
      const albaranesExistentes = await tx.objectStore('configuracion').getAllFromIndex('by-empresa-clave', [empresaId, CLAVE_ALBARANES]);
      const registroAlbaranExistente = albaranesExistentes.find(r => !r.deletedAt);
      await tx.objectStore('configuracion').put({
        id: registroAlbaranExistente?.id ?? crypto.randomUUID(),
        empresaId, clave: CLAVE_ALBARANES,
        valor: JSON.stringify([...albaranes, albaran]),
        descripcion: `Módulo de ventas: ${CLAVE_ALBARANES}`,
        createdAt: registroAlbaranExistente?.createdAt ?? ahoraStr, updatedAt: ahoraStr,
      });

      // 3. Actualizar pendiente del pedido de origen (misma transacción)
      if (pedidoOrigen) {
        const pedidosActualizados = pedidos.map(p =>
          p.id === pedidoOrigen.id ? recalcularPedido(p, albaran, 1) : p);
        const pedidosExistentes = await tx.objectStore('configuracion').getAllFromIndex('by-empresa-clave', [empresaId, CLAVE_PEDIDOS]);
        const registroPedidosExistente = pedidosExistentes.find(r => !r.deletedAt);
        await tx.objectStore('configuracion').put({
          id: registroPedidosExistente?.id ?? crypto.randomUUID(),
          empresaId, clave: CLAVE_PEDIDOS,
          valor: JSON.stringify(pedidosActualizados),
          descripcion: `Módulo de ventas: ${CLAVE_PEDIDOS}`,
          createdAt: registroPedidosExistente?.createdAt ?? ahoraStr, updatedAt: ahoraStr,
        });
      }
    })();
    await Promise.all([tarea, tx.done]);

    await registrarAccion({
      empresaId, establecimientoId, entidad: 'albaranVenta', entidadId: albaran.id,
      accion: 'create', motivo: `Albarán ${albaran.numero} emitido para ${cliente.nombre}`, responsable: datos.responsable.trim(),
      cambios: { numero: { anterior: null, posterior: albaran.numero }, cliente: { anterior: null, posterior: cliente.nombre } },
    });
    return albaran;
  }

  async entregarAlbaran(id: string, responsable: string): Promise<AlbaranVenta> {
    const empresaId = await empresaIdActual();
    const albaranes = await leerLista<AlbaranVenta>(CLAVE_ALBARANES, empresaId);
    const idx = albaranes.findIndex(a => a.id === id);
    if (idx < 0) throw new Error('No se encontró el albarán.');
    const anterior = albaranes[idx];
    if (anterior.estado !== 'emitido') throw new Error('Solo se pueden entregar albaranes emitidos.');
    const actualizada: AlbaranVenta = { ...anterior, estado: 'entregado', updatedAt: ahora() };
    albaranes[idx] = actualizada;
    await guardarLista(CLAVE_ALBARANES, empresaId, albaranes);
    await registrarAccion({
      empresaId, establecimientoId: anterior.establecimientoId, entidad: 'albaranVenta', entidadId: id,
      accion: 'update', motivo: `Albarán ${anterior.numero} marcado como entregado`, responsable: responsable.trim(),
      cambios: { estado: { anterior: anterior.estado, posterior: 'entregado' } },
    });
    return actualizada;
  }

  async cancelarAlbaran(id: string, motivo: string, responsable: string): Promise<AlbaranVenta> {
    if (!motivo.trim()) throw new Error('Indica el motivo de la cancelación.');
    const empresaId = await empresaIdActual();
    const albaranes = await leerLista<AlbaranVenta>(CLAVE_ALBARANES, empresaId);
    const idx = albaranes.findIndex(a => a.id === id);
    if (idx < 0) throw new Error('No se encontró el albarán.');
    const anterior = albaranes[idx];
    if (anterior.estado === 'entregado') throw new Error('No se puede cancelar un albarán ya entregado.');
    if (anterior.estado === 'cancelado') throw new Error('El albarán ya está cancelado.');

    // No se puede cancelar un albarán que ya tiene una factura emitida.
    const facturas = await leerLista<FacturaVenta>(CLAVE_FACTURAS, empresaId);
    const facturaAsociada = facturas.find(f => f.albaranId === id && !f.deletedAt);
    if (facturaAsociada) {
      throw new Error(`No se puede cancelar el albarán ${anterior.numero} porque tiene la factura ${facturaAsociada.numero} emitida.`);
    }

    // Devolver el stock descontado al emitir el albarán (movimiento de entrada
    // compensatorio) y reactivar el producto si estaba vendido.
    const db = await getDB();
    const tx = db.transaction(['productosTerminados', 'movimientos', 'auditLog'] as const, 'readwrite');
    const tarea = (async () => {
      for (const linea of anterior.lineas) {
        const producto = await tx.objectStore('productosTerminados').get(linea.productoTerminadoId);
        if (!producto || producto.deletedAt || producto.empresaId !== empresaId) continue;
        const cantidadActual = redondear(producto.cantidadActual + linea.cantidad);
        const productoActualizado: ProductoTerminado = {
          ...producto, cantidadActual,
          estado: producto.estado === 'vendido' && cantidadActual > 0 ? 'disponible' : producto.estado,
          updatedAt: ahora(),
        };
        const movimiento: Movimiento = {
          id: crypto.randomUUID(), empresaId, establecimientoId: anterior.establecimientoId,
          materiaPrimaId: '', loteId: producto.id, unidad: producto.unidad, tipo: 'entrada', subtipo: 'ajuste',
          cantidad: linea.cantidad, cantidadAnterior: producto.cantidadActual, cantidadPosterior: cantidadActual,
          motivo: `Cancelación del albarán ${anterior.numero}: devolución de stock (${motivo.trim()})`,
          responsable: responsable.trim(), destino: anterior.clienteNombre, referencia: anterior.numero,
          productoTerminadoId: producto.id, elaboracionId: producto.elaboracionId,
          createdAt: ahora(), updatedAt: ahora(),
        };
        const auditoria = {
          id: crypto.randomUUID(), empresaId, establecimientoId: anterior.establecimientoId, entidad: 'productoTerminado', entidadId: producto.id,
          accion: 'update', usuarioId: responsable.trim(), createdAt: ahora(), updatedAt: ahora(),
          cambios: { cantidadActual: { anterior: producto.cantidadActual, posterior: cantidadActual } },
        };
        await Promise.all([
          tx.objectStore('productosTerminados').put(productoActualizado),
          tx.objectStore('movimientos').add(movimiento),
          tx.objectStore('auditLog').add(auditoria),
        ]);
      }
    })();
    await Promise.all([tarea, tx.done]);

    const actualizada: AlbaranVenta = { ...anterior, estado: 'cancelado', updatedAt: ahora() };
    albaranes[idx] = actualizada;
    await guardarLista(CLAVE_ALBARANES, empresaId, albaranes);

    // Liberar lo pendiente en el pedido de origen
    if (anterior.pedidoId) {
      const pedidos = await leerLista<PedidoVenta>(CLAVE_PEDIDOS, empresaId);
      const pedidosActualizados = pedidos.map(p =>
        p.id === anterior.pedidoId ? recalcularPedido(p, anterior, -1) : p);
      await guardarLista(CLAVE_PEDIDOS, empresaId, pedidosActualizados);
    }

    await registrarAccion({
      empresaId, establecimientoId: anterior.establecimientoId, entidad: 'albaranVenta', entidadId: id,
      accion: 'delete', motivo: `Albarán ${anterior.numero} cancelado: ${motivo.trim()}`, responsable: responsable.trim(),
      cambios: { estado: { anterior: anterior.estado, posterior: 'cancelado' } },
    });
    return actualizada;
  }

  /* ---------- Facturas de venta ---------- */

  async listarFacturas(): Promise<FacturaVenta[]> {
    const empresaId = await empresaIdActual();
    const { incluye } = await ambitoInventario();
    const facturas = await leerLista<FacturaVenta>(CLAVE_FACTURAS, empresaId);
    return facturas.filter(f => incluyeDocumento(incluye, f))
      .sort((a, b) => b.fecha.localeCompare(a.fecha));
  }

  async obtenerFactura(id: string): Promise<FacturaVenta | undefined> {
    const empresaId = await empresaIdActual();
    const facturas = await leerLista<FacturaVenta>(CLAVE_FACTURAS, empresaId);
    return facturas.find(f => f.id === id);
  }

  /**
   * Crea una factura de venta a partir de un albarán (o directamente).
   */
  async crearFactura(datos: {
    establecimientoId: string;
    albaranId?: string;
    pedidoId?: string;
    clienteId: string;
    fecha: string;
    fechaVencimiento?: string;
    serie?: string;
    lineas: { productoTerminadoId?: string; elaboracionId?: string; loteProducto?: string; albaranLineaId?: string; nombreProducto: string; cantidad: number; unidad: string; precioUnitario: number; iva: number; descuento: number }[];
    notas?: string;
    responsable: string;
  }): Promise<FacturaVenta> {
    if (!datos.clienteId) throw new Error('Selecciona un cliente.');
    if (!datos.lineas.length) throw new Error('Añade al menos una línea a la factura.');
    for (const l of datos.lineas) {
      if (!Number.isFinite(l.cantidad) || l.cantidad <= 0) throw new Error(`La cantidad de ${l.nombreProducto} debe ser positiva.`);
      if (!Number.isFinite(l.precioUnitario) || l.precioUnitario < 0) throw new Error(`El precio unitario de ${l.nombreProducto} no puede ser negativo.`);
    }
    const empresaId = await empresaIdActual();
    const establecimientoId = await establecimientoEfectivo(datos.establecimientoId);
    const facturas = await leerLista<FacturaVenta>(CLAVE_FACTURAS, empresaId);
    const cliente = await this.obtenerCliente(datos.clienteId);
    if (!cliente) throw new Error('El cliente seleccionado ya no existe.');

    let albaranOrigen: AlbaranVenta | undefined;
    if (datos.albaranId) {
      const albaranes = await leerLista<AlbaranVenta>(CLAVE_ALBARANES, empresaId);
      albaranOrigen = albaranes.find(a => a.id === datos.albaranId);
      if (!albaranOrigen) throw new Error('El albarán de origen no existe.');
      if (albaranOrigen.clienteId !== datos.clienteId) throw new Error('El cliente de la factura no coincide con el del albarán.');
      // Validar que las cantidades facturadas no superen lo entregado en el albarán.
      for (const linea of datos.lineas) {
        const lineaAlbaran = albaranOrigen.lineas.find(la => la.productoTerminadoId === linea.productoTerminadoId);
        if (!lineaAlbaran) {
          throw new Error(`El producto ${linea.nombreProducto} no está en el albarán ${albaranOrigen.numero}.`);
        }
        if (linea.cantidad > lineaAlbaran.cantidad) {
          throw new Error(`La cantidad de ${linea.nombreProducto} (${linea.cantidad}) supera lo entregado en el albarán ${albaranOrigen.numero} (${lineaAlbaran.cantidad}).`);
        }
      }
    }

    const lineas: LineaFactura[] = datos.lineas.map(l => {
      const importe = redondear(l.cantidad * l.precioUnitario * (1 - l.descuento / 100));
      const importeIva = redondear(importe * l.iva / 100);
      // Trazabilidad en cascada: si la línea no trae elaboración/lote, se heredan
      // de la línea del albarán de origen con el mismo producto terminado.
      const lineaAlbaran = albaranOrigen?.lineas.find(la =>
        (l.albaranLineaId && la.id === l.albaranLineaId) ||
        (l.productoTerminadoId && la.productoTerminadoId === l.productoTerminadoId));
      return {
        id: crypto.randomUUID(),
        productoTerminadoId: l.productoTerminadoId || lineaAlbaran?.productoTerminadoId || undefined,
        elaboracionId: l.elaboracionId || lineaAlbaran?.elaboracionId || undefined,
        loteProducto: l.loteProducto || lineaAlbaran?.loteProducto || undefined,
        albaranLineaId: lineaAlbaran?.id || l.albaranLineaId || undefined,
        nombreProducto: l.nombreProducto,
        cantidad: l.cantidad,
        unidad: l.unidad,
        precioUnitario: l.precioUnitario,
        iva: l.iva,
        descuento: l.descuento,
        importe,
        importeIva,
        total: redondear(importe + importeIva),
      };
    });

    const baseImponible = redondear(lineas.reduce((s, l) => s + l.importe, 0));
    const cuotaIva = redondear(lineas.reduce((s, l) => s + l.importeIva, 0));
    const total = redondear(baseImponible + cuotaIva);

    const factura: FacturaVenta = {
      id: crypto.randomUUID(),
      empresaId,
      establecimientoId,
      numero: siguienteNumero(facturas, 'FAC'),
      serie: datos.serie || undefined,
      fecha: datos.fecha,
      fechaVencimiento: datos.fechaVencimiento || undefined,
      clienteId: datos.clienteId,
      clienteNombre: cliente.nombre,
      clienteCif: cliente.cif || undefined,
      clienteDireccion: cliente.direccion || undefined,
      estado: 'emitida',
      albaranId: datos.albaranId || undefined,
      pedidoId: datos.pedidoId || undefined,
      lineas,
      baseImponible,
      cuotaIva,
      total,
      notas: datos.notas?.trim() || undefined,
      responsable: datos.responsable.trim(),
      createdAt: ahora(), updatedAt: ahora(),
    };

    await guardarLista(CLAVE_FACTURAS, empresaId, [...facturas, factura]);

    // Si viene de albarán, marcar pedido como facturado si todas las líneas están entregadas
    if (albaranOrigen?.pedidoId) {
      const pedidos = await leerLista<PedidoVenta>(CLAVE_PEDIDOS, empresaId);
      const idx = pedidos.findIndex(p => p.id === albaranOrigen.pedidoId);
      if (idx >= 0) {
        const p = pedidos[idx];
        const todoEntregado = p.lineas.every(l => l.pendiente <= 0);
        if (todoEntregado) {
          p.estado = 'facturado';
          p.updatedAt = ahora();
          pedidos[idx] = p;
          await guardarLista(CLAVE_PEDIDOS, empresaId, pedidos);
        }
      }
    }

    await registrarAccion({
      empresaId, establecimientoId, entidad: 'facturaVenta', entidadId: factura.id,
      accion: 'create', motivo: `Factura ${factura.numero} emitida para ${cliente.nombre} por ${factura.total} €`, responsable: datos.responsable.trim(),
      cambios: { numero: { anterior: null, posterior: factura.numero }, total: { anterior: null, posterior: `${factura.total} €` } },
    });
    return factura;
  }

  async pagarFactura(id: string, responsable: string): Promise<FacturaVenta> {
    const empresaId = await empresaIdActual();
    const facturas = await leerLista<FacturaVenta>(CLAVE_FACTURAS, empresaId);
    const idx = facturas.findIndex(f => f.id === id);
    if (idx < 0) throw new Error('No se encontró la factura.');
    const anterior = facturas[idx];
    if (anterior.estado !== 'emitida') throw new Error('Solo se pueden pagar facturas emitidas.');
    const actualizada: FacturaVenta = { ...anterior, estado: 'pagada', updatedAt: ahora() };
    facturas[idx] = actualizada;
    await guardarLista(CLAVE_FACTURAS, empresaId, facturas);
    await registrarAccion({
      empresaId, establecimientoId: anterior.establecimientoId, entidad: 'facturaVenta', entidadId: id,
      accion: 'update', motivo: `Factura ${anterior.numero} pagada`, responsable: responsable.trim(),
      cambios: { estado: { anterior: anterior.estado, posterior: 'pagada' } },
    });
    return actualizada;
  }

  async anularFactura(id: string, motivo: string, responsable: string): Promise<FacturaVenta> {
    if (!motivo.trim()) throw new Error('Indica el motivo de la anulación.');
    const empresaId = await empresaIdActual();
    const facturas = await leerLista<FacturaVenta>(CLAVE_FACTURAS, empresaId);
    const idx = facturas.findIndex(f => f.id === id);
    if (idx < 0) throw new Error('No se encontró la factura.');
    const anterior = facturas[idx];
    if (anterior.estado === 'pagada') throw new Error('No se puede anular una factura ya pagada.');
    if (anterior.estado === 'anulada') throw new Error('La factura ya está anulada.');
    const actualizada: FacturaVenta = { ...anterior, estado: 'anulada', updatedAt: ahora() };
    facturas[idx] = actualizada;
    await guardarLista(CLAVE_FACTURAS, empresaId, facturas);
    await registrarAccion({
      empresaId, establecimientoId: anterior.establecimientoId, entidad: 'facturaVenta', entidadId: id,
      accion: 'delete', motivo: `Factura ${anterior.numero} anulada: ${motivo.trim()}`, responsable: responsable.trim(),
      cambios: { estado: { anterior: anterior.estado, posterior: 'anulada' } },
    });
    return actualizada;
  }

  /* ---------- Resumen / dashboard ---------- */

  async resumenVentas(): Promise<{
    totalClientes: number;
    totalPedidos: number;
    pedidosBorrador: number;
    pedidosConfirmados: number;
    totalAlbaranes: number;
    albaranesPendientes: number;
    totalFacturas: number;
    facturasPendientes: number;
    facturacionTotal: number;
  }> {
    const [clientes, pedidos, albaranes, facturas] = await Promise.all([
      this.listarClientes(),
      this.listarPedidos(),
      this.listarAlbaranes(),
      this.listarFacturas(),
    ]);
    const facturacionTotal = redondear(facturas.filter(f => f.estado === 'emitida' || f.estado === 'pagada').reduce((s, f) => s + f.total, 0));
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
  }
}

export const ventaService = new VentaService();

/* ============================================================================
   FORMATORES DE MONEDA
   ============================================================================ */

export const formatoMoneda = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
export const formatoNumero = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
