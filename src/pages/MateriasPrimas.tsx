'use client';

import { useState, useEffect, useMemo } from 'react';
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
import { useToast } from '@/components/ui/use-toast';
import {
  Plus, Search, Download, Edit, Trash2, Filter, ChevronUp, ChevronDown,
  Package, Tag, Warehouse, Building2, MoreHorizontal, AlertTriangle, CheckCircle
} from '@/components/ui/icons';
import { cn } from '@/lib/utils';
import { materiaPrimaService, exportToCSV, CATEGORIAS_MATERIA_PRIMA, UNIDADES_MEDIDA } from '@/lib/services';
import type { MateriaPrima, Proveedor } from '@/lib/types';

const COLUMNS = [
  { key: 'nombre', label: 'Nombre' },
  { key: 'categoria', label: 'Categoría' },
  { key: 'unidad', label: 'Unidad' },
  { key: 'proveedorId', label: 'Proveedor' },
  { key: 'stockMinimo', label: 'Stock Mín' },
  { key: 'stockMaximo', label: 'Stock Máx' },
] as const;

export default function MateriasPrimas() {
  const [materias, setMaterias] = useState<MateriaPrima[]>([]);
  const [filteredMaterias, setFilteredMaterias] = useState<MateriaPrima[]>([]);
  const [proveedores, setProveedores] = useState<Proveedor[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [categoriaFilter, setCategoriaFilter] = useState('all');
  const [sortConfig, setSortConfig] = useState<{ key: string; direction: 'asc' | 'desc' }>({ key: 'nombre', direction: 'asc' });
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingMateria, setEditingMateria] = useState<MateriaPrima | null>(null);
  const [formData, setFormData] = useState<Omit<MateriaPrima, 'id' | 'createdAt' | 'updatedAt'>>({
    nombre: '',
    categoria: '',
    unidad: '',
    proveedorId: '',
    stockMinimo: 0,
    stockMaximo: 0,
    notas: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const { toast } = useToast();

  // Load data
  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      const [materiasData, proveedoresData] = await Promise.all([
        materiaPrimaService.getAll(),
        materiaPrimaService.getProveedores(),
      ]);
      setMaterias(materiasData);
      setFilteredMaterias(materiasData);
      setProveedores(proveedoresData);
    } catch (error) {
      toast({ 
        title: 'Error', 
        description: 'No se pudieron cargar los datos.',
        variant: 'destructive' 
      });
    } finally {
      setLoading(false);
    }
  };

  // Get proveedor name
  const getProveedorNombre = (proveedorId: string) => {
    const prov = proveedores.find(p => p.id === proveedorId);
    return prov ? prov.nombre : 'Desconocido';
  };

  // Filter and sort
  useEffect(() => {
    let result = [...materias];
    
    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      result = result.filter(m => 
        m.nombre.toLowerCase().includes(term) ||
        m.categoria.toLowerCase().includes(term) ||
        getProveedorNombre(m.proveedorId).toLowerCase().includes(term)
      );
    }
    
    if (categoriaFilter !== 'all') {
      result = result.filter(m => m.categoria === categoriaFilter);
    }
    
    result.sort((a, b) => {
      let aVal: string | number = a[sortConfig.key as keyof MateriaPrima];
      let bVal: string | number = b[sortConfig.key as keyof MateriaPrima];
      
      if (sortConfig.key === 'proveedorId') {
        aVal = getProveedorNombre(a.proveedorId);
        bVal = getProveedorNombre(b.proveedorId);
      }
      
      if (aVal < bVal) return sortConfig.direction === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortConfig.direction === 'asc' ? 1 : -1;
      return 0;
    });
    
    setFilteredMaterias(result);
  }, [materias, searchTerm, categoriaFilter, sortConfig, proveedores]);

  const handleSort = (key: string) => {
    setSortConfig(prev => ({
      key,
      direction: prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc'
    }));
  };

  const openCreateDialog = () => {
    setEditingMateria(null);
    resetForm();
    setDialogOpen(true);
  };

  const openEditDialog = (materia: MateriaPrima) => {
    setEditingMateria(materia);
    setFormData({
      nombre: materia.nombre,
      categoria: materia.categoria,
      unidad: materia.unidad,
      proveedorId: materia.proveedorId,
      stockMinimo: materia.stockMinimo,
      stockMaximo: materia.stockMaximo,
      notas: materia.notas || '',
    });
    setDialogOpen(true);
  };

  const resetForm = () => {
    setFormData({
      nombre: '',
      categoria: CATEGORIAS_MATERIA_PRIMA[0],
      unidad: UNIDADES_MEDIDA[0],
      proveedorId: proveedores[0]?.id || '',
      stockMinimo: 0,
      stockMaximo: 0,
      notas: '',
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    
    try {
      if (editingMateria) {
        await materiaPrimaService.update(editingMateria.id, formData);
        toast({ title: 'Materia prima actualizada', description: 'Los cambios se han guardado correctamente.' });
      } else {
        await materiaPrimaService.create(formData);
        toast({ title: 'Materia prima creada', description: 'La materia prima se ha añadido correctamente.' });
      }
      setDialogOpen(false);
      loadData();
    } catch (error) {
      toast({ 
        title: 'Error', 
        description: error instanceof Error ? error.message : 'No se ha podido guardar la materia prima.',
        variant: 'destructive' 
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (confirm('¿Estás seguro de que quieres eliminar esta materia prima?')) {
      try {
        await materiaPrimaService.delete(id);
        toast({ title: 'Materia prima eliminada', description: 'La materia prima se ha eliminado correctamente.' });
        loadData();
      } catch (error) {
        toast({ 
          title: 'Error', 
          description: 'No se ha podido eliminar la materia prima.',
          variant: 'destructive' 
        });
      }
    }
  };

  const handleExportCSV = () => {
    const dataToExport = filteredMaterias.map(m => ({
      Nombre: m.nombre,
      Categoría: m.categoria,
      Unidad: m.unidad,
      Proveedor: getProveedorNombre(m.proveedorId),
      'Stock Mínimo': m.stockMinimo,
      'Stock Máximo': m.stockMaximo,
      Notas: m.notas || '',
      'Fecha Creación': new Date(m.createdAt).toLocaleDateString('es-ES'),
    }));
    exportToCSV(dataToExport, 'materias_primas');
    toast({ title: 'Exportado', description: 'CSV descargado correctamente.' });
  };

  // Calculate categories for filter
  const categorias = useMemo(() => {
    const cats = new Set(materias.map(m => m.categoria));
    return Array.from(cats).sort();
  }, [materias]);

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <Card><CardContent className="h-24 bg-muted/50" /></Card>
        <Card><CardContent className="h-64 bg-muted/50" /></Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <Package className="h-6 w-6 text-primary" />
            Materias Primas
          </h1>
          <p className="text-muted-foreground mt-1">
            Gestión de materias primas y configuración de stocks
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={handleExportCSV} disabled={filteredMaterias.length === 0}>
            <Download className="h-4 w-4 mr-2" /> Exportar CSV
          </Button>
          <Button onClick={openCreateDialog}>
            <Plus className="h-4 w-4 mr-2" /> Nueva Materia Prima
          </Button>
        </div>
      </div>

      {/* Search and Filters */}
      <Card>
        <CardContent className="pt-4">
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Buscar materias primas..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-10"
              />
            </div>
            <Select value={categoriaFilter} onValueChange={setCategoriaFilter}>
              <SelectTrigger className="w-full sm:w-[200px]">
                <SelectValue placeholder="Todas las categorías" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas las categorías</SelectItem>
                {categorias.map(cat => (
                  <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Badge className="self-center px-3 py-1">
              {filteredMaterias.length} de {materias.length} materias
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
                      className="cursor-pointer hover:bg-muted"
                      onClick={() => handleSort(col.key)}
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
                  <TableHead className="w-32 text-center">Acciones</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredMaterias.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-12 text-center text-muted-foreground">
                      {materias.length === 0 ? (
                        <div className="flex flex-col items-center gap-2">
                          <Package className="h-12 w-12 text-muted-foreground/50" />
                          <p>No hay materias primas registradas</p>
                          <Button variant="outline" onClick={openCreateDialog} className="mt-2">
                            <Plus className="h-4 w-4 mr-2" /> Crear la primera
                          </Button>
                        </div>
                      ) : (
                        'No se encontraron materias primas con esa búsqueda'
                      )}
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredMaterias.map((materia) => (
                    <TableRow key={materia.id} className="hover:bg-muted/50">
                      <TableCell className="font-medium">{materia.nombre}</TableCell>
                      <TableCell>
                        <Badge variant="secondary" className="gap-1">
                          <Tag className="h-3 w-3" />
                          {materia.categoria}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="gap-1">
                          <Warehouse className="h-3 w-3" />
                          {materia.unidad}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <span className="flex items-center gap-1 text-sm">
                          <Building2 className="h-3 w-3 text-muted-foreground" />
                          {getProveedorNombre(materia.proveedorId)}
                        </span>
                      </TableCell>
                      <TableCell className="text-center font-mono">{materia.stockMinimo}</TableCell>
                      <TableCell className="text-center font-mono">{materia.stockMaximo}</TableCell>
                      <TableCell className="text-center">
                        <div className="flex items-center justify-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => openEditDialog(materia)}
                            className="text-muted-foreground hover:text-primary"
                            aria-label="Editar materia prima"
                          >
                            <Edit className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleDelete(materia.id)}
                            className="text-muted-foreground hover:text-destructive"
                            aria-label="Eliminar materia prima"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={7} className="text-sm text-muted-foreground">
                    Total: {filteredMaterias.length} materias primas
                  </TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* Create/Edit Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {editingMateria ? 'Editar Materia Prima' : 'Nueva Materia Prima'}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit}>
            <div className="grid gap-4 py-4">
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="nombre">Nombre *</Label>
                  <Input
                    id="nombre"
                    value={formData.nombre}
                    onChange={(e) => setFormData(prev => ({ ...prev, nombre: e.target.value }))}
                    placeholder="Nombre de la materia prima"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="categoria">Categoría *</Label>
                  <Select value={formData.categoria} onValueChange={v => setFormData(prev => ({ ...prev, categoria: v }))}>
                    <SelectTrigger>
                      <SelectValue placeholder="Seleccionar categoría" />
                    </SelectTrigger>
                    <SelectContent>
                      {CATEGORIAS_MATERIA_PRIMA.map(cat => (
                        <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="unidad">Unidad *</Label>
                  <Select value={formData.unidad} onValueChange={v => setFormData(prev => ({ ...prev, unidad: v }))}>
                    <SelectTrigger>
                      <SelectValue placeholder="Seleccionar unidad" />
                    </SelectTrigger>
                    <SelectContent>
                      {UNIDADES_MEDIDA.map(u => (
                        <SelectItem key={u} value={u}>{u}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="proveedorId">Proveedor *</Label>
                  <Select value={formData.proveedorId} onValueChange={v => setFormData(prev => ({ ...prev, proveedorId: v }))}>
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
                  <Label htmlFor="stockMinimo">Stock Mínimo</Label>
                  <Input
                    id="stockMinimo"
                    type="number"
                    min="0"
                    value={formData.stockMinimo}
                    onChange={(e) => setFormData(prev => ({ ...prev, stockMinimo: parseInt(e.target.value) || 0 }))}
                    placeholder="0"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="stockMaximo">Stock Máximo</Label>
                  <Input
                    id="stockMaximo"
                    type="number"
                    min="0"
                    value={formData.stockMaximo}
                    onChange={(e) => setFormData(prev => ({ ...prev, stockMaximo: parseInt(e.target.value) || 0 }))}
                    placeholder="0"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="notas">Notas</Label>
                <Textarea
                  id="notas"
                  value={formData.notas}
                  onChange={(e) => setFormData(prev => ({ ...prev, notas: e.target.value }))}
                  placeholder="Información adicional, condiciones de almacenamiento..."
                  rows={3}
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Guardando...' : editingMateria ? 'Actualizar' : 'Crear'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}