/**
 * Ejemplo de flujo completo de negocio: bizcocho de mantequilla.
 *
 * Este script ejecuta, paso a paso y de forma programática, todo el ciclo:
 *
 * 1. Verifica que haya una empresa y un establecimiento en el ámbito.
 * 2. Crea un proveedor si no existe.
 * 3. Crea las materias primas (mantequilla, huevo, harina, azúcar, levadura).
 * 4. Registra entradas de compra (lotes con caducidad) para cada materia prima.
 * 5. Crea una receta maestra de bizcocho con esos ingredientes.
 * 6. Crea una orden de trabajo y la ejecuta (elabora el bizcocho), descontando
 *    los lotes reales (FEFO) y creando el producto terminado con su lote y caducidad.
 * 7. Crea un cliente.
 * 8. Crea un pedido de venta con el producto terminado.
 * 9. Crea un albarán (descuenta stock del producto terminado).
 * 10. Crea una factura a partir del albarán.
 *
 * Cada paso imprime un log en consola para que puedas seguir el rastro.
 *
 * Cómo usarlo:
 *   1. Abre la app, crea o selecciona una empresa y un establecimiento.
 *   2. Abre la consola del navegador (F12).
 *   3. Importa y ejecuta:
 *      import { ejecutarEjemploBizcocho } from '@/lib/ejemplo-flujo-bizcocho';
 *      ejecutarEjemploBizcocho();
 */

import { proveedorService } from './services/proveedorService';
import { materiaPrimaService } from './services/materiaPrimaService';
import { stockService } from '@/services/stockService';
import { recetaService } from './services/recetaService';
import { ordenElaboracionService } from './services/ordenElaboracionService';
import { ventaService } from './services/ventaService';
import { ambitoInventario } from './services/empresaHelper';
import type { DatosRecetaMaestra } from './services/recetaService';
import type { IngredienteReceta } from './services/nutricionService';

const RESPONSABLE = 'Ejemplo automático';

function log(paso: string, detalle?: unknown) {
  console.log(`[Bizcocho] ${paso}`, detalle ?? '');
}

function fechaISO(diasDesdeHoy: number): string {
  const d = new Date();
  d.setDate(d.getDate() + diasDesdeHoy);
  return d.toISOString().slice(0, 10);
}

function fechaHoraISO(diasDesdeHoy: number, horas = 10): string {
  const d = new Date();
  d.setDate(d.getDate() + diasDesdeHoy);
  d.setHours(horas, 0, 0, 0);
  return d.toISOString();
}

/**
 * Ejecuta todo el ejemplo. Devuelve un resumen con los IDs creados en cada paso.
 */
