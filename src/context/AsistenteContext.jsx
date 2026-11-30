import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { API_BASE } from '../config';
import { obtenerToken, obtenerUsuario } from '../auth';
import { EVENTO_SESION_EXPIRADA } from '../services/api';

const AsistenteContext = createContext(null);

const MENSAJE_BIENVENIDA = {
  id: 'bienvenida',
  rol: 'model',
  texto:
    'Hola. Puedo revisar tus postulaciones y evaluaciones pendientes, ayudarte a redactar observaciones o rellenar los formularios de esta pantalla. ¿Qué necesitas hacer?',
};

const TIEMPO_MAXIMO_MS = 60000;

export function AsistenteProvider({ children }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();

  const [abierto, setAbierto] = useState(false);
  const [mensajes, setMensajes] = useState([MENSAJE_BIENVENIDA]);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');

  const manejadoresRef = useRef(new Set());
  const abortRef = useRef(null);

  const registrarManejadorAccion = useCallback((fn) => {
    manejadoresRef.current.add(fn);
    return () => manejadoresRef.current.delete(fn);
  }, []);

  const contextoPantalla = useMemo(() => {
    const match = pathname.match(/^\/solicitudes\/([^/]+)$/);
    const solicitudId = match && match[1] !== 'nueva' ? match[1] : null;
    return { ruta: pathname, solicitudId };
  }, [pathname]);

  const despacharAcciones = useCallback(
    (acciones = []) => {
      for (const accion of acciones) {
        for (const fn of manejadoresRef.current) {
          fn(accion);
        }
        if (accion.tipo === 'ABRIR_POSTULACION_SOLICITUD' && accion.postulacion) {
          navigate('/solicitudes/nueva', { state: { postulacion: accion.postulacion } });
        }
        if (accion.tipo === 'SOLICITUD_GUARDADA' && accion.solicitudId && pathname !== `/solicitudes/${accion.solicitudId}`) {
          navigate(`/solicitudes/${accion.solicitudId}`);
        }
      }
    },
    [navigate, pathname]
  );

  const enviarMensaje = useCallback(
    async (textoCrudo) => {
      const texto = String(textoCrudo || '').trim();
      if (!texto || enviando) return;

      const token = obtenerToken();
      if (!token) {
        window.dispatchEvent(new Event(EVENTO_SESION_EXPIRADA));
        return;
      }

      abortRef.current?.abort();
      const controlador = new AbortController();
      abortRef.current = controlador;
      const temporizador = setTimeout(() => controlador.abort('timeout'), TIEMPO_MAXIMO_MS);

      const nuevoUsuario = { id: crypto.randomUUID(), rol: 'user', texto };
      const historialActualizado = [...mensajes, nuevoUsuario];

      setMensajes(historialActualizado);
      setEnviando(true);
      setError('');

      try {
        const res = await fetch(`${API_BASE}/asistente/mensaje`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          signal: controlador.signal,
          body: JSON.stringify({
            mensajes: historialActualizado
              .filter((m) => m.id !== 'bienvenida')
              .map(({ rol, texto: t }) => ({ rol, texto: t })),
            contextoPantalla,
          }),
        });

        if (res.status === 401) {
          window.dispatchEvent(new Event(EVENTO_SESION_EXPIRADA));
          return;
        }

        const datos = await res.json().catch(() => ({}));
        if (!res.ok || !datos.ok) {
          setError(datos.mensaje || 'No pudimos obtener respuesta del asistente.');
          return;
        }

        const acciones = Array.isArray(datos.accionesFrontend) ? datos.accionesFrontend : [];
        if (acciones.length > 0) {
          despacharAcciones(acciones);
        }

        setMensajes((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            rol: 'model',
            texto: datos.respuesta,
            acciones,
          },
        ]);
      } catch (err) {
        if (err?.name === 'AbortError') {
          if (controlador.signal.reason === 'timeout') {
            setError('El asistente tardó demasiado en responder. Inténtalo de nuevo.');
          }
          return;
        }
        setError('Sin conexión con el servidor. Inténtalo nuevamente.');
      } finally {
        clearTimeout(temporizador);
        if (abortRef.current === controlador) {
          abortRef.current = null;
          setEnviando(false);
        }
      }
    },
    [contextoPantalla, despacharAcciones, enviando, mensajes]
  );

  const limpiarChat = useCallback(() => {
    abortRef.current?.abort('reset');
    abortRef.current = null;
    setEnviando(false);
    setMensajes([MENSAJE_BIENVENIDA]);
    setError('');
  }, []);

  const usuarioId = obtenerUsuario()?.id ?? null;
  useEffect(() => {
    abortRef.current?.abort('logout');
    abortRef.current = null;
    setEnviando(false);
    setMensajes([MENSAJE_BIENVENIDA]);
    setError('');
  }, [usuarioId]);

  const valor = useMemo(
    () => ({
      abierto,
      setAbierto,
      mensajes,
      enviando,
      error,
      contextoPantalla,
      enviarMensaje,
      limpiarChat,
      registrarManejadorAccion,
    }),
    [abierto, mensajes, enviando, error, contextoPantalla, enviarMensaje, limpiarChat, registrarManejadorAccion]
  );

  return <AsistenteContext.Provider value={valor}>{children}</AsistenteContext.Provider>;
}

export function useAsistente() {
  const ctx = useContext(AsistenteContext);
  if (!ctx) throw new Error('useAsistente debe usarse dentro de AsistenteProvider');
  return ctx;
}