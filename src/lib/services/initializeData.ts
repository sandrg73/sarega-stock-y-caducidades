import { empresasRepository, proveedoresRepository, materiasPrimasRepository, lotesRepository, configuracionRepository } from '@/db/repositories';
import { proveedorService, materiaPrimaService, loteService } from './index';
import type { Lote } from '../types';
import type { MateriaPrima, Proveedor } from '@/db/schema';

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

function getCurrentISOString(): string {
  return new Date().toISOString();
}

function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

function formatDate(date: Date): string {
  return date.toISOString().split('T')[0];
}

export async function initializeDummyData(): Promise<void> {
  // Check if already initialized - check for empresas
  const existingEmpresas = await empresasRepository.findActive();
  if (existingEmpresas.length > 0) return;

  // 1. Crear empresa por defecto
  const empresa = await empresasRepository.create({
    nombre: 'Mi Empresa Demo',
    cif: 'B12345678',
    direccion: 'C/ Principal 123, 28001 Madrid',
    telefono: '+34 912 345 678',
    email: 'info@miempresa.es',
    activa: true,
  } as any);

  const empresaId = empresa.id;

  // 2. Establecer empresa por defecto en configuración
  await configuracionRepository.setEmpresaDefault(empresaId);

  // 3. Crear establecimiento por defecto
  const { establecimientosRepository } = await import('@/db/repositories');
  const establecimiento = await establecimientosRepository.createForEmpresa(empresaId, {
    nombre: 'Almacén Principal',
    direccion: 'C/ Principal 123, 28001 Madrid',
    telefono: '+34 912 345 678',
    email: 'almacen@miempresa.es',
    responsable: 'Juan Pérez',
    activo: true,
  } as any);

  const establecimientoId = establecimiento.id;
  await configuracionRepository.setEstablecimientoDefault(empresaId, establecimientoId);

  // 4. Proveedores
  const proveedoresData: Omit<Proveedor, 'id' | 'createdAt' | 'updatedAt' | 'empresaId'>[] = [
    {
      nombre: 'Frutas y Verduras del Sur S.L.',
      cif: 'B11111111',
      contacto: 'Juan Martínez',
      telefono: '+34 954 123 456',
      email: 'pedidos@frutasdelsur.es',
      direccion: 'Pol. Ind. La Red, C/ Olivo 12, 41007 Sevilla',
      notas: 'Proveedor principal de frutas y verduras frescas. Entregas lunes, miércoles y viernes.',
      activo: true,
    },
    {
      nombre: 'Cárnicas González Hermanos',
      cif: 'B22222222',
      contacto: 'María González',
      telefono: '+34 912 345 678',
      email: 'comercial@carnicasgonzalez.es',
      direccion: 'C/ Matadero 45, 28053 Madrid',
      notas: 'Especialistas en carnes rojas y blancas. Certificación bienestar animal.',
      activo: true,
    },
    {
      nombre: 'Lácteos Vega Alta',
      cif: 'B33333333',
      contacto: 'Carlos Vega',
      telefono: '+34 934 567 890',
      email: 'ventas@lacteosvegaalta.es',
      direccion: 'Ctra. Vic-Barcelona km 15, 08500 Vic, Barcelona',
      notas: 'Productos lácteos ecológicos. Leche, quesos, yogures y mantequilla.',
      activo: true,
    },
    {
      nombre: 'Pescados y Mariscos Frescos del Norte',
      cif: 'B44444444',
      contacto: 'Ana Rodríguez',
      telefono: '+34 981 234 567',
      email: 'info@pescadosnorte.es',
      direccion: 'Lonja de Vigo, Muelle de Bouzas, 36208 Vigo, Pontevedra',
      notas: 'Pescado fresco de la lonja diariamente. Marisco vivo.',
      activo: true,
    },
    {
      nombre: 'Harinas y Cereales La Espiga',
      cif: 'B55555555',
      contacto: 'Pedro Sánchez',
      telefono: '+34 958 345 678',
      email: 'pedidos@harinaslaespiga.es',
      direccion: 'Pol. Ind. Juncaril, C/ Trigo 8, 18220 Albolote, Granada',
      notas: 'Harinas de trigo, centeno, espelta y cereales ecológicos. Sacos 25kg.',
      activo: true,
    },
    {
      nombre: 'Conservas y Secados Ibéricos',
      cif: 'B66666666',
      contacto: 'Laura Jiménez',
      telefono: '+34 924 456 789',
      email: 'comercial@conservasibericos.es',
      direccion: 'C/ Aceituna 23, 06006 Badajoz',
      notas: 'Legumbres, conservas vegetales, frutos secos y especias.',
      activo: true,
    },
    {
      nombre: 'Aceites Oliva Premium',
      cif: 'B77777777',
      contacto: 'Antonio Ruiz',
      telefono: '+34 953 567 890',
      email: 'ventas@aceitespremium.es',
      direccion: 'Carretera Jaén-Córdoba km 12, 23009 Jaén',
      notas: 'Aceite de oliva virgen extra variedad Picual y Arbequina. Garrafas 5L y botellas 500ml.',
      activo: true,
    },
    {
      nombre: 'Bebidas Refrescantes del Levante',
      cif: 'B88888888',
      contacto: 'Isabel Moreno',
      telefono: '+34 965 678 901',
      email: 'pedidos@bebidaslevante.es',
      direccion: 'Pol. Ind. Las Atalayas, C/ Refresco 5, 03007 Alicante',
      notas: 'Aguas minerales, refrescos, zumos y bebidas isotónicas.',
      activo: true,
    },
  ];

  const proveedores: Proveedor[] = [];
  for (const prov of proveedoresData) {
    const created = await proveedorService.create(prov);
    proveedores.push(created);
  }

  // 5. Materias Primas
  const materiasPrimasData: Omit<MateriaPrima, 'id' | 'createdAt' | 'updatedAt' | 'empresaId'>[] = [
    { nombre: 'Tomate Raf', categoria: 'Frutas y Verduras', unidad: 'kg', proveedorPreferidoId: proveedores[0].id, stockMinimo: 10, stockMaximo: 100, notas: 'Tomate de alta calidad para ensaladas', diasAlertaCaducidad: 7, activa: true },
    { nombre: 'Lechuga Iceberg', categoria: 'Frutas y Verduras', unidad: 'unidad', proveedorPreferidoId: proveedores[0].id, stockMinimo: 20, stockMaximo: 200, notas: 'Lechuga crujiente, ideal para ensaladas', diasAlertaCaducidad: 5, activa: true },
    { nombre: 'Pimiento Rojo', categoria: 'Frutas y Verduras', unidad: 'kg', proveedorPreferidoId: proveedores[0].id, stockMinimo: 15, stockMaximo: 80, notas: 'Pimiento rojo para asar y guisos', diasAlertaCaducidad: 7, activa: true },
    { nombre: 'Pollo Entero', categoria: 'Carnes y Pescados', unidad: 'kg', proveedorPreferidoId: proveedores[1].id, stockMinimo: 25, stockMaximo: 150, notas: 'Pollo de corral, fresco', diasAlertaCaducidad: 3, activa: true },
    { nombre: 'Ternera Filete', categoria: 'Carnes y Pescados', unidad: 'kg', proveedorPreferidoId: proveedores[1].id, stockMinimo: 10, stockMaximo: 80, notas: 'Ternera nacional, fileteada', diasAlertaCaducidad: 5, activa: true },
    { nombre: 'Merluza Fresca', categoria: 'Carnes y Pescados', unidad: 'kg', proveedorPreferidoId: proveedores[3].id, stockMinimo: 15, stockMaximo: 60, notas: 'Merluza de pincho, fresca del día', diasAlertaCaducidad: 2, activa: true },
    { nombre: 'Leche Entera', categoria: 'Lácteos y Huevos', unidad: 'L', proveedorPreferidoId: proveedores[2].id, stockMinimo: 50, stockMaximo: 500, notas: 'Leche entera pasteurizada 1L', diasAlertaCaducidad: 7, activa: true },
    { nombre: 'Queso Manchego Curado', categoria: 'Lácteos y Huevos', unidad: 'kg', proveedorPreferidoId: proveedores[2].id, stockMinimo: 5, stockMaximo: 40, notas: 'D.O. Manchego, curación 6 meses', diasAlertaCaducidad: 30, activa: true },
    { nombre: 'Huevos Camperos', categoria: 'Lácteos y Huevos', unidad: 'unidad', proveedorPreferidoId: proveedores[2].id, stockMinimo: 60, stockMaximo: 600, notas: 'Huevos de gallinas camperas, docena', diasAlertaCaducidad: 14, activa: true },
    { nombre: 'Arroz Bomba', categoria: 'Cereales y Legumbres', unidad: 'kg', proveedorPreferidoId: proveedores[4].id, stockMinimo: 20, stockMaximo: 200, notas: 'Arroz redondo para paella', diasAlertaCaducidad: 365, activa: true },
    { nombre: 'Lentejas Pardinas', categoria: 'Cereales y Legumbres', unidad: 'kg', proveedorPreferidoId: proveedores[5].id, stockMinimo: 15, stockMaximo: 100, notas: 'Lentejas pequeñas, cocción rápida', diasAlertaCaducidad: 365, activa: true },
    { nombre: 'Aceite Oliva Virgen Extra', categoria: 'Aceites y Grasas', unidad: 'L', proveedorPreferidoId: proveedores[6].id, stockMinimo: 20, stockMaximo: 100, notas: 'AOVE Picual, garrafa 5L', diasAlertaCaducidad: 365, activa: true },
    { nombre: 'Sal Marina Gruesa', categoria: 'Condimentos y Especias', unidad: 'kg', proveedorPreferidoId: proveedores[5].id, stockMinimo: 10, stockMaximo: 50, notas: 'Sal marina sin refinar', diasAlertaCaducidad: 365, activa: true },
    { nombre: 'Pimentón Dulce', categoria: 'Condimentos y Especias', unidad: 'kg', proveedorPreferidoId: proveedores[5].id, stockMinimo: 5, stockMaximo: 25, notas: 'Pimentón de la Vera, dulce', diasAlertaCaducidad: 365, activa: true },
    { nombre: 'Agua Mineral Natural', categoria: 'Bebidas', unidad: 'L', proveedorPreferidoId: proveedores[7].id, stockMinimo: 100, stockMaximo: 1000, notas: 'Botella 1.5L, manantial natural', diasAlertaCaducidad: 365, activa: true },
    { nombre: 'Guisantes Congelados', categoria: 'Congelados', unidad: 'kg', proveedorPreferidoId: proveedores[5].id, stockMinimo: 20, stockMaximo: 150, notas: 'Guisantes tiernos, IQF', diasAlertaCaducidad: 180, activa: true },
    { nombre: 'Pan de Molde Integral', categoria: 'Panadería y Repostería', unidad: 'unidad', proveedorPreferidoId: proveedores[4].id, stockMinimo: 30, stockMaximo: 200, notas: 'Pan integral, rebanado, 500g', diasAlertaCaducidad: 7, activa: true },
  ];

  const materiasPrimas: MateriaPrima[] = [];
  for (const materia of materiasPrimasData) {
    const created = await materiaPrimaService.create(materia);
    materiasPrimas.push(created);
  }

  // 6. Lotes con fechas variadas para probar alertas
  const hoy = new Date();
  const lotesData: Omit<Lote, 'id' | 'createdAt' | 'updatedAt' | 'empresaId'>[] = [
    // Lotes frescos (verde)
    { establecimientoId, materiaPrimaId: materiasPrimas[0].id, proveedorId: materiasPrimas[0].proveedorPreferidoId, numeroLote: 'TR-2024-001', fechaEntrada: formatDate(addDays(hoy, -2)), fechaCaducidad: formatDate(addDays(hoy, 15)), cantidadInicial: 50, cantidadActual: 50, unidad: 'kg', ubicacion: 'Cámara 1 - Estante A', estado: 'disponible', notas: 'Entrada reciente, excelente estado', costeUnitario: 2.5 },
    { establecimientoId, materiaPrimaId: materiasPrimas[1].id, proveedorId: materiasPrimas[1].proveedorPreferidoId, numeroLote: 'LI-2024-001', fechaEntrada: formatDate(addDays(hoy, -1)), fechaCaducidad: formatDate(addDays(hoy, 10)), cantidadInicial: 100, cantidadActual: 100, unidad: 'unidad', ubicacion: 'Cámara 1 - Estante B', estado: 'disponible', notas: '', costeUnitario: 0.8 },
    { establecimientoId, materiaPrimaId: materiasPrimas[3].id, proveedorId: materiasPrimas[3].proveedorPreferidoId, numeroLote: 'PO-2024-001', fechaEntrada: formatDate(addDays(hoy, -3)), fechaCaducidad: formatDate(addDays(hoy, 8)), cantidadInicial: 80, cantidadActual: 80, unidad: 'kg', ubicacion: 'Congelador 1', estado: 'disponible', notas: 'Pollo fresco', costeUnitario: 4.5 },
    { establecimientoId, materiaPrimaId: materiasPrimas[6].id, proveedorId: materiasPrimas[6].proveedorPreferidoId, numeroLote: 'LE-2024-001', fechaEntrada: formatDate(addDays(hoy, -5)), fechaCaducidad: formatDate(addDays(hoy, 12)), cantidadInicial: 200, cantidadActual: 200, unidad: 'L', ubicacion: 'Cámara 2 - Estante A', estado: 'disponible', notas: '', costeUnitario: 0.9 },
    // Lotes en alerta amarilla (7-2 días)
    { establecimientoId, materiaPrimaId: materiasPrimas[2].id, proveedorId: materiasPrimas[2].proveedorPreferidoId, numeroLote: 'PR-2024-001', fechaEntrada: formatDate(addDays(hoy, -10)), fechaCaducidad: formatDate(addDays(hoy, 5)), cantidadInicial: 30, cantidadActual: 30, unidad: 'kg', ubicacion: 'Cámara 1 - Estante C', estado: 'alerta', notas: 'Próximo a caducar', costeUnitario: 1.8 },
    { establecimientoId, materiaPrimaId: materiasPrimas[4].id, proveedorId: materiasPrimas[4].proveedorPreferidoId, numeroLote: 'TF-2024-001', fechaEntrada: formatDate(addDays(hoy, -8)), fechaCaducidad: formatDate(addDays(hoy, 4)), cantidadInicial: 40, cantidadActual: 40, unidad: 'kg', ubicacion: 'Cámara 2 - Estante B', estado: 'alerta', notas: 'Consumir pronto', costeUnitario: 8.5 },
    { establecimientoId, materiaPrimaId: materiasPrimas[5].id, proveedorId: materiasPrimas[5].proveedorPreferidoId, numeroLote: 'ME-2024-001', fechaEntrada: formatDate(addDays(hoy, -1)), fechaCaducidad: formatDate(addDays(hoy, 3)), cantidadInicial: 25, cantidadActual: 25, unidad: 'kg', ubicacion: 'Cámara 3 - Pescados', estado: 'alerta', notas: 'Pescado muy fresco, consumir en 3 días', costeUnitario: 12.0 },
    { establecimientoId, materiaPrimaId: materiasPrimas[8].id, proveedorId: materiasPrimas[8].proveedorPreferidoId, numeroLote: 'HC-2024-001', fechaEntrada: formatDate(addDays(hoy, -14)), fechaCaducidad: formatDate(addDays(hoy, 6)), cantidadInicial: 200, cantidadActual: 200, unidad: 'unidad', ubicacion: 'Cámara 2 - Estante C', estado: 'alerta', notas: '', costeUnitario: 0.2 },
    // Lotes en alerta roja (1-2 días)
    { establecimientoId, materiaPrimaId: materiasPrimas[7].id, proveedorId: materiasPrimas[7].proveedorPreferidoId, numeroLote: 'QM-2024-001', fechaEntrada: formatDate(addDays(hoy, -20)), fechaCaducidad: formatDate(addDays(hoy, 2)), cantidadInicial: 15, cantidadActual: 15, unidad: 'kg', ubicacion: 'Cámara 2 - Estante D', estado: 'alerta', notas: 'URGENTE: Caduca en 2 días', costeUnitario: 18.0 },
    { establecimientoId, materiaPrimaId: materiasPrimas[10].id, proveedorId: materiasPrimas[10].proveedorPreferidoId, numeroLote: 'LP-2024-001', fechaEntrada: formatDate(addDays(hoy, -5)), fechaCaducidad: formatDate(addDays(hoy, 1)), cantidadInicial: 50, cantidadActual: 50, unidad: 'kg', ubicacion: 'Despensa 1 - Estante A', estado: 'alerta', notas: 'URGENTE: Caduca mañana', costeUnitario: 1.5 },
    // Lotes caducados (rojo - pasados)
    { establecimientoId, materiaPrimaId: materiasPrimas[9].id, proveedorId: materiasPrimas[9].proveedorPreferidoId, numeroLote: 'LP-2024-002', fechaEntrada: formatDate(addDays(hoy, -30)), fechaCaducidad: formatDate(addDays(hoy, -5)), cantidadInicial: 100, cantidadActual: 100, unidad: 'kg', ubicacion: 'Despensa 1 - Estante B', estado: 'caducado', notas: 'Caducado - retirar', costeUnitario: 1.2 },
    { establecimientoId, materiaPrimaId: materiasPrimas[11].id, proveedorId: materiasPrimas[11].proveedorPreferidoId, numeroLote: 'AO-2024-001', fechaEntrada: formatDate(addDays(hoy, -60)), fechaCaducidad: formatDate(addDays(hoy, -10)), cantidadInicial: 30, cantidadActual: 30, unidad: 'L', ubicacion: 'Despensa 2 - Estante A', estado: 'caducado', notas: 'Caducado - desechar', costeUnitario: 25.0 },
    // Lotes consumidos
    { establecimientoId, materiaPrimaId: materiasPrimas[12].id, proveedorId: materiasPrimas[12].proveedorPreferidoId, numeroLote: 'SG-2024-001', fechaEntrada: formatDate(addDays(hoy, -15)), fechaCaducidad: formatDate(addDays(hoy, 20)), cantidadInicial: 25, cantidadActual: 0, unidad: 'kg', ubicacion: 'Despensa 2 - Estante B', estado: 'consumido', notas: 'Consumido completamente', costeUnitario: 0.8 },
    { establecimientoId, materiaPrimaId: materiasPrimas[13].id, proveedorId: materiasPrimas[13].proveedorPreferidoId, numeroLote: 'PD-2024-001', fechaEntrada: formatDate(addDays(hoy, -10)), fechaCaducidad: formatDate(addDays(hoy, 5)), cantidadInicial: 10, cantidadActual: 0, unidad: 'kg', ubicacion: 'Despensa 2 - Estante C', estado: 'consumido', notas: '', costeUnitario: 3.0 },
    // Más lotes para variedad
    { establecimientoId, materiaPrimaId: materiasPrimas[14].id, proveedorId: materiasPrimas[14].proveedorPreferidoId, numeroLote: 'AM-2024-001', fechaEntrada: formatDate(addDays(hoy, -3)), fechaCaducidad: formatDate(addDays(hoy, 180)), cantidadInicial: 200, cantidadActual: 200, unidad: 'L', ubicacion: 'Almacén Bebidas - Estante 1', estado: 'disponible', notas: 'Larga caducidad', costeUnitario: 0.5 },
    { establecimientoId, materiaPrimaId: materiasPrimas[15].id, proveedorId: materiasPrimas[15].proveedorPreferidoId, numeroLote: 'GC-2024-001', fechaEntrada: formatDate(addDays(hoy, -2)), fechaCaducidad: formatDate(addDays(hoy, 365)), cantidadInicial: 100, cantidadActual: 100, unidad: 'kg', ubicacion: 'Congelador 2', estado: 'disponible', notas: '', costeUnitario: 2.0 },
    { establecimientoId, materiaPrimaId: materiasPrimas[16].id, proveedorId: materiasPrimas[16].proveedorPreferidoId, numeroLote: 'PM-2024-001', fechaEntrada: formatDate(addDays(hoy, -1)), fechaCaducidad: formatDate(addDays(hoy, 7)), cantidadInicial: 80, cantidadActual: 80, unidad: 'unidad', ubicacion: 'Panadería - Estante 1', estado: 'alerta', notas: 'Pan fresco, caduca en una semana', costeUnitario: 1.2 },
  ];

  for (const { cantidadInicial, cantidadActual, notas, estado, ...datos } of lotesData) {
    const { lote } = await loteService.create({ ...datos, cantidad: cantidadInicial, observaciones: notas, estado: estado === 'caducado' ? 'caducado' : 'disponible', usuarioId: 'Demostración' });
    if (cantidadActual < cantidadInicial) await loteService.movimiento(lote, 'salida', cantidadInicial - cantidadActual, 'Consumo de demostración', 'Demostración', 'lote');
  }
}