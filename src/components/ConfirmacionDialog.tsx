'use client';

import { useEffect, useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

export interface SolicitudConfirmacion {
  titulo: string;
  descripcion: string;
  /** Etiqueta del campo de texto (motivo, responsable…). Si se omite, no se pide texto. */
  etiquetaCampo?: string;
  /** Valor inicial del campo (p. ej. el responsable de recepción ya registrado). */
  valorInicial?: string;
  /** Texto del botón de confirmación. */
  textoConfirmar?: string;
  /** Si es true, el botón de confirmación se muestra en rojo (acciones destructivas). */
  destructivo?: boolean;
  /** Si es true, el campo es obligatorio para poder confirmar. */
  obligatorio?: boolean;
}

interface Props {
  solicitud: SolicitudConfirmacion | null;
  onConfirmar: (texto: string) => void;
  onCancelar: () => void;
}

/**
 * Diálogo de confirmación elegante (módulo 18): sustituye a window.confirm/prompt
 * del navegador. Permite pedir un motivo o responsable declarado antes de confirmar.
 */
export function ConfirmacionDialog({ solicitud, onConfirmar, onCancelar }: Props) {
  const [texto, setTexto] = useState('');

  useEffect(() => {
    setTexto(solicitud?.valorInicial ?? '');
  }, [solicitud]);

  const abierto = solicitud !== null;
  const puedeConfirmar = !solicitud?.etiquetaCampo || !solicitud.obligatorio || texto.trim().length > 0;

  return (
    <AlertDialog open={abierto} onOpenChange={open => { if (!open) onCancelar(); }}>
      <AlertDialogContent className="w-[calc(100%-1rem)] max-w-md rounded-2xl p-5 sm:p-6">
        <AlertDialogHeader>
          <AlertDialogTitle>{solicitud?.titulo}</AlertDialogTitle>
          <AlertDialogDescription>{solicitud?.descripcion}</AlertDialogDescription>
        </AlertDialogHeader>
        {solicitud?.etiquetaCampo && (
          <div className="space-y-1.5">
            <Label htmlFor="confirmacion-campo">{solicitud.etiquetaCampo}</Label>
            <Input
              id="confirmacion-campo"
              className="rounded-xl"
              value={texto}
              autoFocus
              onChange={e => setTexto(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && puedeConfirmar) {
                  e.preventDefault();
                  onConfirmar(texto.trim());
                }
              }}
              placeholder={solicitud.obligatorio ? 'Campo obligatorio' : 'Opcional'}
            />
          </div>
        )}
        <AlertDialogFooter className="gap-2">
          <AlertDialogCancel className="rounded-xl" onClick={onCancelar}>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            className={cn('rounded-xl', solicitud?.destructivo && 'bg-destructive text-destructive-foreground hover:bg-destructive/90')}
            disabled={!puedeConfirmar}
            onClick={() => onConfirmar(texto.trim())}
          >
            {solicitud?.textoConfirmar ?? 'Confirmar'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
