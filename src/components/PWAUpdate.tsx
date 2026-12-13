'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { AlertTriangle } from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';

interface PWAUpdateProps {
  onUpdate: () => void;
}

export function PWAUpdate({ onUpdate }: PWAUpdateProps) {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    // Registrar el service worker y escuchar actualizaciones
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistrations().then((registrations) => {
        for (const registration of registrations) {
          registration.addEventListener('updatefound', () => {
            const newWorker = registration.installing;
            if (!newWorker) return;

            newWorker.addEventListener('statechange', () => {
              if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                // Nueva versión disponible
                setUpdateAvailable(true);
                toast({
                  title: 'Nueva versión disponible',
                  description: 'Hay una actualización de SAREGA lista para instalarse.',
                  action: {
                    label: 'Actualizar',
                    onClick: () => {
                      onUpdate();
                    },
                  },
                });
              }
            });
          });
        }
      });
    }
  }, [toast]);

  if (!updateAvailable) return null;

  return (
    <Alert className="fixed bottom-4 right-4 z-50 w-80 animate-in slide-in-from-bottom-2 duration-300">
      <AlertTriangle className="h-4 w-4" />
      <AlertTitle>Nueva versión disponible</AlertTitle>
      <AlertDescription>
        Se ha detectado una actualización de SAREGA. Los datos guardados en la aplicación se conservan.
      </AlertDescription>
      <Button onClick={onUpdate} size="sm" className="mt-2">
        Actualizar ahora
      </Button>
    </Alert>
  );
}