export async function ejecutarEjemploBizcocho() {
  const resumen: Record<string, any> = {};

  // ------------------------------------------------------------------
  // 0. Verificar ámbito (empresa + establecimiento)
  // ------------------------------------------------------------------
  const { empresa, establecimiento } = await ambitoInventario();
  if (!empresa) {
    throw new Error(
      'No hay empresa configurada. Crea o selecciona una empresa en "Empresas y establecimientos" antes de ejecutar este ejemplo.'
    );
  }
  if (!establecimiento) {
    throw new Error(
      'No hay establecimiento seleccionado. Selecciona un establecimiento activo antes de ejecutar este ejemplo.'
    );
  }
  log('0. Ámbito', { empresa: empresa.nombre, establecimiento: establecimiento.nombre });
  resumen.empresa = empresa;
  resumen.establecimiento = establecimiento;

  // ------------------------------------------------------------------
  // 1. Crear proveedor si no existe
  // ------------------------------------------------------------------
  const proveedores = await proveedorService.getAll();
  const proveedorExistente = proveedores.find(p =>
    p.nombre.toLowerCase().includes('distribuidora') ||
    p.nombre.toLowerCase().includes('ingredientes')
  );
  let proveedor: any;
  if (proveedorExistente) {
    proveedor = proveedorExistente;
    log('1. Proveedor ya existe', { id: proveedor.id, nombre: proveedor.nombre });
  } else {
    proveedor = await proveedorService.create({
      nombre: 'Distribuidora de Ingredientes S.L.',
      razonSocial: 'Distribuidora de Ingredientes S.L.',
      cif: 'B12345678',
      direccion: 'Polígono Industrial Los Olivos, parcela 4',
      telefono: '600 00 00 00',
      email: 'pedidos@distribuidora-ingredientes.es',
      contacto: 'Juan Pérez',
      activo: true,
    });
    log('1. Proveedor creado', { id: proveedor.id, nombre: proveedor.nombre });
  }
  resumen.proveedor = proveedor;

  // ------------------------------------------------------------------
  // 2. Crear materias primas
  // ------------------------------------------------------------------
  const materiasData = [
    {
      nombre: 'Mantequilla sin sal',
      categoria: 'Lácteos',
      unidad: 'kg',
      precioUnitario: 8.50,
      iva: 10,
      vidaUtilDias: 60,
      tipoFecha: 'caducidad' as const,
      descripcion: 'Mantequilla de vaca sin sal, en bloque.',
    },
    {
      nombre: 'Huevo de gallina L',
      categoria: 'Huevos',
      unidad: 'unidad',
      precioUnitario: 0.25,
      iva: 10,
      vidaUtilDias: 28,
      tipoFecha: 'caducidad' as const,
      descripcion: 'Huevo de gallina calibre L, fresco.',
    },
    {
      nombre: 'Harina de trigo todo uso',
      categoria: 'Cereales',
      unidad: 'kg',
      precioUnitario: 1.20,
      iva: 10,
      vidaUtilDias: 365,
      tipoFecha: 'consumo_preferente' as const,
      descripcion: 'Harina de trigo blanca, todo uso.',
    },
    {
      nombre: 'Azúcar blanca',
      categoria: 'Azúcares',
      unidad: 'kg',
      precioUnitario: 1.10,
      iva: 10,
      vidaUtilDias: 730,
      tipoFecha: 'consumo_preferente' as const,
      descripcion: 'Azúcar blanca granulada.',
    },
    {
      nombre: 'Levadura química en polvo',
      categoria: 'Leudantes',
      unidad: 'kg',
      precioUnitario: 4.50,
      iva: 10,
      vidaUtilDias: 730,
      tipoFecha: 'consumo_preferente' as const,
      descripcion: 'Levadura química (polvo de hornear).',
    },
  ];

  const materiasCreadas: any[] = [];
  for (const datos of materiasData) {
    const existente = await materiaPrimaService.getAll();
    const yaExiste = existente.find(m => m.nombre.toLowerCase() === datos.nombre.toLowerCase());
    if (yaExiste) {
      materiasCreadas.push(yaExiste);
      log(`2. Materia prima ya existe: ${datos.nombre}`, { id: yaExiste.id });
    } else {
      const creada = await materiaPrimaService.create({
        ...datos,
        proveedorPreferidoId: proveedor.id,
        activa: true,
        diasAlertaCaducidad: 7,
      });
      materiasCreadas.push(creada);
      log(`2. Materia prima creada: ${datos.nombre}`, { id: creada.id });
    }
  }
  resumen.materiasPrimas = materiasCreadas;

  // Mapas por nombre para facilitar el resto del flujo
  const mpPorNombre = new Map(materiasCreadas.map(m => [m.nombre.toLowerCase(), m]));
  const mpMantequilla = mpPorNombre.get('mantequilla sin sal')!;
  const mpHuevo = mpPorNombre.get('huevo de gallina l')!;
  const mpHarina = mpPorNombre.get('harina de trigo todo uso')!;
  const mpAzucar = mpPorNombre.get('azúcar blanca')!;
  const mpLevadura = mpPorNombre.get('levadura química en polvo')!;

  // ------------------------------------------------------------------
  // 3. Registrar entradas de compra (lotes con caducidad)
  // ------------------------------------------------------------------
  const hoy = new Date().toISOString().slice(0, 10);
  const entradas: any[] = [];

  const lotesData = [
    {
      materia: mpMantequilla,
      numeroLote: 'MB-2025-001',
      fechaEntrada: hoy,
      fechaCaducidad: fechaISO(45), // caduca en 45 días
      cantidad: 20,
      costeUnitario: 8.50,
    },
    {
      materia: mpHuevo,
      numeroLote: 'HUE-2025-010',
      fechaEntrada: hoy,
      fechaCaducidad: fechaISO(20), // caduca en 20 días
      cantidad: 300,
      costeUnitario: 0.25,
    },
    {
      materia: mpHarina,
      numeroLote: 'HAR-2025-050',
      fechaEntrada: hoy,
      fechaCaducidad: fechaISO(200), // consumo preferente en 200 días
      cantidad: 50,
      costeUnitario: 1.20,
    },
    {
      materia: mpAzucar,
      numeroLote: 'AZU-2025-030',
      fechaEntrada: hoy,
      fechaCaducidad: fechaISO(400), // consumo preferente en 400 días
      cantidad: 30,
      costeUnitario: 1.10,
    },
    {
      materia: mpLevadura,
      numeroLote: 'LEV-2025-005',
      fechaEntrada: hoy,
      fechaCaducidad: fechaISO(300), // consumo preferente en 300 días
      cantidad: 10,
      costeUnitario: 4.50,
    },
  ];

  for (const lote of lotesData) {
    const resultado = await stockService.registrarEntrada({
      empresaId: empresa.id,
      establecimientoId: establecimiento.id,
      materiaPrimaId: lote.materia.id,
      proveedorId: proveedor.id,
      numeroLote: lote.numeroLote,
      fechaEntrada: lote.fechaEntrada,
      fechaCaducidad: lote.fechaCaducidad,
      tipoFecha: lote.materia.tipoFecha,
      cantidad: lote.cantidad,
      unidad: lote.materia.unidad,
      costeUnitario: lote.costeUnitario,
      estado: 'disponible',
      motivo: 'Entrada de compra - ejemplo bizcocho',
      referencia: 'COMP-0001',
      usuarioId: RESPONSABLE,
    });
    entradas.push(resultado.lote);
    log(
      `3. Lote creado: ${lote.numeroLote} (${lote.materia.nombre})`,
      { loteId: resultado.lote.id, caducidad: lote.fechaCaducidad, cantidad: lote.cantidad }
    );
  }
  resumen.lotes = entradas;

  // ------------------------------------------------------------------
  // 4. Crear receta maestra de bizcocho
  // ------------------------------------------------------------------
  const ingredientes: IngredienteReceta[] = [
    { materiaPrimaId: mpMantequilla.id, cantidad: 200, unidad: 'g' },
    { materiaPrimaId: mpAzucar.id, cantidad: 200, unidad: 'g' },
    { materiaPrimaId: mpHuevo.id, cantidad: 4, unidad: 'unidad' },
    { materiaPrimaId: mpHarina.id, cantidad: 250, unidad: 'g' },
    { materiaPrimaId: mpLevadura.id, cantidad: 10, unidad: 'g' },
  ];

  const datosReceta: DatosRecetaMaestra = {
    nombre: 'Bizcocho de mantequilla',
    categoria: 'Postre',
    descripcion: 'Bizcocho clásico de mantequilla, esponjoso y dulce.',
    ingredientes,
    subrecetas: [],
    unidadFinal: 'g',
    pesoFinal: 700,
    pesoRacion: 100,
    raciones: 7,
    tiempoMinutos: 60,
    temperaturaCelsius: 180,
    vidaUtilDias: 3,
    condicionesConservacion: 'Conservar en lugar fresco y seco, protegido de la luz.',
    formatoEnvasado: 'Envoltura de papel o recipiente hermético.',
    instruccionesUtilizacion: 'Consumir preferentemente antes de 3 días desde la elaboración.',
    mermas: { preparacion: 0, coccion: 30, envasado: 0, otras: 0 },
  };

  const receta = await recetaService.guardarReceta(datosReceta, undefined, {
    responsable: RESPONSABLE,
    motivo: 'Alta de la receta maestra de bizcocho de mantequilla',
  });
  log('4. Receta maestra creada', {
    id: receta.id,
    codigo: receta.codigo,
    nombre: receta.nombre,
    version: receta.version,
  });
  resumen.receta = receta;

  // ------------------------------------------------------------------
  // 5. Crear orden de trabajo y ejecutarla (elaborar el bizcocho)
  // ------------------------------------------------------------------
  const cantidadPrevista = 700; // g
  const orden = await ordenElaboracionService.crearOrden({
    establecimientoId: establecimiento.id,
    recetaId: receta.id,
    fechaPrevista: fechaHoraISO(1, 9),
    responsable: RESPONSABLE,
    cantidadPrevista,
    unidadPrevista: 'g',
    estrategia: 'FEFO',
    condicionesConservacion: 'Conservar en lugar fresco y seco.',
    observaciones: 'Elaboración de ejemplo del bizcocho de mantequilla.',
  });
  log('5. Orden de trabajo creada', {
    id: orden.id,
    codigo: orden.codigo,
    estado: orden.estado,
    receta: `${orden.recetaCodigo} v${orden.recetaVersion}`,
    cantidadPrevista: `${orden.cantidadPrevista} ${orden.unidadPrevista}`,
  });
  resumen.orden = orden;

  // Iniciar la orden
  await ordenElaboracionService.iniciarOrden(orden.id, RESPONSABLE);
  log('5. Orden iniciada', { codigo: orden.codigo, estado: 'en_curso' });

  // Ejecutar la orden: descontar lotes reales y crear producto terminado
  const loteProductoTerminado = 'BIZ-2025-001';
  const fechaCaducidadProducto = fechaISO(3); // 3 días de vida útil
  const ejecucion = await ordenElaboracionService.ejecutarOrden(orden.id, {
    cantidadReal: 700,
    unidadReal: 'g',
    loteProductoTerminado,
    fechaCaducidadProducto,
    tipoFechaProducto: 'caducidad',
    justificacionVidaUtil: 'Vida útil de 3 días basada en pruebas de vida útil del producto.',
    fuenteVidaUtil: 'Estudio interno de vida útil (ensayo sensorial y microbiológico).',
    condicionesConservacion: 'Conservar en lugar fresco y seco, protegido de la luz.',
    controles: [
      { nombre: 'Temperatura de horno', valor: '180', unidad: '°C', conforme: true, responsable: RESPONSABLE },
      { nombre: 'Tiempo de horneado', valor: '45', unidad: 'min', conforme: true, responsable: RESPONSABLE },
      { nombre: 'Aspecto final', valor: 'Dorado uniforme', conforme: true, responsable: RESPONSABLE },
    ],
    observaciones: 'Bizcocho elaborado correctamente, textura esponjosa.',
  });
  log('5. Orden ejecutada (elaboración completada)', {
    orden: ejecucion.orden.codigo,
    estado: ejecucion.orden.estado,
    cantidadReal: `${ejecucion.orden.cantidadReal} ${ejecucion.orden.unidadReal}`,
    loteProducto: ejecucion.orden.loteProductoTerminado,
    productoTerminadoId: ejecucion.orden.productoTerminadoId,
    elaboracionId: ejecucion.elaboracion.id,
    consumosReales: ejecucion.orden.consumosReales?.map(c => ({
      lote: c.numeroLote,
      materia: c.nombre,
      cantidad: `${c.cantidad} ${c.unidad}`,
    })),
  });
  resumen.ordenEjecutada = ejecucion.orden;
  resumen.elaboracion = ejecucion.elaboracion;
  resumen.productoTerminado = ejecucion.elaboracion.producto;

  // ------------------------------------------------------------------
  // 6. Crear cliente
  // ------------------------------------------------------------------
  const clientes = await ventaService.listarClientes();
  const clienteExistente = clientes.find(c => c.nombre.toLowerCase().includes('panadería'));
  let cliente: any;
  if (clienteExistente) {
    cliente = clienteExistente;
    log('6. Cliente ya existe', { id: cliente.id, nombre: cliente.nombre });
  } else {
    cliente = await ventaService.crearCliente(
      {
        nombre: 'Panadería La Esquina',
        razonSocial: 'Panadería La Esquina S.L.',
        cif: 'B87654321',
        direccion: 'Calle Mayor 12, 28001 Madrid',
        localidad: 'Madrid',
        codigoPostal: '28001',
        provincia: 'Madrid',
        telefono: '611 22 33 44',
        email: 'pedidos@panaderialaesquina.es',
        contacto: 'María García',
        estado: 'activo',
      },
      RESPONSABLE
    );
    log('6. Cliente creado', { id: cliente.id, nombre: cliente.nombre });
  }
  resumen.cliente = cliente;

  // ------------------------------------------------------------------
  // 7. Crear pedido de venta con el producto terminado
  // ------------------------------------------------------------------
  const productoTerminado = ejecucion.elaboracion.producto;
  const pedido = await ventaService.crearPedido({
    establecimientoId: establecimiento.id,
    clienteId: cliente.id,
    fechaPedido: hoy,
    fechaEntregaPrevista: fechaISO(2),
    lineas: [
      {
        productoTerminadoId: productoTerminado.id,
        elaboracionId: ejecucion.elaboracion.id,
        nombreProducto: productoTerminado.nombre,
        loteProducto: productoTerminado.numeroLote,
        cantidad: 2, // 2 unidades de 700g = 1.4 kg
        unidad: productoTerminado.unidad,
        precioUnitario: 4.50,
        iva: 10,
        descuento: 0,
      },
    ],
    notas: 'Pedido de ejemplo: 2 bizcochos de mantequilla (700 g cada uno).',
    responsable: RESPONSABLE,
  });
  log('7. Pedido de venta creado', {
    id: pedido.id,
    numero: pedido.numero,
    cliente: pedido.clienteNombre,
    estado: pedido.estado,
    lineas: pedido.lineas.map(l => `${l.cantidad} x ${l.nombreProducto} (${l.loteProducto})`),
  });
  resumen.pedido = pedido;

  // Confirmar el pedido
  await ventaService.confirmarPedido(pedido.id, RESPONSABLE);
  log('7. Pedido confirmado', { numero: pedido.numero, estado: 'confirmado' });

  // ------------------------------------------------------------------
  // 8. Crear albarán (descuenta stock del producto terminado)
  // ------------------------------------------------------------------
  const albaran = await ventaService.crearAlbaran({
    establecimientoId: establecimiento.id,
    pedidoId: pedido.id,
    clienteId: cliente.id,
    fecha: hoy,
    lineas: [
      {
        productoTerminadoId: productoTerminado.id,
        elaboracionId: ejecucion.elaboracion.id,
        nombreProducto: productoTerminado.nombre,
        loteProducto: productoTerminado.numeroLote,
        cantidad: 2,
        unidad: productoTerminado.unidad,
      },
    ],
    notas: 'Entrega de 2 bizcochos de mantequilla.',
    responsable: RESPONSABLE,
  });
  log('8. Albarán creado', {
    id: albaran.id,
    numero: albaran.numero,
    cliente: albaran.clienteNombre,
    estado: albaran.estado,
    lineas: albaran.lineas.map(l => `${l.cantidad} x ${l.nombreProducto} (lote ${l.loteProducto})`),
  });
  resumen.albaran = albaran;

  // Entregar el albarán
  await ventaService.entregarAlbaran(albaran.id, RESPONSABLE);
  log('8. Albarán entregado', { numero: albaran.numero, estado: 'entregado' });

  // ------------------------------------------------------------------
  // 9. Crear factura a partir del albarán
  // ------------------------------------------------------------------
  const factura = await ventaService.crearFactura({
    establecimientoId: establecimiento.id,
    albaranId: albaran.id,
    clienteId: cliente.id,
    fecha: hoy,
    fechaVencimiento: fechaISO(30),
    serie: 'A',
    lineas: [
      {
        nombreProducto: productoTerminado.nombre,
        cantidad: 2,
        unidad: productoTerminado.unidad,
        precioUnitario: 4.50,
        iva: 10,
        descuento: 0,
      },
    ],
    notas: 'Factura de ejemplo por entrega de bizcochos de mantequilla.',
    responsable: RESPONSABLE,
  });
  log('9. Factura creada', {
    id: factura.id,
    numero: `${factura.serie ? factura.serie + '-' : ''}${factura.numero}`,
    cliente: factura.clienteNombre,
    estado: factura.estado,
    total: `${factura.total} €`,
    baseImponible: `${factura.baseImponible} €`,
    cuotaIva: `${factura.cuotaIva} €`,
  });
  resumen.factura = factura;

  // ------------------------------------------------------------------
  // Resumen final
  // ------------------------------------------------------------------
  console.group('✅ Ejemplo de bizcocho completado');
  console.table([
    { paso: 'Proveedor', nombre: proveedor.nombre, id: proveedor.id },
    { paso: 'Materias primas', nombre: materiasCreadas.map(m => m.nombre).join(', ') },
    { paso: 'Lotes (compras)', nombre: entradas.map(l => `${l.numeroLote} (${l.materiaPrimaId})`).join(', ') },
    { paso: 'Receta maestra', nombre: receta.nombre, codigo: receta.codigo, version: receta.version },
    { paso: 'Orden de trabajo', nombre: orden.codigo, estado: orden.estado },
    { paso: 'Elaboración', nombre: ejecucion.elaboracion.id, producto: productoTerminado.nombre, lote: productoTerminado.numeroLote },
    { paso: 'Cliente', nombre: cliente.nombre, id: cliente.id },
    { paso: 'Pedido de venta', nombre: pedido.numero, estado: 'confirmado' },
    { paso: 'Albarán', nombre: albaran.numero, estado: 'entregado' },
    { paso: 'Factura', nombre: `${factura.serie}-${factura.numero}`, total: `${factura.total} €` },
  ]);
  console.groupEnd();

  log('✅ Todo el flujo ha funcionado correctamente.');
  return resumen;
}