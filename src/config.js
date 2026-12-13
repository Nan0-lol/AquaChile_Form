// Dirección del backend (carpeta server/). Se usa en todo el frontend.
const urlBase = (import.meta.env.VITE_API_URL || 'http://localhost:3001/api')
  .trim()
  .replace(/\/+$/, '');

export const API_BASE = urlBase.endsWith('/api') ? urlBase : `${urlBase}/api`;