'use client';

import { useState, useEffect, useMemo } from 'react';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { 
  Card, 
  CardContent, 
  CardHeader, 
  CardTitle 
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Progress } from '@/components/ui/progress';
import { Toast, Toaster } from '@/components/ui/toast';
import { useToast } from '@/components/ui/use-toast';
import {
  AlertTriangle, CheckCircle, AlertCircle, Clock, Download, Filter, ChevronUp, ChevronDown,
  Box, Calendar, Package, Truck, MoreHorizontal, Eye, RotateCcw, RefreshCw,
  TrendingUp, TrendingDown, Minus, Plus, Info
} from '@/components/ui/icons';
import { cn } from '@/lib/utils';
import {
  getLotes,
  getMateriasPrimas,
  getProveedores,
  type Lote,
  type MateriaPrima,
  type Proveedor,
  exportToCSV,
  DIAS_ALERTA_AMARILLO,
  DIAS_ALERTA_ROJO,
  ALERTA_COLORES,
  type AlertaNivel,
  type AlertaLote
} from '@/lib/storage';

type TabType = 'all' | 'rojo' | 'amarillo' | 'verde' | 'caducados';

const TABS: { id: TabType; label: string; icon: React.ReactNode; color: string }[] = [
  { id: 'all', label: 'Todas', icon: <AlertTriangle className="h-4 w-4" />, color: 'text-primary' },
  { id: 'rojo', label: 'Urgente', icon: <AlertCircle className="h-4 w-4" />, color: 'text-red-500' },
  { id: 'amarillo', label: 'Próximo', icon: <AlertTriangle className="h-4 w-4" />, color: 'text-yellow-500' },
  { id: 'verde', label: 'Normal', icon: <CheckCircle className="h-4 w-4" />, color: 'text-green-500' },
  { id: 'caducados', label: 'Caducados', icon: <Clock className="h-4 w-4" />, color: 'text-gray-500' },
];

