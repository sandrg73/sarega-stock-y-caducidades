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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell, TableFooter } from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Toast, Toaster } from '@/components/ui/toast';
import { useToast } from '@/components/ui/use-toast';
import {
  Plus, Search, Download, Edit, Trash2, Filter, ChevronUp, ChevronDown,
  Box, Calendar, Package, Truck, AlertTriangle, CheckCircle, AlertCircle,
  Clock, MoreHorizontal, Eye, RotateCcw
} from '@/components/ui/icons';
import { cn } from '@/lib/utils';
import {
  getLotes,
  addLote,
  updateLote,
  deleteLote,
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
  ESTADOS_LOTE
} from '@/lib/storage';

const COLUMNS = [
  { key: 'numeroLote', label: 'Nº Lote' },
  { key: 'materiaPrimaId', label: 'Materia Prima' },
  { key: 'proveedorId', label: 'Proveedor' },
  { key: 'fechaEntrada', label: 'Entrada' },
  { key: 'fechaCaducidad', label: 'Caducidad' },
  { key: 'diasRestantes', label: 'Días' },
  { key: 'estado', label: 'Estado' },
  { key: 'cantidad', label: 'Cantidad' },
  { key: 'ubicacion', label: 'Ubicación' },
] as const;

type SortableKey = 'numeroLote' | 'materiaPrimaId' | 'proveedorId' | 'fechaEntrada' | 'fechaCaducidad' | 'cantidad' | 'ubicacion';

