'use client';

import { useState, useEffect } from 'react';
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
  Plus, Search, Download, Edit, Trash2, X, Filter, ChevronUp, ChevronDown,
  Truck, Mail, Phone, MapPin, Building2, MoreHorizontal, Eye
} from '@/components/ui/icons';
import { cn } from '@/lib/utils';
import { proveedorService, exportToCSV } from '@/lib/services';
import type { Proveedor } from '@/lib/types';

const COLUMNS = [
  { key: 'nombre', label: 'Nombre' },
  { key: 'contacto', label: 'Contacto' },
  { key: 'telefono', label: 'Teléfono' },
  { key: 'email', label: 'Email' },
  { key: 'direccion', label: 'Dirección' },
] as const;

export default function Proveedores() {
  const [proveedores, setProveedores] = useState<Proveedor[]>([]);
  const [filteredProveedores, setFilteredProveedores] = useState<Proveedor[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [sortConfig, setSortConfig] = useState<{ key: string; direction: 'asc' | 'desc' }>({ key: 'nombre', direction: 'asc' });
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingProveedor, setEditingProveedor] = useState<Proveedor | null>(null);
  const [formData, setFormData] = useState<Omit<Proveedor, 'id' | 'createdAt' | 'updatedAt'>>({
    nombre: '',
    contacto: '',
    telefono: '',
    email: '',
    direccion: '',
    notas: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const { toast } = useToast();

  // Load data
  useEffect(() => {
    loadProveedores();
  }, []);

  const loadProveedores = async () => {
    try {
      const data = await proveedorService.getAll();
      setProveedores(data);
      setFilteredProveedores(data);
    } catch (error) {
      toast({ 
        title: 'Error', 
        description: 'No se pudieron cargar los proveedores.',
        variant: 'destructive' 
      });
    } finally {
      setLoading(false);
    }
  };

  // Filter and sort
  useEffect(() => {
    let result = [...proveedores];
    
    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      result = result.filter(p => 
        p.nombre.toLowerCase().includes(term) ||
        p.contacto?.toLowerCase().includes(term) ||
        p.email?.toLowerCase().includes(term) ||
        p.telefono?.includes(term) ||
        p.direccion?.toLowerCase().includes(term)
      );
    }
    
    result.sort((a, b) => {
      const aVal = a[sortConfig.key as keyof Proveedor];
      const bVal = b[sortConfig.key as keyof Proveedor];
      if (aVal < bVal) return sortConfig.direction === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortConfig.direction === 'asc' ? 1 : -1;
      return 0;
    });
    
    setFilteredProveedores(result);
  }, [proveedores, searchTerm, sortConfig]);

  const handleSort = (key: string) => {
    setSortConfig(prev => ({
      key,
      direction: prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc'
    }));
  };

  const openCreateDialog = () => {
    setEditingProveedor(null);
    resetForm();
    setDialogOpen(true);
  };

  const openEditDialog = (proveedor: Proveedor) => {
    setEditingProveedor(proveedor);
    setFormData({
      nombre: proveedor.nombre,
      contacto: proveedor.contacto || '',
      telefono: proveedor.telefono || '',
      email: proveedor.email || '',
      direccion: proveedor.direccion,
      notas: proveedor.notas || '',
    });
    setDialogOpen(true);
  };

  const resetForm = () => {
    setFormData({
      nombre: '',
      contacto: '',
      telefono: '',
      email: '',
      direccion: '',
      notas: '',
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    
    try {
      if (editingProveedor) {
        await proveedorService.update(editingProveedor.id, formData);
        toast({ title: 'Proveedor actualizado', description: 'Los cambios se han guardado correctamente.' });
      } else {
        await proveedorService.create(formData);
        toast({ title: 'Proveedor creado', description: 'El proveedor se ha añadido correctamente.' });
      }
      setDialogOpen(false);
      loadProveedores();
    } catch (error) {
      toast({ 
        title: 'Error', 
        description: error instanceof Error ? error.message : 'No se ha podido guardar el proveedor.',
        variant: 'destructive' 
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (confirm('¿Estás seguro de que quieres eliminar este proveedor?')) {
      try {
        await proveedorService.delete(id);
        toast({ title: 'Proveedor eliminado', description: 'El proveedor se ha eliminado correctamente.' });
        loadProveedores();
      } catch (error) {
        toast({ 
          title: 'Error', 
          description: 'No se ha podido eliminar el proveedor.',
          variant: 'destructive' 
        });
      }
    }
  };

  const handleExportCSV = () => {
    const dataToExport = filteredProveedores.map(p => ({
      Nombre: p.nombre,
      Contacto: p.contacto || '',
      Teléfono: p.telefono || '',
      Email: p.email || '',
      Dirección: p.direccion,
      Notas: p.notas || '',
      'Fecha Creación': new Date(p.createdAt).toLocaleDateString('es-ES'),
    }));
    exportToCSV(dataToExport, 'proveedores');
    toast({ title: 'Exportado', description: 'CSV descargado correctamente.' });
  };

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
            <Truck className="h-6 w-6 text-primary" />
            Proveedores
          </h1>
          <p className="text-muted-foreground mt-1">
            Gestión de proveedores de materias primas
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={handleExportCSV} disabled={filteredProveedores.length === 0}>
            <Download className="h-4 w-4 mr-2" /> Exportar CSV
          </Button>
          <Button onClick={openCreateDialog}>
            <Plus className="h-4 w-4 mr-2" /> Nuevo Proveedor
          </Button>
        </div>
      </div>

      {/* Search and Filter */}
      <Card>
        <CardContent className="pt-4">
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Buscar proveedores..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-10"
              />
            </div>
            <Badge className="self-center px-3 py-1">
              {filteredProveedores.length} de {proveedores.length} proveedores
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
                {filteredProveedores.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-12 text-center text-muted-foreground">
                      {proveedores.length === 0 ? (
                        <div className="flex flex-col items-center gap-2">
                          <Truck className="h-12 w-12 text-muted-foreground/50" />
                          <p>No hay proveedores registrados</p>
                          <Button variant="outline" onClick={openCreateDialog} className="mt-2">
                            <Plus className="h-4 w-4 mr-2" /> Crear el primero
                          </Button>
                        </div>
                      ) : (
                        'No se encontraron proveedores con esa búsqueda'
                      )}
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredProveedores.map((proveedor) => (
                    <TableRow key={proveedor.id} className="hover:bg-muted/50">
                      <TableCell className="font-medium">{proveedor.nombre}</TableCell>
                      <TableCell>{proveedor.contacto || '-'}</TableCell>
                      <TableCell>
                        {proveedor.telefono && (
                          <a href={`tel:${proveedor.telefono}`} className="text-primary hover:underline flex items-center gap-1">
                            <Phone className="h-3 w-3" />
                            {proveedor.telefono}
                          </a>
                        )}
                      </TableCell>
                      <TableCell>
                        {proveedor.email && (
                          <a href={`mailto:${proveedor.email}`} className="text-primary hover:underline flex items-center gap-1">
                            <Mail className="h-3 w-3" />
                            {proveedor.email}
                          </a>
                        )}
                      </TableCell>
                      <TableCell className="max-w-[200px] truncate">
                        {proveedor.direccion || '-'}
                      </TableCell>
                      <TableCell className="text-center">
                        <div className="flex items-center justify-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => openEditDialog(proveedor)}
                            className="text-muted-foreground hover:text-primary"
                            aria-label="Editar proveedor"
                          >
                            <Edit className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleDelete(proveedor.id)}
                            className="text-muted-foreground hover:text-destructive"
                            aria-label="Eliminar proveedor"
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
                  <TableCell colSpan={6} className="text-sm text-muted-foreground">
                    Total: {filteredProveedores.length} proveedores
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
              {editingProveedor ? 'Editar Proveedor' : 'Nuevo Proveedor'}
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
                    placeholder="Nombre del proveedor"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="contacto">Persona de Contacto</Label>
                  <Input
                    id="contacto"
                    value={formData.contacto}
                    onChange={(e) => setFormData(prev => ({ ...prev, contacto: e.target.value }))}
                    placeholder="Nombre del contacto"
                  />
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="telefono">Teléfono</Label>
                  <Input
                    id="telefono"
                    type="tel"
                    value={formData.telefono}
                    onChange={(e) => setFormData(prev => ({ ...prev, telefono: e.target.value }))}
                    placeholder="+34 9XX XXX XXX"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="email">Email</Label>
                  <Input
                    id="email"
                    type="email"
                    value={formData.email}
                    onChange={(e) => setFormData(prev => ({ ...prev, email: e.target.value }))}
                    placeholder="proveedor@ejemplo.com"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="direccion">Dirección *</Label>
                <Input
                  id="direccion"
                  value={formData.direccion}
                  onChange={(e) => setFormData(prev => ({ ...prev, direccion: e.target.value }))}
                  placeholder="Calle, número, código postal, ciudad"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="notas">Notas</Label>
                <Textarea
                  id="notas"
                  value={formData.notas}
                  onChange={(e) => setFormData(prev => ({ ...prev, notas: e.target.value }))}
                  placeholder="Información adicional, horarios de entrega, condiciones..."
                  rows={3}
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Guardando...' : editingProveedor ? 'Actualizar' : 'Crear'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}