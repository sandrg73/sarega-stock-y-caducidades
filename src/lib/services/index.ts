// Services barrel export
export * from './proveedorService';
export * from './materiaPrimaService';
export * from './loteService';
export * from './entradaService';
export * from './movimientoService';
export * from './trazabilidadService';
export * from './alergenoService';
export * from './codigoService';
export * from './documentoService';
export * from './informeService';
export * from './informeExport';
export * from './dashboardService';
export * from './seguridadService';
export * from './alertaService';
export * from './auditoriaService';
export * from './nutricionService';
export * from './nutricionImportService';
export * from './recetaService';
export * from './escandalloService';
export * from './ordenElaboracionService';
export * from './fichaTecnicaService';
export * from './etiquetadoService';
export * from './menuService';
export * from './pruebasService';
export * from './initializeData';
export * from './csvExport';
export * from './empresaHelper';

// Re-export constants from types for backward compatibility
export {
  ALERTA_COLORES,
  DIAS_ALERTA_AMARILLO,
  DIAS_ALERTA_ROJO,
  CATEGORIAS_MATERIA_PRIMA,
  UNIDADES_MEDIDA,
  ESTADOS_LOTE
} from '../types';