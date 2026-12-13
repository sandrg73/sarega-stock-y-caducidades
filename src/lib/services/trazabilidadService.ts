import { getDB } from '@/db/connection';
import type { Documento, Elaboracion, Entrada, Establecimiento, Lote, MateriaPrima, Movimiento, ProductoTerminado, Proveedor } from '@/db/schema';
import { ambitoInventario } from './empresaHelper';
import { etiquetaMovimiento, fechaMovimiento } from './movimientoService';
import { stockService } from '@/services/stockService';
import { registrarAccion } from './auditoriaService';

/** Nodo de la cadena de trazabilidad (un eslabón del grafo). */
export interface NodoTrazabilidad {
  tipo: 'proveedor' | 'documento' | 'recepcion' | 'materiaPrima' | 'lote' | 'movimiento' | 'elaboracion' | 'productoTerminado' | 'destino';
  id: string;
  titulo: string;
  detalle: string;
  fecha?: string;
  cantidad?: number;
  unidad?: string;
  estado?: string;
}

export interface CadenaLote {
  lote: Lote;
  proveedor?: Proveedor;
  documento?: Documento;
  recepcion?: Entrada;
  materiaPrima?: MateriaPrima;
  establecimiento?: Establecimiento;
  movimientos: Movimiento[];
  elaboraciones: Elaboracion[];
  productosTerminados: ProductoTerminado[];
  destinos: { texto: string; cantidad: number; unidad: string; fecha?: string }[];
  nodos: NodoTrazabilidad[];
  huerfanos: string[];
}

export interface ResultadoBusqueda {
  lote: Lote;
  producto: string;
  proveedor: string;
  establecimiento: string;
  documento: string;
  fechaEntrada: string;
  fechaCaducidad: string;
  estado: string;
  coincidencias: string[];
}

export interface InformeTrazabilidad {
  generadoEn: string;
  totalLotes: number;
  conProveedor: number;
  conDocumento: number;
  conRecepcion: number;
  conMovimientos: number;
  enElaboraciones: number;
  vendidos: number;
  huerfanos: { lote: string; problema: string }[];
  porProveedor: { proveedor: string; lotes: number; unidades: number }[];
  porEstablecimiento: { establecimiento: string; lotes: number; unidades: number }[];
  porDestino: { destino: string; cantidad: number; unidad: string }[];
}

export interface AlcanceRetirada {
  loteOrigen: Lote;
  lotesAfectados: Lote[];
  elaboraciones: Elaboracion[];
  productosTerminados: ProductoTerminado[];
  clientes: { cliente: string; cantidad: number; unidad: string; fecha?: string }[];
  stockEnRiesgo: { loteId: string; numeroLote: string; producto: string; cantidad: number; unidad: string; establecimiento: string }[];
  stockProductoTerminado: { productoId: string; nombre: string; numeroLote: string; cantidad: number; unidad: string }[];
  valorEnRiesgo: number;
  sinCoste: number;
}

/** Resultado de ejecutar una retirada guiada (módulo de trazabilidad). */
export interface ResultadoRetirada {
  alcance: AlcanceRetirada;
  lotesBloqueados: string[];
  lotesRetirados: string[];
  productosRetirados: string[];
  movimientos: Movimiento[];
}

