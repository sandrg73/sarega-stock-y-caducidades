'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Box, CalendarDays, ChefHat, ClipboardCheck, ClipboardList, FileText, Package, Search, Truck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  ETIQUETA_TIPO,
  buscarGlobal,
  resolverBusquedaRapida,
  type ResultadoBusqueda,
  type TipoResultadoBusqueda,
} from '@/lib/services/buscadorService';

const ICONOS: Record<TipoResultadoBusqueda, typeof Truck> = {
  proveedor: Truck,
  materiaPrima: Package,
  lote: Box,
  entrada: ClipboardCheck,
  receta: ChefHat,
  orden: ClipboardList,
  menu: CalendarDays,
  productoTerminado: Package,
  documento: FileText,
};

/**
 * Buscador rápido global (módulo 18, ampliado): se abre con Ctrl+K (o ⌘K) o
 * desde el botón de la barra superior. Busca en proveedores, materias primas,
 * lotes, entradas, recetas, órdenes, menús, productos terminados y documentos
 * del ámbito actual; si el texto es un código completo, abre su ficha directamente.
 */
export function BuscadorGlobal() {
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState('');
  const [resultados, setResultados] = useState<ResultadoBusqueda[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [sinResultados, setSinResultados] = useState(false);
  const navigate = useNavigate();
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cerrar = useCallback(() => {
    setAbierto(false);
    setTexto('');
    setResultados([]);
    setSinResultados(false);
  }, []);

  useEffect(() => {
    function alTeclar(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setAbierto(prev => !prev);
      }
    }
    window.addEventListener('keydown', alTeclar);
    return () => window.removeEventListener('keydown', alTeclar);
  }, []);

  const buscar = useCallback(async (valor: string) => {
    setBuscando(true);
    setSinResultados(false);
    try {
      // Código completo (QR/EAN/número de lote): abre la ficha directamente.
      const exacto = await resolverBusquedaRapida(valor);
      if (exacto) {
        cerrar();
        navigate(exacto.ruta);
        return;
      }
      const lista = await buscarGlobal(valor);
      setResultados(lista);
      setSinResultados(lista.length === 0);
    } catch {
      setResultados([]);
      setSinResultados(true);
    } finally {
      setBuscando(false);
    }
  }, [cerrar, navigate]);

  const alEscribir = (valor: string) => {
    setTexto(valor);
    if (temporizador.current) clearTimeout(temporizador.current);
    if (valor.trim().length < 2) {
      setResultados([]);
      setSinResultados(false);
      return;
    }
    temporizador.current = setTimeout(() => { void buscar(valor); }, 250);
  };

  return (
    <>
      <Button
        variant="outline"
        className="h-10 w-full justify-start gap-2 rounded-xl text-muted-foreground sm:w-64"
        onClick={() => setAbierto(true)}
        aria-label="Abrir buscador rápido (Ctrl+K)"
      >
        <Search className="size-4 shrink-0" aria-hidden="true" />
        <span className="flex-1 truncate text-left">Buscar…</span>
        <kbd className="hidden rounded-md border bg-muted px-1.5 py-0.5 text-[10px] font-semibold sm:inline-block">Ctrl K</kbd>
      </Button>

      <Dialog open={abierto} onOpenChange={open => { if (!open) cerrar(); }}>
        <DialogContent className="w-[calc(100%-1rem)] max-w-lg rounded-2xl p-4 sm:p-5">
          <DialogHeader>
            <DialogTitle>Buscador rápido</DialogTitle>
            <DialogDescription>
              Busca por nombre, código, CIF/NIF, EAN o número de lote en proveedores, materias primas, lotes, entradas, recetas, órdenes, menús, productos terminados y documentos del ámbito actual. Pulsa Ctrl+K para abrirlo en cualquier pantalla.
            </DialogDescription>
          </DialogHeader>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              className="h-11 rounded-xl pl-9"
              aria-label="Texto a buscar"
              placeholder="Escribe al menos 2 caracteres…"
              value={texto}
              autoFocus
              onChange={e => alEscribir(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void buscar(texto);
                }
              }}
            />
          </div>
          {buscando && <p role="status" className="text-sm text-muted-foreground">Buscando…</p>}
          {!buscando && resultados.length > 0 && (
            <ul className="max-h-80 divide-y overflow-y-auto rounded-xl border" role="listbox" aria-label="Resultados de la búsqueda">
              {resultados.map(r => {
                const Icono = ICONOS[r.tipo];
                return (
                  <li key={`${r.tipo}-${r.id}`}>
                    <button
                      type="button"
                      className="flex w-full items-center gap-3 p-3 text-left transition-colors hover:bg-accent"
                      onClick={() => { cerrar(); navigate(r.ruta); }}
                    >
                      <span className="rounded-lg bg-primary/10 p-2 text-primary"><Icono className="size-4" aria-hidden="true" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">{r.titulo}</span>
                        <span className="block truncate text-xs text-muted-foreground">{r.detalle}</span>
                      </span>
                      <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">{ETIQUETA_TIPO[r.tipo]}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {!buscando && sinResultados && texto.trim().length >= 2 && (
            <p role="status" className="rounded-xl bg-muted/60 px-3 py-2 text-sm">
              Sin resultados para «{texto.trim()}» en el ámbito actual. Prueba con otro término o cambia de empresa/establecimiento.
            </p>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
