# Despliegue en Vercel — SAREGA

Este proyecto ya está configurado para Vercel (`vercel.json`):

- Framework: Vite
- Comando de instalación: `pnpm install --frozen-lockfile`
- Comando de compilación: `pnpm run build`
- Carpeta de salida: `dist`
- Reescritura SPA: todas las rutas sirven `index.html` (necesario para React Router)

No se necesitan variables de entorno: la aplicación es 100 % cliente (IndexedDB).

## Pasos (solo la primera vez)

1. **Sube el código a GitHub**
   - Crea un repositorio nuevo en github.com (p. ej. `sarega`).
   - Sube el contenido del proyecto. No subas `node_modules` ni `dist` (ya están en `.gitignore`).

2. **Importa en Vercel**
   - Entra en vercel.com con tu cuenta de GitHub.
   - *Add New → Project* → selecciona el repositorio → *Import*.
   - Vercel detectará Vite automáticamente; si no, usa los valores de arriba.
   - Pulsa *Deploy*.

3. **Abre la URL** `https://tu-proyecto.vercel.app` y comprueba que carga el Panel.

## Actualizaciones

Cada vez que subas cambios al repositorio, Vercel redesplegará automáticamente.
La PWA avisará de la nueva versión dentro de la app («Actualizar»).

## Datos (importante)

Los datos se guardan en el navegador de cada dispositivo (IndexedDB), no en Vercel.
Antes de cambiar de dirección web:

1. En la versión actual: *Seguridad → Copia de seguridad → Exportar*.
2. En la nueva dirección: *Seguridad → Copia de seguridad → Importar*.

## Dominio propio (opcional)

En Vercel: *Project → Settings → Domains* → añade tu dominio y sigue las instrucciones DNS.
