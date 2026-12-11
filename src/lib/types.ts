export interface Proveedor {
  id: string;
  nombre: string;
  contacto: string;
  telefono: string;
  email: string;
  direccion: string;
  notas?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MateriaPrima {
  id: string;
  nombre: string;
  categoria: string;
  unidad: string;
  proveedorId: string;
  stockMinimo: number;
  stockMaximo: number;
  notas?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Lote {
  id: string;
  materiaPrimaId: string;
  proveedorId: string;
  numeroLote: string;
  fechaEntrada: string;
  fechaCaducidad: string;
  cantidad: number;
  unidad: string;
  ubicacion?: string;
  estado: 'disponible' | 'consumido' | 'caducado' | 'alerta';
  notas?: string;
  createdAt: string;
  updatedAt: string;
}

export type AlertaNivel = 'verde' | 'amarillo' | 'rojo';

export interface AlertaLote extends Lote {
  diasParaCaducar: number;
  nivelAlerta: AlertaNivel;
  materiaPrimaNombre: string;
  proveedorNombre: string;
}

export interface DashboardStats {
  totalProveedores: number;
  totalMateriasPrimas: number;
  totalLotes: number;
  lotesProximosCaducar: number;
  lotesCaducados: number;
  valorStockTotal: number;
}

export type TabType = 'dashboard' | 'proveedores' | 'materias-primas' | 'lotes' | 'alertas';

export const CATEGORIAS_MATERIA_PRIMA = [
  'Frutas y Verduras',
  'Carnes y Pescados',
  'Lácteos y Huevos',
  'Cereales y Legumbres',
  'Condimentos y Especias',
  'Aceites y Grasas',
  'Bebidas',
  'Congelados',
  'Panadería y Repostería',
  'Otros',
] as const;

export const UNIDADES_MEDIDA = [
  'kg',
  'g',
  'L',
  'ml',
  'unidad',
  'caja',
  'bolsa',
  'palet',
] as const;

export const ESTADOS_LOTE = [
  { value: 'disponible', label: 'Disponible', color: 'success' },
  { value: 'consumido', label: 'Consumido', color: 'muted' },
  { value: 'caducado', label: 'Caducado', color: 'destructive' },
  { value: 'alerta', label: 'En Alerta', color: 'warning' },
] as const;
