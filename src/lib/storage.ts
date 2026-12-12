import type { Proveedor, MateriaPrima, Lote, AlertaNivel, AlertaLote, DashboardStats } from './types';

export type { Proveedor, MateriaPrima, Lote, AlertaNivel, AlertaLote, DashboardStats };

export const ALERTA_COLORES: Record<AlertaNivel, { bg: string; text: string; border: string }> = {
  rojo: { bg: 'bg-red-50', text: 'text-red-700', border: 'border-red-200' },
  naranja: { bg: 'bg-orange-50', text: 'text-orange-700', border: 'border-orange-200' },
  amarillo: { bg: 'bg-yellow-50', text: 'text-yellow-700', border: 'border-yellow-200' },
  verde: { bg: 'bg-green-50', text: 'text-green-700', border: 'border-green-200' },
  gris: { bg: 'bg-gray-50', text: 'text-gray-600', border: 'border-gray-200' },
};

export const DIAS_ALERTA_AMARILLO = 7;
export const DIAS_ALERTA_ROJO = 2;

export const CATEGORIAS_MATERIA_PRIMA = [
  'Frutas y Verduras',
  'Carnes y Pescados',
  'Lácteos y Huevos',
  'Cereales y Legumbres',
  'Aceites y Grasas',
  'Condimentos y Especias',
  'Bebidas',
  'Congelados',
  'Panadería y Repostería',
] as const;

export const UNIDADES_MEDIDA = [
  'kg',
  'unidad',
  'L',
  'g',
  'ml',
] as const;

export const ESTADOS_LOTE = [
  { value: 'disponible', label: 'Disponible', color: 'success' },
  { value: 'alerta', label: 'En Alerta', color: 'warning' },
  { value: 'caducado', label: 'Caducado', color: 'destructive' },
  { value: 'consumido', label: 'Consumido', color: 'muted' },
] as const;

const STORAGE_KEYS = {
  proveedores: 'sarega_proveedores',
  materiasPrimas: 'sarega_materias_primas',
  lotes: 'sarega_lotes',
} as const;

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

function getCurrentISOString(): string {
  return new Date().toISOString();
}

// Generic storage functions
function getFromStorage<T>(key: string): T[] {
  try {
    const data = localStorage.getItem(key);
    return data ? JSON.parse(data) : [];
  } catch {
    return [];
  }
}