export default function Alertas() {
  const [lotes, setLotes] = useState<Lote[]>([]);
  const [materiasPrimas, setMateriasPrimas] = useState<MateriaPrima[]>([]);
  const [proveedores, setProveedores] = useState<Proveedor[]>([]);
  const [activeTab, setActiveTab] = useState<TabType>('all');
  const [sortConfig, setSortConfig] = useState<{ key: string; direction: 'asc' | 'desc' }>({ key: 'fechaCaducidad', direction: 'asc' });
  const [loading, setLoading] = useState(true);
  const { toast } = useToast();

  // Load data
  useEffect(() => {
    loadData();
  }, []);

  const loadData = () => {
    const lotesData = getLotes();
    const materiasData = getMateriasPrimas();
    const proveedoresData = getProveedores();
    setLotes(lotesData);
    setMateriasPrimas(materiasData);
    setProveedores(proveedoresData);
    setLoading(false);
  };

  // Get related names
  const getMateriaNombre = (id: string) => materiasPrimas.find(m => m.id === id)?.nombre || 'Desconocida';
  const getProveedorNombre = (id: string) => proveedores.find(p => p.id === id)?.nombre || 'Desconocido';
  const getUnidad = (materiaPrimaId: string) => materiasPrimas.find(m => m.id === materiaPrimaId)?.unidad || '';

  // Calculate days remaining and alert level
  const calculateDiasRestantes = (fechaCaducidad: string): number => {
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const caducidad = new Date(fechaCaducidad);
    caducidad.setHours(0, 0, 0, 0);
    return Math.ceil((caducidad.getTime() - hoy.getTime()) / (1000 * 60 * 60 * 24));
  };

  const getAlertaNivel = (dias: number, estado: Lote['estado']): AlertaNivel => {
    if (estado === 'caducado' || dias < 0) return 'rojo';
    if (dias <= DIAS_ALERTA_ROJO) return 'rojo';
    if (dias <= DIAS_ALERTA_AMARILLO) return 'amarillo';
    return 'verde';
  };

  // Enrich lotes with calculated fields
  const alertasLotes = useMemo((): AlertaLote[] => {
    return lotes.map(lote => {
      const diasRestantes = calculateDiasRestantes(lote.fechaCaducidad);
      const nivelAlerta = getAlertaNivel(diasRestantes, lote.estado);
      return {
        ...lote,
        diasRestantes,
        nivelAlerta,
        materiaPrimaNombre: getMateriaNombre(lote.materiaPrimaId),
        proveedorNombre: getProveedorNombre(lote.proveedorId),
      };
    }).sort((a, b) => a.diasRestantes - b.diasRestantes);
  }, [lotes, materiasPrimas, proveedores]);

  // Filter by tab
  const filteredAlertas = useMemo(() => {
    switch (activeTab) {
      case 'rojo':
        return alertasLotes.filter(a => a.nivelAlerta === 'rojo' && a.estado !== 'caducado' && a.diasRestantes >= 0);
      case 'amarillo':
        return alertasLotes.filter(a => a.nivelAlerta === 'amarillo');
      case 'verde':
        return alertasLotes.filter(a => a.nivelAlerta === 'verde');
      case 'caducados':
        return alertasLotes.filter(a => a.estado === 'caducado' || a.diasRestantes < 0);
      default:
        return alertasLotes;
    }
  }, [alertasLotes, activeTab]);

  // Sort
  const sortedAlertas = useMemo(() => {
    return [...filteredAlertas].sort((a, b) => {
      let aVal: string | number = a[sortConfig.key as keyof AlertaLote];
      let bVal: string | number = b[sortConfig.key as keyof AlertaLote];
      
      if (sortConfig.key === 'materiaPrimaId') {
        aVal = a.materiaPrimaNombre;
        bVal = b.materiaPrimaNombre;
      } else if (sortConfig.key === 'proveedorId') {
        aVal = a.proveedorNombre;
        bVal = b.proveedorNombre;
      }
      
      if (aVal < bVal) return sortConfig.direction === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortConfig.direction === 'asc' ? 1 : -1;
      return 0;
    });
  }, [filteredAlertas, sortConfig]);

  const handleSort = (key: string) => {
    setSortConfig(prev => ({
      key,
      direction: prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc'
    }));
  };

  // Count for tabs
  const tabCounts = useMemo(() => {
    return {
      all: alertasLotes.length,
      rojo: alertasLotes.filter(a => a.nivelAlerta === 'rojo' && a.estado !== 'caducado' && a.diasRestantes >= 0).length,
      amarillo: alertasLotes.filter(a => a.nivelAlerta === 'amarillo').length,
      verde: alertasLotes.filter(a => a.nivelAlerta === 'verde').length,
      caducados: alertasLotes.filter(a => a.estado === 'caducado' || a.diasRestantes < 0).length,
    };
  }, [alertasLotes]);

  const handleExportCSV = () => {
    const dataToExport = sortedAlertas.map(a => ({
      'Nº Lote': a.numeroLote,
      'Materia Prima': a.materiaPrimaNombre,
      Proveedor: a.proveedorNombre,
      Entrada: format(parseISO(a.fechaEntrada), 'dd/MM/yyyy', { locale: es }),
      Caducidad: format(parseISO(a.fechaCaducidad), 'dd/MM/yyyy', { locale: es }),
      'Días Restantes': a.diasRestantes < 0 ? `Vencido hace ${Math.abs(a.diasRestantes)} días` : a.diasRestantes === 0 ? 'Hoy' : `${a.diasRestantes} días`,
      'Nivel Alerta': a.nivelAlerta.toUpperCase(),
      Estado: a.estado,
      Cantidad: `${a.cantidad} ${getUnidad(a.materiaPrimaId)}`,
      Ubicación: a.ubicacion || '',
      Notas: a.notas || '',
    }));
    exportToCSV(dataToExport, `alertas_${activeTab}`);
    toast({ title: 'Exportado', description: 'CSV descargado correctamente.' });
  };

  // Render alert card
  const renderAlertaCard = (alerta: AlertaLote) => {
    const styles = ALERTA_COLORES[alerta.nivelAlerta];
    const isCaducado = alerta.estado === 'caducado' || alerta.diasRestantes < 0;
    const diasAbs = Math.abs(alerta.diasRestantes);
    
    return (
      <Card 
        key={alerta.id} 
        className={cn(
          'hover:shadow-md transition-shadow',
          styles.border,
          isCaducado && 'bg-red-50 border-red-200',
          alerta.nivelAlerta === 'amarillo' && 'bg-yellow-50 border-yellow-200',
          alerta.nivelAlerta === 'rojo' && !isCaducado && 'bg-red-50 border-red-200',
          alerta.nivelAlerta === 'verde' && 'bg-green-50 border-green-200'
        )}
      >
        <CardContent className="p-4">
          <div className="flex items-start gap-4">
            {/* Alert indicator */}
            <div className={cn(
              'flex-shrink-0 w-12 h-12 rounded-xl flex items-center justify-center',
              styles.bg, styles.text
            )}>
              {isCaducado ? (
                <AlertCircle className="h-6 w-6" />
              ) : alerta.nivelAlerta === 'rojo' ? (
                <AlertTriangle className="h-6 w-6" />
              ) : alerta.nivelAlerta === 'amarillo' ? (
                <Clock className="h-6 w-6" />
              ) : (
                <CheckCircle className="h-6 w-6" />
              )}
            </div>
            
            {/* Main info */}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-semibold text-foreground truncate">{alerta.materiaPrimaNombre}</h3>
                <Badge className={cn(
                  'gap-1 font-medium',
                  isCaducado && 'bg-red-100 text-red-700',
                  alerta.nivelAlerta === 'rojo' && !isCaducado && 'bg-red-100 text-red-700',
                  alerta.nivelAlerta === 'amarillo' && 'bg-yellow-100 text-yellow-700',
                  alerta.nivelAlerta === 'verde' && 'bg-green-100 text-green-700'
                )}>
                  {isCaducado ? (
                    <>
                      <AlertCircle className="h-3 w-3" />
                      CADUCADO
                    </>
                  ) : alerta.nivelAlerta === 'rojo' ? (
                    <>
                      <AlertTriangle className="h-3 w-3" />
                      URGENTE
                    </>
                  ) : alerta.nivelAlerta === 'amarillo' ? (
                    <>
                      <Clock className="h-3 w-3" />
                      PRÓXIMO
                    </>
                  ) : (
                    <>
                      <CheckCircle className="h-3 w-3" />
                      NORMAL
                    </>
                  )}
                </Badge>
                <Badge variant="secondary" className="gap-1">
                  <Box className="h-3 w-3" />
                  {alerta.numeroLote}
                </Badge>
              </div>
              
              <div className="mt-2 flex flex-wrap gap-4 text-sm text-muted-foreground">
                <span className="flex items-center gap-1">
                  <Truck className="h-3.5 w-3.5" />
                  {alerta.proveedorNombre}
                </span>
                <span className="flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5" />
                  Caduca: {format(parseISO(alerta.fechaCaducidad), 'dd/MM/yyyy', { locale: es })}
                </span>
                <span className="flex items-center gap-1">
                  <Package className="h-3.5 w-3.5" />
                  {alerta.cantidad} {getUnidad(alerta.materiaPrimaId)}
                </span>
                {alerta.ubicacion && (
                  <span className="flex items-center gap-1">
                    <Box className="h-3.5 w-3.5" />
                    {alerta.ubicacion}
                  </span>
                )}
              </div>
              
              {alerta.notas && (
                <p className="mt-2 text-sm text-muted-foreground italic">{alerta.notas}</p>
              )}
            </div>
            
            {/* Days remaining / progress */}
            <div className="flex-shrink-0 w-48 text-right">
              <div className={cn('text-2xl font-bold', 
                isCaducado && 'text-red-600',
                alerta.nivelAlerta === 'rojo' && !isCaducado && 'text-red-600',
                alerta.nivelAlerta === 'amarillo' && 'text-yellow-600',
                alerta.nivelAlerta === 'verde' && 'text-green-600'
              )}>
                {isCaducado ? (
                  <>
                    +{diasAbs}d
                    <span className="block text-xs font-normal mt-1">vencido</span>
                  </>
                ) : alerta.diasRestantes === 0 ? (
                  <>
                    HOY
                    <span className="block text-xs font-normal mt-1">caduca</span>
                  </>
                ) : (
                  <>
                    {alerta.diasRestantes}d
                    <span className="block text-xs font-normal mt-1">restantes</span>
                  </>
                )}
              </div>
              
              {/* Progress bar for visual urgency */}
              {!isCaducado && alerta.diasRestantes <= 30 && (
                <div className="mt-2">
                  <Progress 
                    value={Math.max(0, Math.min(100, 100 - (alerta.diasRestantes / 30) * 100))} 
                    className={cn('h-1.5', 
                      alerta.nivelAlerta === 'rojo' && 'bg-red-500',
                      alerta.nivelAlerta === 'amarillo' && 'bg-yellow-500',
                      alerta.nivelAlerta === 'verde' && 'bg-green-500'
                    )}
                  />
                </div>
              )}
            </div>
          </div>
        </CardContent>
      </Card>
    );
  };

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <Card><CardContent className="h-24 bg-muted/50" /></Card>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[1,2,3,4,5,6].map(i => (
            <Card key={i}><CardContent className="h-48 bg-muted/50" /></Card>
          ))}
        </div>
      </div>
    );
  }

  // Check if no alerts
  if (alertasLotes.length === 0) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
                          <AlertTriangle className="h-6 w-6 text-primary" />
                          SAREGA STOCKS Y CADUCIDADES
                        </h1>
                        <p className="text-muted-foreground mt-1">
                          Semáforo de control de caducidades
                        </p>
          </div>
        </div>
        <Card className="text-center py-12">
          <CardContent>
            <div className="flex flex-col items-center gap-4">
              <CheckCircle className="h-16 w-16 text-green-400" />
              <h3 className="text-lg font-medium text-foreground">¡Todo bajo control!</h3>
              <p className="text-muted-foreground">
                No hay lotes registrados. Empieza añadiendo tus primeros lotes.
              </p>
              <Button asChild className="mt-4">
                <a href="/lotes">
                  <Plus className="h-4 w-4 mr-2" /> Ir a Lotes
                </a>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
                      <AlertTriangle className="h-6 w-6 text-primary" />
                      SAREGA STOCKS Y CADUCIDADES
                    </h1>
                    <p className="text-muted-foreground mt-1">
                                Semáforo de control: 🔴 Urgente (&amp;lt;{DIAS_ALERTA_ROJO}d) · 🟡 Próximo ({DIAS_ALERTA_ROJO}-{DIAS_ALERTA_AMARILLO}d) · 🟢 Normal (&amp;gt;{DIAS_ALERTA_AMARILLO}d)
                              </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={loadData}>
            <RefreshCw className="h-4 w-4 mr-2" /> Actualizar
          </Button>
          <Button variant="outline" onClick={handleExportCSV} disabled={sortedAlertas.length === 0}>
            <Download className="h-4 w-4 mr-2" /> Exportar CSV
          </Button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid gap-4 md:grid-cols-5">
        {TABS.map(tab => (
          <Card key={tab.id} className={cn(
            'cursor-pointer transition-all hover:shadow-md',
            activeTab === tab.id && 'ring-2 ring-primary'
          )} onClick={() => setActiveTab(tab.id)}>
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-muted-foreground">{tab.label}</p>
                  <p className="text-3xl font-bold text-foreground">{tabCounts[tab.id]}</p>
                </div>
                <div className={cn('p-3 rounded-xl', 
                  tab.id === 'rojo' && 'bg-red-100',
                  tab.id === 'amarillo' && 'bg-yellow-100',
                  tab.id === 'verde' && 'bg-green-100',
                  tab.id === 'caducados' && 'bg-gray-100',
                  tab.id === 'all' && 'bg-primary/10'
                )}>
                  <span className={cn('text-2xl', tab.color)}>{tab.icon}</span>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="grid w-full grid-cols-5">
          {TABS.map(tab => (
            <TabsTrigger 
              key={tab.id} 
              value={tab.id} 
              className={cn(
                'gap-1 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground',
                tab.id === 'rojo' && 'text-red-600',
                tab.id === 'amarillo' && 'text-yellow-600',
                tab.id === 'verde' && 'text-green-600',
                tab.id === 'caducados' && 'text-gray-600'
              )}
            >
              {tab.icon}
              <span>{tab.label}</span>
              <Badge 
                variant="secondary" 
                className={cn('ml-auto', 
                  tab.id === 'rojo' && 'bg-red-100 text-red-700',
                  tab.id === 'amarillo' && 'bg-yellow-100 text-yellow-700',
                  tab.id === 'verde' && 'bg-green-100 text-green-700',
                  tab.id === 'caducados' && 'bg-gray-100 text-gray-700'
                )}
              >
                {tabCounts[tab.id]}
              </Badge>
            </TabsTrigger>
          ))}
        </TabsList>

        {/* Tab Content */}
        {TABS.map(tab => (
          <TabsContent key={tab.id} value={tab.id} className="mt-4">
            {sortedAlertas.length === 0 ? (
              <Card className="text-center py-12 border-dashed">
                <CardContent>
                  <div className="flex flex-col items-center gap-3">
                    {tab.icon}
                    <h3 className="text-lg font-medium text-foreground">
                      {tab.id === 'all' ? 'No hay lotes registrados' : `No hay alertas ${tab.label.toLowerCase()}`}
                    </h3>
                    <p className="text-muted-foreground">
                      {tab.id === 'all' 
                        ? 'Empieza añadiendo tus primeros lotes en la sección Lotes'
                        : '¡Excelente! Todo está en orden en esta categoría.'}
                    </p>
                    {tab.id === 'all' && (
                      <Button asChild className="mt-4">
                        <a href="/lotes">
                          <Plus className="h-4 w-4 mr-2" /> Ir a Lotes
                        </a>
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {sortedAlertas.map(renderAlertaCard)}
              </div>
            )}
          </TabsContent>
        ))}
      </Tabs>

      {/* Legend */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Info className="h-5 w-5" />
            Leyenda del Semáforo
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-4">
            <div className={cn('p-3 rounded-lg flex items-center gap-3', ALERTA_COLORES.rojo.bg, ALERTA_COLORES.rojo.border)}>
              <div className="w-4 h-4 rounded-full bg-red-500" />
              <div>
                <p className="font-medium text-red-700">🔴 Urgente / Caducado</p>
                <p className="text-sm text-red-600">Menos de {DIAS_ALERTA_ROJO} días o ya caducado. Acción inmediata requerida.</p>
              </div>
            </div>
            <div className={cn('p-3 rounded-lg flex items-center gap-3', ALERTA_COLORES.amarillo.bg, ALERTA_COLORES.amarillo.border)}>
              <div className="w-4 h-4 rounded-full bg-yellow-500" />
              <div>
                <p className="font-medium text-yellow-700">🟡 Próximo a caducar</p>
                <p className="text-sm text-yellow-600">Entre {DIAS_ALERTA_ROJO} y {DIAS_ALERTA_AMARILLO} días. Planificar consumo.</p>
              </div>
            </div>
            <div className={cn('p-3 rounded-lg flex items-center gap-3', ALERTA_COLORES.verde.bg, ALERTA_COLORES.verde.border)}>
              <div className="w-4 h-4 rounded-full bg-green-500" />
              <div>
                <p className="font-medium text-green-700">🟢 Normal</p>
                <p className="text-sm text-green-600">Más de {DIAS_ALERTA_AMARILLO} días. Sin riesgo inmediato.</p>
              </div>
            </div>
            <div className="p-3 rounded-lg flex items-center gap-3 bg-gray-100 border border-gray-200">
              <div className="w-4 h-4 rounded-full bg-gray-400" />
              <div>
                <p className="font-medium text-gray-700">⚫ Caducado</p>
                <p className="text-sm text-gray-600">Fecha de caducidad pasada. Retirar y desechar.</p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <Toaster />
    </div>
  );
}