import React, { useEffect, useRef, useState } from 'react';
import { FaRobot, FaTimes, FaPaperPlane, FaBroom, FaCheckCircle } from 'react-icons/fa';
import { useAsistente } from '../context/AsistenteContext.jsx';
import { obtenerUsuario } from '../auth';
import { cx, FOCO } from './ui';

const ETIQUETA_ACCION = {
  RELLENAR_SOLICITUD: 'Campos cargados en el formulario',
  RELLENAR_EVALUACION: 'Ficha de evaluación prellenada',
  SOLICITUD_GUARDADA: 'Solicitud guardada en el sistema',
  EVALUACION_GUARDADA: 'Evaluación guardada en el sistema',
};

const ChatAsistente = () => {
  const { abierto, setAbierto, mensajes, enviando, error, contextoPantalla, enviarMensaje, limpiarChat } = useAsistente();
  const [entrada, setEntrada] = useState('');
  const finListaRef = useRef(null);
  const inputRef = useRef(null);
  const usuario = obtenerUsuario();

  useEffect(() => {
    if (abierto) {
      finListaRef.current?.scrollIntoView({ behavior: 'smooth' });
      inputRef.current?.focus();
    }
  }, [abierto, mensajes, enviando]);

  // Sugerencias rápidas según la pantalla donde esté parado el usuario
  const sugerencias = (() => {
    if (contextoPantalla.ruta === '/solicitudes/nueva') {
      return ['Rellena el formulario con estos datos…', '¿Qué evaluadores hay disponibles?'];
    }
    if (contextoPantalla.solicitudId) {
      return ['Resume esta solicitud', 'Redacta observaciones para esta entrevista'];
    }
    if (usuario?.rol === 'evaluador') {
      return ['¿Qué entrevistas tengo pendientes?', '¿Qué informes me faltan por enviar?'];
    }
    return ['¿Qué postulaciones faltan por revisar?', '¿Cuántas solicitudes activas hay?'];
  })();

  const manejarEnvio = (e) => {
    e.preventDefault();
    if (!entrada.trim() || enviando) return;
    const texto = entrada;
    setEntrada('');
    enviarMensaje(texto);
  };

  const manejarTecla = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      manejarEnvio(e);
    }
  };

  return (
    <div className="fixed right-4 bottom-4 z-40 flex flex-col items-end sm:right-6 sm:bottom-6">
      {abierto && (
        <section
          aria-label="Asistente IA AquaChile"
          className="mb-3 flex h-[min(560px,calc(100vh-110px))] w-[min(400px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-borde bg-superficie shadow-2xl"
        >
          {/* Cabecera */}
          <header className="flex items-center justify-between gap-2 bg-acento-solido px-4 py-3 text-white">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex size-8 items-center justify-center rounded-lg bg-white/15">
                <FaRobot aria-hidden="true" className="text-base" />
              </span>
              <div className="leading-tight">
                <strong className="block text-sm font-bold">Asistente AquaChile</strong>
                <span className="text-[11.5px] text-white/80">Conectado a tus procesos</span>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={limpiarChat}
                title="Nueva conversación"
                aria-label="Nueva conversación"
                className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg text-white/85 transition-colors hover:bg-white/15 hover:text-white"
              >
                <FaBroom aria-hidden="true" className="text-xs" />
              </button>
              <button
                type="button"
                onClick={() => setAbierto(false)}
                title="Cerrar asistente"
                aria-label="Cerrar asistente"
                className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg text-white/85 transition-colors hover:bg-white/15 hover:text-white"
              >
                <FaTimes aria-hidden="true" />
              </button>
            </div>
          </header>

          {/* Historial de mensajes */}
          <div className="flex-1 space-y-3 overflow-y-auto bg-fondo/60 px-3.5 py-3.5 text-sm">
            {mensajes.map((m) => (
              <div key={m.id} className={cx('flex flex-col', m.rol === 'user' ? 'items-end' : 'items-start')}>
                <div
                  className={cx(
                    'max-w-[86%] rounded-2xl px-3.5 py-2.5 leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]',
                    m.rol === 'user'
                      ? 'rounded-br-sm bg-acento-solido text-white'
                      : 'rounded-bl-sm border border-borde bg-superficie text-texto shadow-2xs'
                  )}
                >
                  {m.texto}
                </div>

                {Array.isArray(m.acciones) && m.acciones.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {m.acciones.map((ac, idx) => (
                      <span
                        key={idx}
                        className="inline-flex items-center gap-1.5 rounded-full border border-acento/30 bg-acento-suave px-2.5 py-0.5 text-[11.5px] font-semibold text-acento"
                      >
                        <FaCheckCircle aria-hidden="true" className="text-[11px]" />
                        {ETIQUETA_ACCION[ac.tipo] || 'Acción aplicada'}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {enviando && (
              <div className="flex items-start">
                <div className="rounded-2xl rounded-bl-sm border border-borde bg-superficie px-3.5 py-2.5 text-xs text-tenue">
                  Consultando proceso…
                </div>
              </div>
            )}

            {error && (
              <p role="alert" className="m-0 rounded-lg border border-error/40 bg-error/10 px-3 py-2 text-xs text-error">
                {error}
              </p>
            )}

            <div ref={finListaRef} />
          </div>

          {/* Atajos contextuales cuando el chat recién inicia */}
          {mensajes.length <= 2 && !enviando && (
            <div className="flex flex-wrap gap-1.5 border-t border-borde bg-superficie px-3 py-2">
              {sugerencias.map((sug) => (
                <button
                  key={sug}
                  type="button"
                  onClick={() => (sug.endsWith('…') ? setEntrada(sug.slice(0, -1) + ' ') : enviarMensaje(sug))}
                  className="cursor-pointer rounded-full border border-borde bg-superficie-2 px-2.5 py-1 text-left text-[11.5px] text-tenue transition-colors hover:border-acento hover:text-acento"
                >
                  {sug}
                </button>
              ))}
            </div>
          )}

          {/* Caja de texto */}
          <form onSubmit={manejarEnvio} className="flex items-end gap-2 border-t border-borde bg-superficie p-2.5">
            <textarea
              ref={inputRef}
              rows={1}
              value={entrada}
              onChange={(e) => setEntrada(e.target.value)}
              onKeyDown={manejarTecla}
              placeholder="Escribe una consulta o dicta datos…"
              className={cx(
                'max-h-24 min-h-[38px] flex-1 resize-none rounded-xl border border-borde-fuerte bg-superficie-2 px-3 py-2 text-sm text-texto placeholder:text-sutil',
                FOCO
              )}
            />
            <button
              type="submit"
              disabled={!entrada.trim() || enviando}
              aria-label="Enviar mensaje"
              className={cx(
                'inline-flex size-[38px] shrink-0 cursor-pointer items-center justify-center rounded-xl bg-acento-solido text-white transition-opacity disabled:cursor-not-allowed disabled:opacity-45',
                FOCO
              )}
            >
              <FaPaperPlane aria-hidden="true" className="text-xs" />
            </button>
          </form>
        </section>
      )}

      {/* Botón flotante */}
      <button
        type="button"
        onClick={() => setAbierto((v) => !v)}
        aria-expanded={abierto}
        aria-label={abierto ? 'Minimizar asistente IA' : 'Abrir asistente IA'}
        className={cx(
          'inline-flex h-12 cursor-pointer items-center gap-2.5 rounded-full bg-acento-solido px-4 text-sm font-semibold text-white shadow-lg transition-transform hover:scale-[1.02] active:scale-[0.99]',
          FOCO
        )}
      >
        <FaRobot aria-hidden="true" className="text-lg" />
        <span className="hidden sm:inline">{abierto ? 'Ocultar asistente' : 'Asistente IA'}</span>
      </button>
    </div>
  );
};

export default ChatAsistente;