function saveToStorage<T>(key: string, data: T[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch (error) {
    console.error('Error saving to localStorage:', error);
  }
}

// Proveedores
export function getProveedores(): Proveedor[] {
  return getFromStorage<Proveedor>(STORAGE_KEYS.proveedores);
}

export function saveProveedores(proveedores: Proveedor[]): void {
  saveToStorage(STORAGE_KEYS.proveedores, proveedores);
}

export function addProveedor(proveedor: Omit<Proveedor, 'id' | 'createdAt' | 'updatedAt'>): Proveedor {
  const proveedores = getProveedores();
  const newProveedor: Proveedor = {
    ...proveedor,
    id: generateId(),
    createdAt: getCurrentISOString(),
    updatedAt: getCurrentISOString(),
  };
  proveedores.push(newProveedor);
  saveProveedores(proveedores);
  return newProveedor;
}

export function updateProveedor(id: string, updates: Partial<Omit<Proveedor, 'id' | 'createdAt'>>): Proveedor | null {
  const proveedores = getProveedores();
  const index = proveedores.findIndex(p => p.id === id);
  if (index === -1) return null;
  
  proveedores[index] = {
    ...proveedores[index],
    ...updates,
    updatedAt: getCurrentISOString(),
  };
  saveProveedores(proveedores);
  return proveedores[index];
}

export function deleteProveedor(id: string): boolean {
  const proveedores = getProveedores();
  const filtered = proveedores.filter(p => p.id !== id);
  if (filtered.length === proveedores.length) return false;
  saveProveedores(filtered);
  return true;
}

// Materias Primas
export function getMateriasPrimas(): MateriaPrima[] {
  return getFromStorage<MateriaPrima>(STORAGE_KEYS.materiasPrimas);
}

export function saveMateriasPrimas(materias: MateriaPrima[]): void {
  saveToStorage(STORAGE_KEYS.materiasPrimas, materias);
}

export function addMateriaPrima(materia: Omit<MateriaPrima, 'id' | 'createdAt' | 'updatedAt'>): MateriaPrima {
  const materias = getMateriasPrimas();
  const newMateria: MateriaPrima = {
    ...materia,
    id: generateId(),
    createdAt: getCurrentISOString(),
    updatedAt: getCurrentISOString(),
  };
  materias.push(newMateria);
  saveMateriasPrimas(materias);
  return newMateria;
}

export function updateMateriaPrima(id: string, updates: Partial<Omit<MateriaPrima, 'id' | 'createdAt'>>): MateriaPrima | null {
  const materias = getMateriasPrimas();
  const index = materias.findIndex(m => m.id === id);
  if (index === -1) return null;
  
  materias[index] = {
    ...materias[index],
    ...updates,
    updatedAt: getCurrentISOString(),
  };
  saveMateriasPrimas(materias);
  return materias[index];
}

export function deleteMateriaPrima(id: string): boolean {
  const materias = getMateriasPrimas();
  const filtered = materias.filter(m => m.id !== id);
  if (filtered.length === materias.length) return false;
  saveMateriasPrimas(filtered);
  return true;
}

// Lotes
export function getLotes(): Lote[] {
  return getFromStorage<Lote>(STORAGE_KEYS.lotes);
}

export function saveLotes(lotes: Lote[]): void {
  saveToStorage(STORAGE_KEYS.lotes, lotes);
}

export function addLote(lote: Omit<Lote, 'id' | 'createdAt' | 'updatedAt'>): Lote {
  const lotes = getLotes();
  const newLote: Lote = {
    ...lote,
    id: generateId(),
    createdAt: getCurrentISOString(),
    updatedAt: getCurrentISOString(),
  };
  lotes.push(newLote);
  saveLotes(lotes);
  return newLote;
}

export function updateLote(id: string, updates: Partial<Omit<Lote, 'id' | 'createdAt'>>): Lote | null {
  const lotes = getLotes();
  const index = lotes.findIndex(l => l.id === id);
  if (index === -1) return null;
  
  lotes[index] = {
    ...lotes[index],
    ...updates,
    updatedAt: getCurrentISOString(),
  };
  saveLotes(lotes);
  return lotes[index];
}

export function deleteLote(id: string): boolean {
  const lotes = getLotes();
  const filtered = lotes.filter(l => l.id !== id);
  if (filtered.length === lotes.length) return false;
  saveLotes(filtered);
  return true;
}

// Initialize with dummy data
export function initializeDummyData(): void {
  if (getProveedores().length > 0) return; // Already initialized

  // Proveedores
  const proveedores: Proveedor[] = [
    {
      id: generateId(),
      nombre: 'Frutas y Verduras del Sur S.L.',
      contacto: 'Juan Martínez',
      telefono: '+34 954 123 456',
      email: 'pedidos@frutasdelsur.es',
      direccion: 'Pol. Ind. La Red, C/ Olivo 12, 41007 Sevilla',
      notas: 'Proveedor principal de frutas y verduras frescas. Entregas lunes, miércoles y viernes.',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      nombre: 'Cárnicas González Hermanos',
      contacto: 'María González',
      telefono: '+34 912 345 678',
      email: 'comercial@carnicasgonzalez.es',
      direccion: 'C/ Matadero 45, 28053 Madrid',
      notas: 'Especialistas en carnes rojas y blancas. Certificación bienestar animal.',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      nombre: 'Lácteos Vega Alta',
      contacto: 'Carlos Vega',
      telefono: '+34 934 567 890',
      email: 'ventas@lacteosvegaalta.es',
      direccion: 'Ctra. Vic-Barcelona km 15, 08500 Vic, Barcelona',
      notas: 'Productos lácteos ecológicos. Leche, quesos, yogures y mantequilla.',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      nombre: 'Pescados y Mariscos Frescos del Norte',
      contacto: 'Ana Rodríguez',
      telefono: '+34 981 234 567',
      email: 'info@pescadosnorte.es',
      direccion: 'Lonja de Vigo, Muelle de Bouzas, 36208 Vigo, Pontevedra',
      notas: 'Pescado fresco de la lonja diariamente. Marisco vivo.',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      nombre: 'Harinas y Cereales La Espiga',
      contacto: 'Pedro Sánchez',
      telefono: '+34 958 345 678',
      email: 'pedidos@harinaslaespiga.es',
      direccion: 'Pol. Ind. Juncaril, C/ Trigo 8, 18220 Albolote, Granada',
      notas: 'Harinas de trigo, centeno, espelta y cereales ecológicos. Sacos 25kg.',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      nombre: 'Conservas y Secados Ibéricos',
      contacto: 'Laura Jiménez',
      telefono: '+34 924 456 789',
      email: 'comercial@conservasibericos.es',
      direccion: 'C/ Aceituna 23, 06006 Badajoz',
      notas: 'Legumbres, conservas vegetales, frutos secos y especias.',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      nombre: 'Aceites Oliva Premium',
      contacto: 'Antonio Ruiz',
      telefono: '+34 953 567 890',
      email: 'ventas@aceitespremium.es',
      direccion: 'Carretera Jaén-Córdoba km 12, 23009 Jaén',
      notas: 'Aceite de oliva virgen extra variedad Picual y Arbequina. Garrafas 5L y botellas 500ml.',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      nombre: 'Bebidas Refrescantes del Levante',
      contacto: 'Isabel Moreno',
      telefono: '+34 965 678 901',
      email: 'pedidos@bebidaslevante.es',
      direccion: 'Pol. Ind. Las Atalayas, C/ Refresco 5, 03007 Alicante',
      notas: 'Aguas minerales, refrescos, zumos y bebidas isotónicas.',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
  ];
  saveProveedores(proveedores);

  // Materias Primas
  const materiasPrimas: MateriaPrima[] = [
    {
      id: generateId(),
      nombre: 'Tomate Raf',
      categoria: 'Frutas y Verduras',
      unidad: 'kg',
      proveedorId: proveedores[0].id,
      stockMinimo: 10,
      stockMaximo: 100,
      notas: 'Tomate de alta calidad para ensaladas',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      nombre: 'Lechuga Iceberg',
      categoria: 'Frutas y Verduras',
      unidad: 'unidad',
      proveedorId: proveedores[0].id,
      stockMinimo: 20,
      stockMaximo: 200,
      notas: 'Lechuga crujiente, ideal para ensaladas',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      nombre: 'Pimiento Rojo',
      categoria: 'Frutas y Verduras',
      unidad: 'kg',
      proveedorId: proveedores[0].id,
      stockMinimo: 15,
      stockMaximo: 80,
      notas: 'Pimiento rojo para asar y guisos',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      nombre: 'Pollo Entero',
      categoria: 'Carnes y Pescados',
      unidad: 'kg',
      proveedorId: proveedores[1].id,
      stockMinimo: 25,
      stockMaximo: 150,
      notas: 'Pollo de corral, fresco',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      nombre: 'Ternera Filete',
      categoria: 'Carnes y Pescados',
      unidad: 'kg',
      proveedorId: proveedores[1].id,
      stockMinimo: 10,
      stockMaximo: 80,
      notas: 'Ternera nacional, fileteada',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      nombre: 'Merluza Fresca',
      categoria: 'Carnes y Pescados',
      unidad: 'kg',
      proveedorId: proveedores[3].id,
      stockMinimo: 15,
      stockMaximo: 60,
      notas: 'Merluza de pincho, fresca del día',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      nombre: 'Leche Entera',
      categoria: 'Lácteos y Huevos',
      unidad: 'L',
      proveedorId: proveedores[2].id,
      stockMinimo: 50,
      stockMaximo: 500,
      notas: 'Leche entera pasteurizada 1L',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      nombre: 'Queso Manchego Curado',
      categoria: 'Lácteos y Huevos',
      unidad: 'kg',
      proveedorId: proveedores[2].id,
      stockMinimo: 5,
      stockMaximo: 40,
      notas: 'D.O. Manchego, curación 6 meses',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      nombre: 'Huevos Camperos',
      categoria: 'Lácteos y Huevos',
      unidad: 'unidad',
      proveedorId: proveedores[2].id,
      stockMinimo: 60,
      stockMaximo: 600,
      notas: 'Huevos de gallinas camperas, docena',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      nombre: 'Arroz Bomba',
      categoria: 'Cereales y Legumbres',
      unidad: 'kg',
      proveedorId: proveedores[4].id,
      stockMinimo: 20,
      stockMaximo: 200,
      notas: 'Arroz redondo para paella',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      nombre: 'Lentejas Pardinas',
      categoria: 'Cereales y Legumbres',
      unidad: 'kg',
      proveedorId: proveedores[5].id,
      stockMinimo: 15,
      stockMaximo: 100,
      notas: 'Lentejas pequeñas, cocción rápida',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      nombre: 'Aceite Oliva Virgen Extra',
      categoria: 'Aceites y Grasas',
      unidad: 'L',
      proveedorId: proveedores[6].id,
      stockMinimo: 20,
      stockMaximo: 100,
      notas: 'AOVE Picual, garrafa 5L',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      nombre: 'Sal Marina Gruesa',
      categoria: 'Condimentos y Especias',
      unidad: 'kg',
      proveedorId: proveedores[5].id,
      stockMinimo: 10,
      stockMaximo: 50,
      notas: 'Sal marina sin refinar',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      nombre: 'Pimentón Dulce',
      categoria: 'Condimentos y Especias',
      unidad: 'kg',
      proveedorId: proveedores[5].id,
      stockMinimo: 5,
      stockMaximo: 25,
      notas: 'Pimentón de la Vera, dulce',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      nombre: 'Agua Mineral Natural',
      categoria: 'Bebidas',
      unidad: 'L',
      proveedorId: proveedores[7].id,
      stockMinimo: 100,
      stockMaximo: 1000,
      notas: 'Botella 1.5L, manantial natural',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      nombre: 'Guisantes Congelados',
      categoria: 'Congelados',
      unidad: 'kg',
      proveedorId: proveedores[5].id,
      stockMinimo: 20,
      stockMaximo: 150,
      notas: 'Guisantes tiernos, IQF',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      nombre: 'Pan de Molde Integral',
      categoria: 'Panadería y Repostería',
      unidad: 'unidad',
      proveedorId: proveedores[4].id,
      stockMinimo: 30,
      stockMaximo: 200,
      notas: 'Pan integral, rebanado, 500g',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
  ];
  saveMateriasPrimas(materiasPrimas);

  // Lotes con fechas variadas para probar alertas
  const hoy = new Date();
  const lotes: Lote[] = [
    // Lotes frescos (verde)
    {
      id: generateId(),
      materiaPrimaId: materiasPrimas[0].id,
      proveedorId: materiasPrimas[0].proveedorId,
      numeroLote: 'TR-2024-001',
      fechaEntrada: formatDate(addDays(hoy, -2)),
      fechaCaducidad: formatDate(addDays(hoy, 15)),
      cantidad: 50,
      unidad: 'kg',
      ubicacion: 'Cámara 1 - Estante A',
      estado: 'disponible',
      notas: 'Entrada reciente, excelente estado',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      materiaPrimaId: materiasPrimas[1].id,
      proveedorId: materiasPrimas[1].proveedorId,
      numeroLote: 'LI-2024-001',
      fechaEntrada: formatDate(addDays(hoy, -1)),
      fechaCaducidad: formatDate(addDays(hoy, 10)),
      cantidad: 100,
      unidad: 'unidad',
      ubicacion: 'Cámara 1 - Estante B',
      estado: 'disponible',
      notas: '',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      materiaPrimaId: materiasPrimas[3].id,
      proveedorId: materiasPrimas[3].proveedorId,
      numeroLote: 'PO-2024-001',
      fechaEntrada: formatDate(addDays(hoy, -3)),
      fechaCaducidad: formatDate(addDays(hoy, 8)),
      cantidad: 80,
      unidad: 'kg',
      ubicacion: 'Congelador 1',
      estado: 'disponible',
      notas: 'Pollo fresco',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      materiaPrimaId: materiasPrimas[6].id,
      proveedorId: materiasPrimas[6].proveedorId,
      numeroLote: 'LE-2024-001',
      fechaEntrada: formatDate(addDays(hoy, -5)),
      fechaCaducidad: formatDate(addDays(hoy, 12)),
      cantidad: 200,
      unidad: 'L',
      ubicacion: 'Cámara 2 - Estante A',
      estado: 'disponible',
      notas: '',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    // Lotes en alerta amarilla (7-2 días)
    {
      id: generateId(),
      materiaPrimaId: materiasPrimas[2].id,
      proveedorId: materiasPrimas[2].proveedorId,
      numeroLote: 'PR-2024-001',
      fechaEntrada: formatDate(addDays(hoy, -10)),
      fechaCaducidad: formatDate(addDays(hoy, 5)),
      cantidad: 30,
      unidad: 'kg',
      ubicacion: 'Cámara 1 - Estante C',
      estado: 'alerta',
      notas: 'Próximo a caducar',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      materiaPrimaId: materiasPrimas[4].id,
      proveedorId: materiasPrimas[4].proveedorId,
      numeroLote: 'TF-2024-001',
      fechaEntrada: formatDate(addDays(hoy, -8)),
      fechaCaducidad: formatDate(addDays(hoy, 4)),
      cantidad: 40,
      unidad: 'kg',
      ubicacion: 'Cámara 2 - Estante B',
      estado: 'alerta',
      notas: 'Consumir pronto',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      materiaPrimaId: materiasPrimas[5].id,
      proveedorId: materiasPrimas[5].proveedorId,
      numeroLote: 'ME-2024-001',
      fechaEntrada: formatDate(addDays(hoy, -1)),
      fechaCaducidad: formatDate(addDays(hoy, 3)),
      cantidad: 25,
      unidad: 'kg',
      ubicacion: 'Cámara 3 - Pescados',
      estado: 'alerta',
      notas: 'Pescado muy fresco, consumir en 3 días',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      materiaPrimaId: materiasPrimas[8].id,
      proveedorId: materiasPrimas[8].proveedorId,
      numeroLote: 'HC-2024-001',
      fechaEntrada: formatDate(addDays(hoy, -14)),
      fechaCaducidad: formatDate(addDays(hoy, 6)),
      cantidad: 200,
      unidad: 'unidad',
      ubicacion: 'Cámara 2 - Estante C',
      estado: 'alerta',
      notas: '',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    // Lotes en alerta roja (1-2 días)
    {
      id: generateId(),
      materiaPrimaId: materiasPrimas[7].id,
      proveedorId: materiasPrimas[7].proveedorId,
      numeroLote: 'QM-2024-001',
      fechaEntrada: formatDate(addDays(hoy, -20)),
      fechaCaducidad: formatDate(addDays(hoy, 2)),
      cantidad: 15,
      unidad: 'kg',
      ubicacion: 'Cámara 2 - Estante D',
      estado: 'alerta',
      notas: 'URGENTE: Caduca en 2 días',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      materiaPrimaId: materiasPrimas[10].id,
      proveedorId: materiasPrimas[10].proveedorId,
      numeroLote: 'LP-2024-001',
      fechaEntrada: formatDate(addDays(hoy, -5)),
      fechaCaducidad: formatDate(addDays(hoy, 1)),
      cantidad: 50,
      unidad: 'kg',
      ubicacion: 'Despensa 1 - Estante A',
      estado: 'alerta',
      notas: 'URGENTE: Caduca mañana',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    // Lotes caducados (rojo - pasados)
    {
      id: generateId(),
      materiaPrimaId: materiasPrimas[9].id,
      proveedorId: materiasPrimas[9].proveedorId,
      numeroLote: 'LP-2024-002',
      fechaEntrada: formatDate(addDays(hoy, -30)),
      fechaCaducidad: formatDate(addDays(hoy, -5)),
      cantidad: 100,
      unidad: 'kg',
      ubicacion: 'Despensa 1 - Estante B',
      estado: 'caducado',
      notas: 'Caducado - retirar',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      materiaPrimaId: materiasPrimas[11].id,
      proveedorId: materiasPrimas[11].proveedorId,
      numeroLote: 'AO-2024-001',
      fechaEntrada: formatDate(addDays(hoy, -60)),
      fechaCaducidad: formatDate(addDays(hoy, -10)),
      cantidad: 30,
      unidad: 'L',
      ubicacion: 'Despensa 2 - Estante A',
      estado: 'caducado',
      notas: 'Caducado - desechar',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    // Lotes consumidos
    {
      id: generateId(),
      materiaPrimaId: materiasPrimas[12].id,
      proveedorId: materiasPrimas[12].proveedorId,
      numeroLote: 'SG-2024-001',
      fechaEntrada: formatDate(addDays(hoy, -15)),
      fechaCaducidad: formatDate(addDays(hoy, 20)),
      cantidad: 25,
      unidad: 'kg',
      ubicacion: 'Despensa 2 - Estante B',
      estado: 'consumido',
      notas: 'Consumido completamente',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      materiaPrimaId: materiasPrimas[13].id,
      proveedorId: materiasPrimas[13].proveedorId,
      numeroLote: 'PD-2024-001',
      fechaEntrada: formatDate(addDays(hoy, -10)),
      fechaCaducidad: formatDate(addDays(hoy, 5)),
      cantidad: 10,
      unidad: 'kg',
      ubicacion: 'Despensa 2 - Estante C',
      estado: 'consumido',
      notas: '',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    // Más lotes para variedad
    {
      id: generateId(),
      materiaPrimaId: materiasPrimas[14].id,
      proveedorId: materiasPrimas[14].proveedorId,
      numeroLote: 'AM-2024-001',
      fechaEntrada: formatDate(addDays(hoy, -3)),
      fechaCaducidad: formatDate(addDays(hoy, 180)),
      cantidad: 200,
      unidad: 'L',
      ubicacion: 'Almacén Bebidas - Estante 1',
      estado: 'disponible',
      notas: 'Larga caducidad',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      materiaPrimaId: materiasPrimas[15].id,
      proveedorId: materiasPrimas[15].proveedorId,
      numeroLote: 'GC-2024-001',
      fechaEntrada: formatDate(addDays(hoy, -2)),
      fechaCaducidad: formatDate(addDays(hoy, 365)),
      cantidad: 100,
      unidad: 'kg',
      ubicacion: 'Congelador 2',
      estado: 'disponible',
      notas: '',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
    {
      id: generateId(),
      materiaPrimaId: materiasPrimas[16].id,
      proveedorId: materiasPrimas[16].proveedorId,
      numeroLote: 'PM-2024-001',
      fechaEntrada: formatDate(addDays(hoy, -1)),
      fechaCaducidad: formatDate(addDays(hoy, 7)),
      cantidad: 80,
      unidad: 'unidad',
      ubicacion: 'Panadería - Estante 1',
      estado: 'alerta',
      notas: 'Pan fresco, caduca en una semana',
      createdAt: getCurrentISOString(),
      updatedAt: getCurrentISOString(),
    },
  ];
  saveLotes(lotes);
}

// Helper functions
function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

function formatDate(date: Date): string {
  return date.toISOString().split('T')[0];
}

// CSV Export functions
export function exportToCSV<T extends Record<string, unknown>>(data: T[], filename: string): void {
  if (data.length === 0) return;
  
  const headers = Object.keys(data[0]);
  const rows = data.map(obj => 
    headers.map(header => {
      const value = obj[header];
      if (value === null || value === undefined) return '';
      if (typeof value === 'string' && (value.includes(',') || value.includes('"') || value.includes('\n'))) {
        return `"${value.replace(/"/g, '""')}"`;
      }
      return String(value);
    }).join(',')
  );
  
  const csvContent = [headers.join(','), ...rows].join('\n');
  const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.setAttribute('href', url);
  link.setAttribute('download', `${filename}_${formatDate(new Date())}.csv`);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}