export default function Lotes() {
  const [lotes, setLotes] = useState<Lote[]>([]);
  const [filteredLotes, setFilteredLotes] = useState<Lote[]>([]);
  const [materiasPrimas, setMateriasPrimas] = useState<MateriaPrima[]>([]);
  const [proveedores, setProveedores] = useState<Proveedor[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [estadoFilter, setEstadoFilter] = useState('all');
  const [alertaFilter, setAlertaFilter] = useState('all');
  const [sortConfig, setSortConfig] = useState<{ key: SortableKey; direction: 'asc' | 'desc' }>({ key: 'fechaCaducidad', direction: 'asc' });
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingLote, setEditingLote] = useState<Lote | null>(null);
  const [formData, setFormData] = useState<Omit<Lote, 'id' | 'createdAt' | 'updatedAt'>>({
    materiaPrimaId: '',
    proveedorId: '',
    numeroLote: '',
    fechaEntrada: format(new Date(), 'yyyy-MM-dd'),
    fechaCaducidad: '',
    cantidad: 0,
    unidad: '',
    ubicacion: '',
    estado: 'disponible',
    notas: '',
  });
  const [submitting, setSubmitting] = useState(false);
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
    setFilteredLotes(lotesData);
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
  const enrichedLotes = useMemo(() => {
    return lotes.map(lote => {
      const diasRestantes = calculateDiasRestantes(lote.fechaCaducidad);
      const nivelAlerta = getAlertaNivel(diasRestantes, lote.estado);
      return {
        ...lote,
        diasRestantes,
        nivelAlerta,
        materiaPrimaNombre: getMateriaNombre(lote.materiaPrimaId),
        proveedorNombre: getProveedorNombre(lote.proveedorId),
        unidad: getUnidad(lote.materiaPrimaId),
      };
    });
  }, [lotes, materiasPrimas, proveedores]);

  // Filter and sort
  useEffect(() => {
    let result = [...enrichedLotes];
    
    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      result = result.filter(l => 
        l.numeroLote.toLowerCase().includes(term) ||
        l.materiaPrimaNombre.toLowerCase().includes(term) ||
        l.proveedorNombre.toLowerCase().includes(term) ||
        l.ubicacion.toLowerCase().includes(term)
      );
    }
    
    if (estadoFilter !== 'all') {
      result = result.filter(l => l.estado === estadoFilter);
    }
    
    if (alertaFilter !== 'all') {
      result = result.filter(l => l.nivelAlerta === alertaFilter);
    }
    
    result.sort((a, b) => {
      let aVal: string | number = a[sortConfig.key];
      let bVal: string | number = b[sortConfig.key];
      
      if (sortConfig.key === 'materiaPrimaId') {
        aVal = a.materiaPrimaNombre;
        bVal = b.materiaPrimaNombre;
      } else if (sortConfig.key === 'proveedorId') {
        aVal = a.proveedorNombre;
        bVal = b.proveedorNombre;
      } else if (sortConfig.key === 'diasRestantes') {
        aVal = a.diasRestantes;
        bVal = b.diasRestantes;
      }
      
      if (aVal < bVal) return sortConfig.direction === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortConfig.direction === 'asc' ? 1 : -1;
      return 0;
    });
    
    setFilteredLotes(result);
  }, [enrichedLotes, searchTerm, estadoFilter, alertaFilter, sortConfig]);

  const handleSort = (key: SortableKey) => {
    setSortConfig(prev => ({
      key,
      direction: prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc'
    }));
  };

  const openCreateDialog = () => {
    setEditingLote(null);
    resetForm();
    setDialogOpen(true);
  };

  const openEditDialog = (lote: Lote) => {
    setEditingLote(lote);
    setFormData({
      materiaPrimaId: lote.materiaPrimaId,
      proveedorId: lote.proveedorId,
      numeroLote: lote.numeroLote,
      fechaEntrada: lote.fechaEntrada,
      fechaCaducidad: lote.fechaCaducidad,
      cantidad: lote.cantidad,
      unidad: lote.unidad,
      ubicacion: lote.ubicacion || '',
      estado: lote.estado,
      notas: lote.notas || '',
    });
    setDialogOpen(true);
  };

  const resetForm = () => {
    const today = format(new Date(), 'yyyy-MM-dd');
    const nextWeek = format(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), 'yyyy-MM-dd');
    setFormData({
      materiaPrimaId: materiasPrimas[0]?.id || '',
      proveedorId: proveedores[0]?.id || '',
      numeroLote: '',
      fechaEntrada: today,
      fechaCaducidad: nextWeek,
      cantidad: 0,
      unidad: '',
      ubicacion: '',
      estado: 'disponible',
      notas: '',
    });
  };

  // Update unidad when materiaPrima changes
  useEffect(() => {
    if (formData.materiaPrimaId) {
      const unidad = getUnidad(formData.materiaPrimaId);
      if (unidad) setFormData(prev => ({ ...prev, unidad }));
    }
  }, [formData.materiaPrimaId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    
    try {
      const dataToSubmit = {
        ...formData,
        proveedorId: formData.proveedorId || materiasPrimas.find(m => m.id === formData.materiaPrimaId)?.proveedorId || '',
      };
      
      if (editingLote) {
        updateLote(editingLote.id, dataToSubmit);
        toast({ title: 'Lote actualizado', description: 'Los cambios se han guardado correctamente.' });
      } else {
        addLote(dataToSubmit);
        toast({ title: 'Lote creado', description: 'El lote se ha añadido correctamente.' });
      }
      setDialogOpen(false);
      loadData();
    } catch (error) {
      toast({ 
        title: 'Error', 
        description: 'No se ha podido guardar el lote.',
        variant: 'destructive' 
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = (id: string) => {
    if (confirm('¿Estás seguro de que quieres eliminar este lote?')) {
      deleteLote(id);
      toast({ title: 'Lote eliminado', description: 'El lote se ha eliminado correctamente.' });
      loadData();
    }
  };

  const handleExportCSV = () => {
    const dataToExport = filteredLotes.map(l => ({
      'Nº Lote': l.numeroLote,
      'Materia Prima': l.materiaPrimaNombre,
      Proveedor: l.proveedorNombre,
      Entrada: format(parseISO(l.fechaEntrada), 'dd/MM/yyyy', { locale: es }),
      Caducidad: format(parseISO(l.fechaCaducidad), 'dd/MM/yyyy', { locale: es }),
      'Días Restantes': l.diasRestantes,
      Estado: l.estado,
      Cantidad: l.cantidad,
      Unidad: l.unidad,
      Ubicación: l.ubicacion || '',
      'Nivel Alerta': l.nivelAlerta,
      Notas: l.notas || '',
    }));
    exportToCSV(dataToExport, 'lotes');
    toast({ title: 'Exportado', description: 'CSV descargado correctamente.' });
  };

  // Render estado badge
  const renderEstadoBadge = (estado: Lote['estado']) => {
    const config = ESTADOS_LOTE.find(e => e.value === estado);
    const Icon = config?.value === 'disponible' ? CheckCircle : 
                 config?.value === 'alerta' ? AlertTriangle :
                 config?.value === 'caducado' ? AlertCircle : Clock;
    return (
      <Badge className={cn('gap-1', 
        estado === 'disponible' && 'bg-green-100 text-green-700',
        estado === 'alerta' && 'bg-yellow-100 text-yellow-700',
        estado === 'caducado' && 'bg-red-100 text-red-700',
        estado === 'consumido' && 'bg-gray-100 text-gray-700'
      )}>
        <Icon className="h-3 w-3" />
        {config?.label}
      </Badge>
    );
  };

  // Render alert badge
  const renderAlertaBadge = (nivel: AlertaNivel, dias: number) => {
    const styles = ALERTA_COLORES[nivel];
    const labels: Record<AlertaNivel, string> = {
      verde: 'Normal',
      amarillo: 'Próximo',
      rojo: 'Urgente',
    };
    return (
      <Badge className={cn('gap-1', styles.bg, styles.text, styles.border)}>
        {nivel === 'rojo' && <AlertCircle className="h-3 w-3" />}
        {nivel === 'amarillo' && <AlertTriangle className="h-3 w-3" />}
        {nivel === 'verde' && <CheckCircle className="h-3 w-3" />}
        <span>{labels[nivel]}</span>
        <span className="text-xs opacity-80">
          {dias < 0 ? `${Math.abs(dias)}d vencido` : dias === 0 ? 'Hoy' : `${dias}d`}
        </span>
      </Badge>
    );
  };

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <Card><CardContent className="h-24 bg-muted/50" /></Card>
        <Card><CardContent className="h-64 bg-muted/50" /></Card>
      </div>
    );
  }

  // Count alerts for badges
  const alertCounts = useMemo(() => {
    return enrichedLotes.reduce((acc, l) => {
      acc[l.nivelAlerta]++;
      return acc;
    }, { verde: 0, amarillo: 0, rojo: 0 } as Record<AlertaNivel, number>);
  }, [enrichedLotes]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <Box className="h-6 w-6 text-primary" />
            Lotes y Caducidades
          </h1>
          <p className="text-muted-foreground mt-1">
            Gestión de lotes con control de caducidades por semáforo
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={handleExportCSV} disabled={filteredLotes.length === 0}>
            <Download className="h-4 w-4 mr-2" /> Exportar CSV
          </Button>
          <Button onClick={openCreateDialog}>
            <Plus className="h-4 w-4 mr-2" /> Nuevo Lote
          </Button>
        </div>
      </div>

      {/* Alert Summary Badges */}
      <Card>
        <CardContent className="pt-4">
          <div className="flex flex-wrap gap-3">
            <Badge className={cn('px-3 py-2 text-sm', ALERTA_COLORES.rojo.bg, ALERTA_COLORES.rojo.text, ALERTA_COLORES.rojo.border)}>
              <AlertCircle className="h-4 w-4 mr-1" />
              Urgente (&lt;{DIAS_ALERTA_ROJO}d): {alertCounts.rojo}
            </Badge>
            <Badge className={cn('px-3 py-2 text-sm', ALERTA_COLORES.amarillo.bg, ALERTA_COLORES.amarillo.text, ALERTA_COLORES.amarillo.border)}>
              <AlertTriangle className="h-4 w-4 mr-1" />
              Próximo ({DIAS_ALERTA_ROJO}-{DIAS_ALERTA_AMARILLO}d): {alertCounts.amarillo}
            </Badge>
            <Badge className={cn('px-3 py-2 text-sm', ALERTA_COLORES.verde.bg, ALERTA_COLORES.verde.text, ALERTA_COLORES.verde.border)}>
              <CheckCircle className="h-4 w-4 mr-1" />
              Normal (&amp;gt;{DIAS_ALERTA_AMARILLO}d): {alertCounts.verde}
            </Badge>
            <Badge variant="secondary" className="px-3 py-2 text-sm">
              Total: {enrichedLotes.length}
            </Badge>
          </div>
        </CardContent>
      </Card>

      {/* Search and Filters */}
      <Card>
        <CardContent className="pt-4">
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Buscar lotes..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-10"
              />
            </div>
            <Select value={estadoFilter} onValueChange={setEstadoFilter}>
              <SelectTrigger className="w-full sm:w-[160px]">
                <SelectValue placeholder="Estado" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos los estados</SelectItem>
                {ESTADOS_LOTE.map(e => (
                  <SelectItem key={e.value} value={e.value}>{e.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={alertaFilter} onValueChange={setAlertaFilter}>
              <SelectTrigger className="w-full sm:w-[160px]">
                <SelectValue placeholder="Nivel alerta" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos los niveles</SelectItem>
                <SelectItem value="rojo">🔴 Urgente</SelectItem>
                <SelectItem value="amarillo">🟡 Próximo</SelectItem>
                <SelectItem value="verde">🟢 Normal</SelectItem>
              </SelectContent>
            </Select>
            <Badge className="self-center px-3 py-1">
              {filteredLotes.length} de {lotes.length} lotes
            </Badge>
          </div>
        </CardContent>
      </Card>

      {/* Table */}
      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  {COLUMNS.map((col) => (
                    <TableHead
                      key={col.key}
                      className={cn("cursor-pointer hover:bg-muted", col.key === 'diasRestantes' && '!w-[80px]')}
                      onClick={() => col.key !== 'diasRestantes' && handleSort(col.key as SortableKey)}
                    >
                      <div className="flex items-center gap-1">
                        {col.label}
                        {sortConfig.key === col.key && (
                          sortConfig.direction === 'asc' ? (
                            <ChevronUp className="h-3 w-3" />
                          ) : (
                            <ChevronDown className="h-3 w-3" />
                          )
                        )}
                      </div>
                    </TableHead>
                  ))}
                  <TableHead className="w-24 text-center">Acciones</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredLotes.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={10} className="py-12 text-center text-muted-foreground">
                      {lotes.length === 0 ? (
                        <div className="flex flex-col items-center gap-2">
                          <Box className="h-12 w-12 text-muted-foreground/50" />
                          <p>No hay lotes registrados</p>
                          <Button variant="outline" onClick={openCreateDialog} className="mt-2">
                            <Plus className="h-4 w-4 mr-2" /> Crear el primero
                          </Button>
                        </div>
                      ) : (
                        'No se encontraron lotes con esos filtros'
                      )}
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredLotes.map((lote) => {
                    const alertStyles = ALERTA_COLORES[lote.nivelAlerta];
                    const rowClass = cn('hover:bg-muted/50 transition-colors',
                      lote.nivelAlerta === 'rojo' && 'bg-red-50',
                      lote.nivelAlerta === 'amarillo' && 'bg-yellow-50',
                      lote.estado === 'caducado' && 'bg-red-50',
                      lote.estado === 'consumido' && 'bg-gray-50'
                    );
                    return (
                      <TableRow key={lote.id} className={rowClass}>
                        <TableCell className="font-medium font-mono">{lote.numeroLote}</TableCell>
                        <TableCell className="max-w-[180px] truncate">{lote.materiaPrimaNombre}</TableCell>
                        <TableCell className="max-w-[180px] truncate">{lote.proveedorNombre}</TableCell>
                        <TableCell>{format(parseISO(lote.fechaEntrada), 'dd/MM/yyyy', { locale: es })}</TableCell>
                        <TableCell className="font-medium">
                          {format(parseISO(lote.fechaCaducidad), 'dd/MM/yyyy', { locale: es })}
                        </TableCell>
                        <TableCell className={cn('font-mono font-semibold text-center', alertStyles.text)}>
                          {lote.diasRestantes < 0 ? (
                            <span className="flex items-center justify-center gap-1">
                              <AlertCircle className="h-3.5 w-3.5" />
                              {Math.abs(lote.diasRestantes)}d
                            </span>
                          ) : lote.diasRestantes === 0 ? (
                            <span className="flex items-center justify-center gap-1 text-red-600">
                              <Clock className="h-3.5 w-3.5" />
                              Hoy
                            </span>
                          ) : (
                            lote.diasRestantes
                          )}
                        </TableCell>
                        <TableCell>{renderEstadoBadge(lote.estado)}</TableCell>
                        <TableCell className="text-center font-mono">{lote.cantidad} {lote.unidad}</TableCell>
                        <TableCell className="max-w-[150px] truncate">{lote.ubicacion || '-'}</TableCell>
                        <TableCell className="text-center">
                          <div className="flex items-center justify-center gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => openEditDialog(lote)}
                              className="text-muted-foreground hover:text-primary"
                              aria-label="Editar lote"
                            >
                              <Edit className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => handleDelete(lote.id)}
                              className="text-muted-foreground hover:text-destructive"
                              aria-label="Eliminar lote"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={10} className="text-sm text-muted-foreground flex items-center justify-between">
                    <span>Total: {filteredLotes.length} lotes</span>
                    <div className="flex items-center gap-4">
                      <Badge className={cn('gap-1', ALERTA_COLORES.rojo.bg, ALERTA_COLORES.rojo.text)}>
                        <AlertCircle className="h-3 w-3" /> {alertCounts.rojo}
                      </Badge>
                      <Badge className={cn('gap-1', ALERTA_COLORES.amarillo.bg, ALERTA_COLORES.amarillo.text)}>
                        <AlertTriangle className="h-3 w-3" /> {alertCounts.amarillo}
                      </Badge>
                      <Badge className={cn('gap-1', ALERTA_COLORES.verde.bg, ALERTA_COLORES.verde.text)}>
                        <CheckCircle className="h-3 w-3" /> {alertCounts.verde}
                      </Badge>
                    </div>
                  </TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* Create/Edit Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingLote ? 'Editar Lote' : 'Nuevo Lote'}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit}>
            <div className="grid gap-4 py-4">
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="materiaPrimaId">Materia Prima *</Label>
                  <Select 
                    value={formData.materiaPrimaId} 
                    onValueChange={v => setFormData(prev => ({ ...prev, materiaPrimaId: v }))}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Seleccionar materia prima" />
                    </SelectTrigger>
                    <SelectContent>
                      {materiasPrimas.map(m => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.nombre} ({m.categoria})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="proveedorId">Proveedor *</Label>
                  <Select 
                    value={formData.proveedorId} 
                    onValueChange={v => setFormData(prev => ({ ...prev, proveedorId: v }))}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Seleccionar proveedor" />
                    </SelectTrigger>
                    <SelectContent>
                      {proveedores.map(p => (
                        <SelectItem key={p.id} value={p.id}>{p.nombre}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="numeroLote">Nº Lote *</Label>
                  <Input
                    id="numeroLote"
                    value={formData.numeroLote}
                    onChange={(e) => setFormData(prev => ({ ...prev, numeroLote: e.target.value }))}
                    placeholder="Ej: TR-2024-001"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="unidad">Unidad</Label>
                  <Input
                    id="unidad"
                    value={formData.unidad}
                    onChange={(e) => setFormData(prev => ({ ...prev, unidad: e.target.value }))}
                    placeholder="kg, L, unidad..."
                    readOnly
                  />
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="fechaEntrada">Fecha Entrada *</Label>
                  <Input
                    id="fechaEntrada"
                    type="date"
                    value={formData.fechaEntrada}
                    onChange={(e) => setFormData(prev => ({ ...prev, fechaEntrada: e.target.value }))}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="fechaCaducidad">Fecha Caducidad *</Label>
                  <Input
                    id="fechaCaducidad"
                    type="date"
                    value={formData.fechaCaducidad}
                    onChange={(e) => setFormData(prev => ({ ...prev, fechaCaducidad: e.target.value }))}
                    required
                  />
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="cantidad">Cantidad *</Label>
                  <Input
                    id="cantidad"
                    type="number"
                    min="0"
                    step="0.01"
                    value={formData.cantidad}
                    onChange={(e) => setFormData(prev => ({ ...prev, cantidad: parseFloat(e.target.value) || 0 }))}
                    placeholder="0"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="estado">Estado</Label>
                  <Select value={formData.estado} onValueChange={v => setFormData(prev => ({ ...prev, estado: v as Lote['estado'] }))}>
                    <SelectTrigger>
                      <SelectValue placeholder="Estado" />
                    </SelectTrigger>
                    <SelectContent>
                      {ESTADOS_LOTE.map(e => (
                        <SelectItem key={e.value} value={e.value}>{e.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ubicacion">Ubicación</Label>
                  <Input
                    id="ubicacion"
                    value={formData.ubicacion}
                    onChange={(e) => setFormData(prev => ({ ...prev, ubicacion: e.target.value }))}
                    placeholder="Cámara 1 - Estante A"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="notas">Notas</Label>
                <Textarea
                  id="notas"
                  value={formData.notas}
                  onChange={(e) => setFormData(prev => ({ ...prev, notas: e.target.value }))}
                  placeholder="Observaciones, condiciones especiales..."
                  rows={3}
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Guardando...' : editingLote ? 'Actualizar' : 'Crear'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Toaster />
    </div>
  );
}