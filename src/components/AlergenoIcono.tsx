import type { GrupoAlergeno } from '@/db/schema';
import { GRUPO_POR_CODIGO } from '@/lib/alergenos';

/**
 * Pictogramas identificativos de los 14 grupos de alérgenos (UE):
 * círculo de color por grupo con el dibujo blanco dentro.
 */
const COLOR: Record<GrupoAlergeno, string> = {
  gluten: '#E08A35',
  crustaceos: '#1E9BD7',
  huevos: '#F2A93B',
  pescado: '#1E3A8A',
  cacahuetes: '#B98A5E',
  soja: '#0A9A4B',
  leche: '#7C4A21',
  frutos_cascara: '#C46A55',
  apio: '#7FB539',
  mostaza: '#BFA05A',
  sesamo: '#A99B84',
  sulfitos: '#7A1F4E',
  altramuces: '#EFD33F',
  moluscos: '#5FB8E6',
};

/** Dibujo blanco de cada grupo, en una rejilla de 24×24 (se escala al círculo). */
function Dibujo({ grupo }: { grupo: GrupoAlergeno }) {
  const c = COLOR[grupo];
  switch (grupo) {
    case 'gluten':
      return (
        <g fill="#fff">
          <path d="M11.1 21h1.8V9.5h-1.8Z" />
          <ellipse cx="12" cy="5.2" rx="1.7" ry="3.1" />
          <ellipse cx="8.6" cy="7.6" rx="1.6" ry="3" transform="rotate(-32 8.6 7.6)" />
          <ellipse cx="15.4" cy="7.6" rx="1.6" ry="3" transform="rotate(32 15.4 7.6)" />
          <ellipse cx="8.4" cy="12" rx="1.6" ry="3" transform="rotate(-32 8.4 12)" />
          <ellipse cx="15.6" cy="12" rx="1.6" ry="3" transform="rotate(32 15.6 12)" />
          <ellipse cx="8.8" cy="16.4" rx="1.5" ry="2.8" transform="rotate(-32 8.8 16.4)" />
          <ellipse cx="15.2" cy="16.4" rx="1.5" ry="2.8" transform="rotate(32 15.2 16.4)" />
        </g>
      );
    case 'crustaceos':
      return (
        <g>
          <g stroke="#fff" strokeWidth="1.7" strokeLinecap="round" fill="none">
            <path d="M7 13 3.5 10.5M7 15.5 3.8 15M7.5 17.5 5 20" />
            <path d="M17 13l3.5-2.5M17 15.5l3.2-.5M16.5 17.5 19 20" />
            <path d="M6 9.5C4.8 7.8 5.4 5.6 7.2 5c1.2 1.4 1.2 3.2.4 4.6" />
            <path d="M18 9.5c1.2-1.7.6-3.9-1.2-4.5-1.2 1.4-1.2 3.2-.4 4.6" />
          </g>
          <ellipse cx="12" cy="13.5" rx="5.4" ry="4" fill="#fff" />
          <circle cx="10.2" cy="10.2" r="0.9" fill={c} />
          <circle cx="13.8" cy="10.2" r="0.9" fill={c} />
          <path d="M12 11v5.5" stroke={c} strokeWidth="1.3" strokeLinecap="round" />
        </g>
      );
    case 'huevos':
      return (
        <g fill="#fff">
          <ellipse cx="7.8" cy="14.5" rx="3.3" ry="4.4" transform="rotate(-16 7.8 14.5)" />
          <ellipse cx="16.2" cy="14.5" rx="3.3" ry="4.4" transform="rotate(16 16.2 14.5)" />
          <ellipse cx="12" cy="9.8" rx="3.5" ry="4.7" />
        </g>
      );
    case 'pescado':
      return (
        <g fill="#fff">
          <path d="M4.5 12 1.8 7.8v8.4Z" />
          <path d="M4 12c2.8-3.9 6.2-5.8 9.8-5.8 3 0 5.6 1.9 7.7 5.8-2.1 3.9-4.7 5.8-7.7 5.8C10.2 17.8 6.8 15.9 4 12Z" />
          <circle cx="17" cy="10.4" r="1.15" fill={c} />
        </g>
      );
    case 'cacahuetes':
      return (
        <g>
          <g transform="translate(-1.6 0)">
            <path d="M12 2.8c2.6 0 4.2 2.1 4.2 4.6 0 1.3-.5 2.4-1.3 3.2.8.8 1.3 1.9 1.3 3.2 0 2.5-1.6 4.4-4.2 4.4s-4.2-1.9-4.2-4.4c0-1.3.5-2.4 1.3-3.2-.8-.8-1.3-1.9-1.3-3.2 0-2.5 1.6-4.6 4.2-4.6Z" fill="#fff" />
            <circle cx="10.4" cy="6.4" r="0.85" fill={c} />
            <circle cx="13.6" cy="9" r="0.85" fill={c} />
            <circle cx="10.6" cy="12.4" r="0.85" fill={c} />
            <circle cx="13.4" cy="15.4" r="0.85" fill={c} />
          </g>
          <ellipse cx="17.6" cy="16.8" rx="1.7" ry="2.4" transform="rotate(24 17.6 16.8)" fill="#fff" />
          <ellipse cx="19.8" cy="19.6" rx="1.5" ry="2.1" transform="rotate(24 19.8 19.6)" fill="#fff" />
        </g>
      );
    case 'soja':
      return (
        <g>
          <path d="M5.2 3.8c5 1 9.4 4.6 11.6 9.4 1.3 2.9.7 5.6-1.5 7-2.6 1.7-6.2.9-8.6-1.7C4.4 16 4.2 10.4 5.2 3.8Z" fill="#fff" />
          <path d="M5.2 3.8c1.6-1.2 3.8-1.5 5.6-.7" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" fill="none" />
          <circle cx="9.2" cy="10" r="1.7" fill={c} />
          <circle cx="12.6" cy="14.6" r="1.7" fill={c} />
        </g>
      );
    case 'leche':
      return (
        <g>
          <path d="M9.5 2.8h5v3c0 .9 2 2.4 2 5v8.4a2 2 0 0 1-2 2h-5a2 2 0 0 1-2-2v-8.4c0-2.6 2-4.1 2-5Z" fill="#fff" />
          <path d="M16.5 9.2c2.6.1 4.2 1.9 4.2 4.1s-1.6 4-4.2 4.1" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" fill="none" />
          <path d="M7.5 13.2h9" stroke={c} strokeWidth="1.5" strokeLinecap="round" />
        </g>
      );
    case 'frutos_cascara':
      return (
        <g>
          <path d="M12 6.8c3.9 0 6.6 2.9 6.6 6.7S15.9 20.2 12 20.2 5.4 17.3 5.4 13.5 8.1 6.8 12 6.8Z" fill="#fff" />
          <path d="M12 6.8c-.4-1.8.5-3.4 2.2-4.3" stroke="#fff" strokeWidth="1.7" strokeLinecap="round" fill="none" />
          <g stroke={c} strokeWidth="1.4" strokeLinecap="round" fill="none">
            <path d="M12 8.2v10.6" />
            <path d="M8.6 9.8c1.4 2 1.4 5.4 0 7.4" />
            <path d="M15.4 9.8c-1.4 2-1.4 5.4 0 7.4" />
          </g>
        </g>
      );
    case 'apio':
      return (
        <g fill="#fff">
          <rect x="6.4" y="9" width="2.6" height="11.5" rx="1.3" transform="rotate(-9 7.7 14.7)" />
          <rect x="10.7" y="6.5" width="2.6" height="14" rx="1.3" />
          <rect x="15" y="9" width="2.6" height="11.5" rx="1.3" transform="rotate(9 16.3 14.7)" />
          <ellipse cx="7.2" cy="6.4" rx="1.8" ry="2.8" transform="rotate(-24 7.2 6.4)" />
          <ellipse cx="12" cy="4.2" rx="1.9" ry="3" />
          <ellipse cx="16.8" cy="6.4" rx="1.8" ry="2.8" transform="rotate(24 16.8 6.4)" />
        </g>
      );
    case 'mostaza':
      return (
        <g>
          <g transform="rotate(38 8 8)" fill="#fff">
            <rect x="4.6" y="2.4" width="6.8" height="9.5" rx="1.6" />
            <path d="M6.4 11.9h3.2l-.8 2.6H7.2Z" />
          </g>
          <path d="M15.8 11.2c1.5 2 2.3 3.3 2.3 4.6a2.3 2.3 0 1 1-4.6 0c0-1.3.8-2.6 2.3-4.6Z" fill="#fff" />
          <ellipse cx="15.8" cy="19.6" rx="4.4" ry="1.7" fill="#fff" />
        </g>
      );
    case 'sesamo':
      return (
        <g fill="#fff">
          <ellipse cx="8" cy="7.5" rx="1.5" ry="2.3" transform="rotate(-24 8 7.5)" />
          <ellipse cx="15.5" cy="6.8" rx="1.5" ry="2.3" transform="rotate(18 15.5 6.8)" />
          <ellipse cx="11.5" cy="11.5" rx="1.5" ry="2.3" transform="rotate(-8 11.5 11.5)" />
          <ellipse cx="18" cy="12.5" rx="1.5" ry="2.3" transform="rotate(30 18 12.5)" />
          <ellipse cx="7.5" cy="15.5" rx="1.5" ry="2.3" transform="rotate(14 7.5 15.5)" />
          <ellipse cx="14" cy="16.5" rx="1.5" ry="2.3" transform="rotate(-20 14 16.5)" />
          <ellipse cx="18.5" cy="19" rx="1.4" ry="2.1" transform="rotate(8 18.5 19)" />
          <ellipse cx="9.5" cy="19.5" rx="1.4" ry="2.1" transform="rotate(-28 9.5 19.5)" />
        </g>
      );
    case 'sulfitos':
      return (
        <g>
          <text x="12" y="8.6" textAnchor="middle" fontSize="5.4" fontWeight="700" fill="#fff" fontFamily="Arial, sans-serif">E-X</text>
          <g stroke="#fff" strokeWidth="1.3" fill="none" strokeLinejoin="round">
            <polygon points="8.2,11.4 11.4,13.2 11.4,16.8 8.2,18.6 5,16.8 5,13.2" />
            <polygon points="15.8,11.4 19,13.2 19,16.8 15.8,18.6 12.6,16.8 12.6,13.2" />
            <path d="M11.4 15h1.2" />
          </g>
        </g>
      );
    case 'altramuces':
      return (
        <g fill="#fff">
          <circle cx="8.4" cy="9.8" r="3.1" />
          <circle cx="15.6" cy="9.8" r="3.1" />
          <circle cx="12" cy="15.4" r="3.3" />
        </g>
      );
    case 'moluscos':
      return (
        <g>
          <path d="M12 3.6c5.2 0 8.6 4 8.6 9.2v1.6c0 2-1.5 3.4-3.6 3.4H7c-2.1 0-3.6-1.4-3.6-3.4v-1.6c0-5.2 3.4-9.2 8.6-9.2Z" fill="#fff" />
          <g stroke={c} strokeWidth="1.3" strokeLinecap="round" fill="none">
            <path d="M12 5.4v10.4" />
            <path d="M8.2 6.4c1 2.6 1.4 5.8 1.2 9.4" />
            <path d="M15.8 6.4c-1 2.6-1.4 5.8-1.2 9.4" />
            <path d="M5.4 10c.8 1.8 1.2 3.8 1.2 5.8" />
            <path d="M18.6 10c-.8 1.8-1.2 3.8-1.2 5.8" />
          </g>
          <rect x="8.6" y="17.6" width="6.8" height="2.6" rx="1.3" fill="#fff" />
        </g>
      );
  }
}

export function AlergenoIcono({ grupo, className = 'h-6 w-6' }: { grupo: GrupoAlergeno; className?: string }) {
  const info = GRUPO_POR_CODIGO[grupo];
  return (
    <svg viewBox="0 0 48 48" className={className} role="img" aria-label={info?.nombre ?? grupo} style={{ flexShrink: 0 }}>
      <circle cx="24" cy="24" r="23" fill={COLOR[grupo]} />
      <g transform="translate(9.6 9.6) scale(1.2)">
        <Dibujo grupo={grupo} />
      </g>
    </svg>
  );
}
