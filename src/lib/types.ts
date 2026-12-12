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

export type AlertaNivel = 'rojo' | 'naranja' | 'amarillo' | 'verde' | 'gris';

export interface AlertaLote extends Lote {
  diasRestantes: number;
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
  { value: 'consumido', label: 'Consumido', color: 'muted' },
  { value: 'caducado', label: 'Caducado', color: 'destructive' },
  { value: 'alerta', label: 'En Alerta', color: 'warning' },
] as const;

export const ALERTA_COLORES: Record<AlertaNivel, { bg: string; text: string; border: string }> = {
  rojo: { bg: 'bg-red-50', text: 'text-red-700', border: 'border-red-200' },
  naranja: { bg: 'bg-orange-50', text: 'text-orange-700', border: 'border-orange-200' },
  amarillo: { bg: 'bg-yellow-50', text: 'text-yellow-700', border: 'border-yellow-200' },
  verde: { bg: 'bg-green-50', text: 'text-green-700', border: 'border-green-200' },
  gris: { bg: 'bg-gray-50', text: 'text-gray-600', border: 'border-gray-200' },
};

export const DIAS_ALERTA_AMARILLO = 7;
export const DIAS_ALERTA_ROJO = 2;