const normalizar = (s: string) => s.toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export class TrazabilidadService {
  private async ambito() {
    const ambito = await ambitoInventario();
    if (!ambito.empresa) throw new Error('Crea o selecciona una empresa en Empresas y establecimientos.');
    return { ...ambito, empresaId: ambito.empresa.id };
  }

  private async cargarTodo() {
    const { empresaId, incluye } = await this.ambito();
    const db = await getDB();
    const [lotes, movimientos, documentos, entradas, proveedores, materias, establecimientos, productos, elaboraciones] = await Promise.all([
      db.getAllFromIndex('lotes', 'by-empresa', empresaId),
      db.getAllFromIndex('movimientos', 'by-empresa', empresaId),
      db.getAllFromIndex('documentos', 'by-empresa', empresaId),
      db.getAllFromIndex('entradas', 'by-empresa', empresaId),
      db.getAllFromIndex('proveedores', 'by-empresa', empresaId),
      db.getAllFromIndex('materiasPrimas', 'by-empresa', empresaId),
      db.getAllFromIndex('establecimientos', 'by-empresa', empresaId),
      db.getAllFromIndex('productosTerminados', 'by-empresa', empresaId),
      db.getAllFromIndex('elaboraciones', 'by-empresa', empresaId),
    ]);
    const visibles = <T extends { deletedAt?: string }>(arr: T[]) => arr.filter(x => !x.deletedAt);
    return {
      lotes: visibles(lotes).filter(incluye),
      movimientos: visibles(movimientos).filter(incluye),
      documentos: visibles(documentos).filter(incluye),
      entradas: visibles(entradas).filter(incluye),
      proveedores: visibles(proveedores),
      materias: visibles(materias),
      establecimientos: visibles(establecimientos),
      productos: visibles(productos).filter(incluye),
      elaboraciones: visibles(elaboraciones).filter(incluye),
    };
  }

  /** Construye la cadena completa de un lote: proveedor → documento → recepción → lote → movimientos → elaboración → producto → destino. */
  async cadenaDeLote(loteId: string): Promise<CadenaLote> {
    const datos = await this.cargarTodo();
    const lote = datos.lotes.find(l => l.id === loteId);
    if (!lote) throw new Error('No se encontró el lote en el ámbito actual.');
    return this.construirCadena(lote, datos);
  }

  private construirCadena(lote: Lote, datos: Awaited<ReturnType<TrazabilidadService['cargarTodo']>>): CadenaLote {
    const proveedor = lote.proveedorId ? datos.proveedores.find(p => p.id === lote.proveedorId) : undefined;
    const documento = lote.documentoEntradaId ? datos.documentos.find(d => d.id === lote.documentoEntradaId) : undefined;
    const recepcion = lote.entradaId
      ? datos.entradas.find(e => e.id === lote.entradaId)
      : datos.entradas.find(e => e.loteId === lote.id);
    const materiaPrima = datos.materias.find(m => m.id === lote.materiaPrimaId);
    const establecimiento = datos.establecimientos.find(e => e.id === lote.establecimientoId);
    const movimientos = datos.movimientos
      .filter(m => m.loteId === lote.id)
      .sort((a, b) => fechaMovimiento(a).localeCompare(fechaMovimiento(b)));
    const elaboraciones = datos.elaboraciones.filter(el => el.ingredientes.some(i => i.loteId === lote.id));
    const productosTerminados = datos.productos.filter(p => elaboraciones.some(el => el.id === p.elaboracionId));
    const destinos = movimientos
      .filter(m => m.destino)
      .map(m => ({ texto: m.destino as string, cantidad: Math.abs(m.cantidad), unidad: m.unidad, fecha: fechaMovimiento(m) }));

    const huerfanos: string[] = [];
    if (!proveedor && lote.proveedorId) huerfanos.push('El proveedor vinculado ya no existe.');
    if (!documento && lote.documentoEntradaId) huerfanos.push('El documento de entrada vinculado ya no existe.');
    if (!recepcion && lote.entradaId) huerfanos.push('La recepción vinculada ya no existe.');
    if (!materiaPrima) huerfanos.push('La materia prima del lote no está disponible.');
    if (!establecimiento) huerfanos.push('El establecimiento del lote no está disponible.');
    if (movimientos.some(m => m.loteDestinoId && !datos.lotes.some(l => l.id === m.loteDestinoId))) huerfanos.push('Hay un traslado cuyo lote destino no existe.');
    if (elaboraciones.some(el => !datos.productos.some(p => p.id === el.productoTerminadoId))) huerfanos.push('Hay una elaboración sin producto terminado asociado.');

    const nodos: NodoTrazabilidad[] = [];
    if (proveedor) nodos.push({ tipo: 'proveedor', id: proveedor.id, titulo: proveedor.nombre, detalle: [proveedor.cif ? `CIF ${proveedor.cif}` : null, proveedor.registroSanitario ? `RS ${proveedor.registroSanitario}` : null].filter(Boolean).join(' · ') || 'Proveedor' });
    if (documento) nodos.push({ tipo: 'documento', id: documento.id, titulo: `${documento.tipo === 'factura' ? 'Factura' : documento.tipo === 'albaran' ? 'Albarán' : 'Documento'} ${documento.numero}`, detalle: documento.descripcion ?? '', fecha: documento.fecha });
    if (recepcion) nodos.push({ tipo: 'recepcion', id: recepcion.id, titulo: `Recepción ${recepcion.loteInterno}`, detalle: `Lote fabricante ${recepcion.numeroLoteFabricante} · ${recepcion.numeroFacturaAlbaran}`, fecha: recepcion.fechaEntrada, cantidad: recepcion.cantidadRecibida, unidad: recepcion.unidad, estado: recepcion.resultadoControl });
    if (materiaPrima) nodos.push({ tipo: 'materiaPrima', id: materiaPrima.id, titulo: materiaPrima.nombre, detalle: [materiaPrima.categoria, materiaPrima.marca].filter(Boolean).join(' · ') || 'Materia prima' });
    nodos.push({ tipo: 'lote', id: lote.id, titulo: `Lote ${lote.numeroLote}`, detalle: `Vence ${lote.fechaCaducidad}${lote.tipoFecha === 'consumo_preferente' ? ' (consumo preferente)' : ''}${establecimiento ? ` · ${establecimiento.nombre}` : ''}`, fecha: lote.fechaEntrada, cantidad: lote.cantidadActual, unidad: lote.unidad, estado: lote.estadoSanitario ?? lote.estado });
    for (const m of movimientos) {
      nodos.push({ tipo: 'movimiento', id: m.id, titulo: etiquetaMovimiento(m), detalle: [m.motivo, m.destino ? `Destino: ${m.destino}` : null, m.responsable ? `Responsable: ${m.responsable}` : null].filter(Boolean).join(' · '), fecha: fechaMovimiento(m), cantidad: m.cantidad, unidad: m.unidad });
    }
    for (const el of elaboraciones) {
      nodos.push({ tipo: 'elaboracion', id: el.id, titulo: `Elaboración · Lote producto ${el.numeroLoteProducto}`, detalle: `Responsable: ${el.responsable}`, fecha: el.fecha, cantidad: el.cantidadProducida, unidad: el.unidadProducto });
    }
    for (const p of productosTerminados) {
      nodos.push({ tipo: 'productoTerminado', id: p.id, titulo: `${p.nombre} · Lote ${p.numeroLote}`, detalle: p.cliente ? `Cliente: ${p.cliente}` : 'Producto terminado', fecha: p.fechaElaboracion, cantidad: p.cantidadActual, unidad: p.unidad, estado: p.estado });
    }
    for (const d of destinos) {
      nodos.push({ tipo: 'destino', id: `destino-${d.texto}-${d.fecha ?? ''}`, titulo: d.texto, detalle: 'Destino final', fecha: d.fecha, cantidad: d.cantidad, unidad: d.unidad });
    }

    return { lote, proveedor, documento, recepcion, materiaPrima, establecimiento, movimientos, elaboraciones, productosTerminados, destinos, nodos, huerfanos };
  }

  /** Buscador general por lote, producto, proveedor, factura, albarán, fecha, cliente o establecimiento. */
  async buscar(termino: string): Promise<ResultadoBusqueda[]> {
    const datos = await this.cargarTodo();
    const q = normalizar(termino.trim());
    const resultados: ResultadoBusqueda[] = [];
    for (const lote of datos.lotes) {
      const cadena = this.construirCadena(lote, datos);
      const campos: [string, string][] = [
        ['Lote', lote.numeroLote],
        ['Producto', cadena.materiaPrima?.nombre ?? ''],
        ['Proveedor', cadena.proveedor?.nombre ?? ''],
        ['Documento', cadena.documento ? `${cadena.documento.tipo} ${cadena.documento.numero}` : ''],
        ['Factura/albarán', cadena.recepcion?.numeroFacturaAlbaran ?? ''],
        ['Lote fabricante', cadena.recepcion?.numeroLoteFabricante ?? ''],
        ['Fecha de entrada', lote.fechaEntrada],
        ['Fecha de vencimiento', lote.fechaCaducidad],
        ['Establecimiento', cadena.establecimiento?.nombre ?? ''],
        ['Cliente/destino', cadena.destinos.map(d => d.texto).join(' ')],
        ['Producto terminado', cadena.productosTerminados.map(p => `${p.nombre} ${p.numeroLote}`).join(' ')],
      ];
      const coincidencias = q ? campos.filter(([, v]) => normalizar(v).includes(q)).map(([k]) => k) : [];
      if (!q || coincidencias.length) {
        resultados.push({
          lote,
          producto: cadena.materiaPrima?.nombre ?? 'Producto no disponible',
          proveedor: cadena.proveedor?.nombre ?? 'Sin proveedor',
          establecimiento: cadena.establecimiento?.nombre ?? 'Sin establecimiento',
          documento: cadena.documento ? `${cadena.documento.tipo === 'factura' ? 'Factura' : 'Albarán'} ${cadena.documento.numero}` : (cadena.recepcion?.numeroFacturaAlbaran ?? 'Sin documento'),
          fechaEntrada: lote.fechaEntrada,
          fechaCaducidad: lote.fechaCaducidad,
          estado: lote.estadoSanitario ?? lote.estado,
          coincidencias,
        });
      }
    }
    return resultados.sort((a, b) => b.fechaEntrada.localeCompare(a.fechaEntrada));
  }

  /** Informe específico de trazabilidad: cobertura de la cadena, huérfanos y destinos. */
  async informe(): Promise<InformeTrazabilidad> {
    const datos = await this.cargarTodo();
    const cadenas = datos.lotes.map(l => this.construirCadena(l, datos));
    const porProveedor = new Map<string, { proveedor: string; lotes: number; unidades: number }>();
    const porEstablecimiento = new Map<string, { establecimiento: string; lotes: number; unidades: number }>();
    const porDestino = new Map<string, { destino: string; cantidad: number; unidad: string }>();
    const huerfanos: { lote: string; problema: string }[] = [];
    for (const c of cadenas) {
      const prov = c.proveedor?.nombre ?? 'Sin proveedor';
      const accP = porProveedor.get(prov) ?? { proveedor: prov, lotes: 0, unidades: 0 };
      accP.lotes += 1; accP.unidades += c.lote.cantidadActual; porProveedor.set(prov, accP);
      const est = c.establecimiento?.nombre ?? 'Sin establecimiento';
      const accE = porEstablecimiento.get(est) ?? { establecimiento: est, lotes: 0, unidades: 0 };
      accE.lotes += 1; accE.unidades += c.lote.cantidadActual; porEstablecimiento.set(est, accE);
      for (const d of c.destinos) {
        const clave = `${d.texto}|${d.unidad}`;
        const accD = porDestino.get(clave) ?? { destino: d.texto, cantidad: 0, unidad: d.unidad };
        accD.cantidad += d.cantidad; porDestino.set(clave, accD);
      }
      for (const h of c.huerfanos) huerfanos.push({ lote: c.lote.numeroLote, problema: h });
    }
    return {
      generadoEn: new Date().toISOString(),
      totalLotes: cadenas.length,
      conProveedor: cadenas.filter(c => c.proveedor).length,
      conDocumento: cadenas.filter(c => c.documento).length,
      conRecepcion: cadenas.filter(c => c.recepcion).length,
      conMovimientos: cadenas.filter(c => c.movimientos.length > 0).length,
      enElaboraciones: cadenas.filter(c => c.elaboraciones.length > 0).length,
      vendidos: cadenas.filter(c => c.destinos.some(d => /cliente/i.test(d.texto))).length,
      huerfanos,
      porProveedor: [...porProveedor.values()].sort((a, b) => b.lotes - a.lotes),
      porEstablecimiento: [...porEstablecimiento.values()].sort((a, b) => b.lotes - a.lotes),
      porDestino: [...porDestino.values()].sort((a, b) => b.cantidad - a.cantidad),
    };
  }

  /**
   * Simulación de retirada: calcula el alcance completo (hacia delante) de un
   * lote sin modificar ningún registro. Incluye lotes derivados por traslado,
   * elaboraciones, productos terminados, clientes y stock en riesgo.
   */
  async simularRetirada(loteId: string): Promise<AlcanceRetirada> {
    const datos = await this.cargarTodo();
    const origen = datos.lotes.find(l => l.id === loteId);
    if (!origen) throw new Error('No se encontró el lote en el ámbito actual.');
    const cadena = this.construirCadena(origen, datos);

    // Lotes derivados por traslado (hacia delante, en cascada)
    const derivados: Lote[] = [];
    const visitados = new Set<string>([origen.id]);
    const cola = [origen.id];
    while (cola.length) {
      const actual = cola.shift() as string;
      for (const m of datos.movimientos.filter(mv => mv.loteId === actual && mv.loteDestinoId)) {
        const destino = datos.lotes.find(l => l.id === m.loteDestinoId);
        if (destino && !visitados.has(destino.id)) { visitados.add(destino.id); derivados.push(destino); cola.push(destino.id); }
      }
      for (const l of datos.lotes.filter(l => l.loteOrigenId === actual)) {
        if (!visitados.has(l.id)) { visitados.add(l.id); derivados.push(l); cola.push(l.id); }
      }
    }

    const clientesMap = new Map<string, { cliente: string; cantidad: number; unidad: string; fecha?: string }>();
    const registrarCliente = (cliente: string, cantidad: number, unidad: string, fecha?: string) => {
      const clave = `${cliente}|${unidad}`;
      const acc = clientesMap.get(clave) ?? { cliente, cantidad: 0, unidad, fecha };
      acc.cantidad += cantidad; clientesMap.set(clave, acc);
    };
    for (const d of cadena.destinos) registrarCliente(d.texto, d.cantidad, d.unidad, d.fecha);
    for (const p of cadena.productosTerminados) {
      const ventas = datos.movimientos.filter(m => m.productoTerminadoId === p.id && m.subtipo === 'venta');
      for (const v of ventas) registrarCliente(v.destino ?? p.cliente ?? 'Cliente', Math.abs(v.cantidad), v.unidad, fechaMovimiento(v));
    }

    const nombreProducto = (l: Lote) => datos.materias.find(m => m.id === l.materiaPrimaId)?.nombre ?? 'Producto no disponible';
    const nombreSede = (id: string) => datos.establecimientos.find(e => e.id === id)?.nombre ?? 'Sin establecimiento';
    const afectados = [origen, ...derivados];
    const stockEnRiesgo = afectados
      .filter(l => l.cantidadActual > 0)
      .map(l => ({ loteId: l.id, numeroLote: l.numeroLote, producto: nombreProducto(l), cantidad: l.cantidadActual, unidad: l.unidad, establecimiento: nombreSede(l.establecimientoId) }));
    const stockProductoTerminado = cadena.productosTerminados
      .filter(p => p.cantidadActual > 0)
      .map(p => ({ productoId: p.id, nombre: p.nombre, numeroLote: p.numeroLote, cantidad: p.cantidadActual, unidad: p.unidad }));

    let valorEnRiesgo = 0, sinCoste = 0;
    for (const l of afectados) {
      if (l.costeUnitario === undefined) sinCoste += 1;
      else valorEnRiesgo += l.cantidadActual * l.costeUnitario;
    }

    return {
      loteOrigen: origen,
      lotesAfectados: afectados,
      elaboraciones: cadena.elaboraciones,
      productosTerminados: cadena.productosTerminados,
      clientes: [...clientesMap.values()],
      stockEnRiesgo,
      stockProductoTerminado,
      valorEnRiesgo: Math.round(valorEnRiesgo * 100) / 100,
      sinCoste,
    };
  }

  /**
   * Ejecuta la retirada guiada de un lote (con motivo y responsable
   * obligatorios): bloquea sanitariamente los lotes afectados con stock,
   * retira el stock en riesgo (baja con subtipo «retirada») y retira los
   * productos terminados afectados. Todo queda en movimientos y auditoría.
   * Los clientes alcanzados se notifican fuera del sistema: la retirada
   * registra el alcance completo en la auditoría.
   */
  async ejecutarRetirada(loteId: string, opciones: { motivo: string; responsable: string }): Promise<ResultadoRetirada> {
    if (!opciones.motivo?.trim()) throw new Error('Indica el motivo de la retirada.');
    if (!opciones.responsable?.trim()) throw new Error('Indica el responsable de la retirada.');
    const motivo = opciones.motivo.trim();
    const responsable = opciones.responsable.trim();
    const { empresaId } = await this.ambito();

    const alcance = await this.simularRetirada(loteId);
    const lotesBloqueados: string[] = [];
    const lotesRetirados: string[] = [];
    const productosRetirados: string[] = [];
    const movimientos: Movimiento[] = [];

    // 1) Bloqueo sanitario de los lotes afectados con stock (sin tocar cantidades).
    for (const lote of alcance.lotesAfectados) {
      if (lote.cantidadActual <= 0) continue;
      if ((lote.estadoSanitario ?? 'apto') === 'apto') {
        await stockService.cambiarEstadoSanitario(empresaId, lote.establecimientoId, lote.id, 'bloqueado', `Retirada guiada desde el lote ${alcance.loteOrigen.numeroLote}: ${motivo}`, responsable);
        lotesBloqueados.push(lote.numeroLote);
      }
    }

    // 2) Retirada del stock en riesgo (baja con subtipo «retirada»).
    for (const s of alcance.stockEnRiesgo) {
      const lote = alcance.lotesAfectados.find(l => l.id === s.loteId);
      if (!lote) continue;
      const { movimiento } = await stockService.registrarBaja({
        empresaId, establecimientoId: lote.establecimientoId, loteId: lote.id,
        cantidad: s.cantidad, subtipo: 'retirada',
        motivo: `Retirada guiada desde el lote ${alcance.loteOrigen.numeroLote}: ${motivo}`,
        responsable, destino: 'Retirada',
      });
      movimientos.push(movimiento);
      lotesRetirados.push(s.numeroLote);
    }

    // 3) Retirada de los productos terminados afectados.
    for (const p of alcance.productosTerminados) {
      if (p.estado === 'retirado') continue;
      const { movimiento } = await stockService.retirarProductoTerminado({
        establecimientoId: p.establecimientoId, productoTerminadoId: p.id,
        motivo: `Retirada guiada desde el lote ${alcance.loteOrigen.numeroLote}: ${motivo}`,
        responsable,
      });
      movimientos.push(movimiento);
      productosRetirados.push(`${p.nombre} · Lote ${p.numeroLote}`);
    }

    // 4) Constancia en auditoría del alcance completo (incluidos clientes).
    await registrarAccion({
      empresaId, entidad: 'lote', entidadId: loteId, accion: 'retirada',
      motivo: `Retirada ejecutada desde el lote ${alcance.loteOrigen.numeroLote}: ${motivo}`,
      responsable,
      cambios: {
        lotesAfectados: { anterior: null, posterior: alcance.lotesAfectados.map(l => l.numeroLote) },
        lotesBloqueados: { anterior: null, posterior: lotesBloqueados },
        lotesRetirados: { anterior: null, posterior: lotesRetirados },
        productosRetirados: { anterior: null, posterior: productosRetirados },
        clientesAlcanzados: { anterior: null, posterior: alcance.clientes.map(c => c.cliente) },
        valorEnRiesgo: { anterior: null, posterior: alcance.valorEnRiesgo },
      },
    });

    return { alcance, lotesBloqueados, lotesRetirados, productosRetirados, movimientos };
  }
}

export const trazabilidadService = new TrazabilidadService();
