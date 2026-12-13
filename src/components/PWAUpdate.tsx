import { Button } from '@/components/ui/button';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { AlertTriangle } from 'lucide-react';

interface PWAUpdateProps {
  onUpdate: () => void;
}

export function PWAUpdate({ onUpdate }: PWAUpdateProps) {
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
