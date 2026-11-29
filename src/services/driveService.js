const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';

function obtenerToken() {
  const posiblesClaves = ['token', 'authToken', 'accessToken', 'sesion', 'session', 'auth'];
  for (const storage of [localStorage, sessionStorage]) {
    for (const clave of posiblesClaves) {
      const valor = storage.getItem(clave);
      if (!valor) continue;
      if (!valor.startsWith('{')) return valor;
      try {
        const parsed = JSON.parse(valor);
        if (parsed?.token) return parsed.token;
      } catch {
        // Ignorar si no es JSON válido
      }
    }
  }
  return '';
}

export async function obtenerCarpetasDrive() {
  const token = obtenerToken();
  const respuesta = await fetch(`${API_URL}/drive`, {
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });

  const data = await respuesta.json();
  if (!respuesta.ok || !data.ok) {
    throw new Error(data.mensaje || 'No se pudo cargar la información de Google Drive.');
  }
  return data;
}