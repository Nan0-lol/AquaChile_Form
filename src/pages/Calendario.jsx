import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  FaArrowRight,
  FaCalendarAlt,
  FaChevronLeft,
  FaChevronRight,
  FaClock,
  FaExternalLinkAlt,
  FaMapMarkerAlt,
  FaRedo,
  FaUserMd,
} from 'react-icons/fa';
import * as api from '../services/api';
import { ErrorApi } from '../services/api';
import { formatearFecha } from '../utils/proceso';
import {
  cx,
  Boton,
  Chip,
  Pagina,
  Titulo,
  Cargando,
  ErrorCarga,
  Vacio,
  claseTarjeta,
} from '../components/ui';

const DIAS_SEMANA = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const MESES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

const FOCO_ENLACE =
  'rounded-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acento';

const claveDia = (fecha) => {
  const y = fecha.getFullYear();
  const m = String(fecha.getMonth() + 1).padStart(2, '0');
  const d = String(fecha.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const horaCorta = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' });
};

const normalizarEvento = (s) => {
  const fechaIso =
    s?.evaluacion?.fechaEntrevista ||
    s?.fechaEntrevista ||
    s?.fecha_entrevista ||
    null;

  if (!fechaIso) return null;
  const fecha = new Date(fechaIso);
  if (Number.isNaN(fecha.getTime())) return null;

  return {
    id: s.id,
    etapa: s?.etapa || '',
    candidatoNombre:
      s?.candidato?.nombre ||
      s?.candidatoNombre ||
      s?.candidato_nombre ||
      'Candidato sin nombre',
    nombreCargo:
      s?.nombreCargo ||
      s?.nombre_cargo ||
      s?.cargo ||
      'Cargo sin especificar',
    ubicacion: s?.ubicacion || 'Ubicación por confirmar',
    evaluadorNombre:
      s?.evaluador?.nombre ||
      s?.evaluadorNombre ||
      s?.evaluador_nombre ||
      'Sin asignar',
    _fechaIso: fechaIso,
    _timestamp: fecha.getTime(),
    _claveDia: claveDia(fecha),
  };
};

const Calendario = () => {
  const hoy = useMemo(() => new Date(), []);
  const [mesActual, setMesActual] = useState(() => new Date(hoy.getFullYear(), hoy.getMonth(), 1));
  const [diaSeleccionado, setDiaSeleccionado] = useState(() => claveDia(hoy));

  const [solicitudes, setSolicitudes] = useState([]);
  const [carga, setCarga] = useState('cargando');
  const [error, setError] = useState('');

  const cargar = useCallback(() => {
    setCarga('cargando');
    setError('');

    const fnSolicitudes =
      api.listarSolicitudes ||
      api.obtenerSolicitudes ||
      api.cargarSolicitudes ||
      api.traerSolicitudes;

    if (typeof fnSolicitudes !== 'function') {
      setError(`No se encontró la función de solicitudes en api.js. Exportaciones disponibles: ${Object.keys(api).join(', ')}`);
      setCarga('error');
      return;
    }

    fnSolicitudes()
      .then((res) => {
        const lista = Array.isArray(res) ? res : res?.solicitudes ?? res?.items ?? [];
        setSolicitudes(lista);
        setCarga('lista');
      })
      .catch((err) => {
        if (err instanceof ErrorApi && err.estado === 401) return;
        setError(err?.message || 'No se pudo cargar la agenda de entrevistas.');
        setCarga('error');
      });
  }, []);

  useEffect(cargar, [cargar]);

  const eventosPorDia = useMemo(() => {
    const mapa = new Map();
    for (const s of solicitudes) {
      const ev = normalizarEvento(s);
      if (!ev) continue;
      if (!mapa.has(ev._claveDia)) mapa.set(ev._claveDia, []);
      mapa.get(ev._claveDia).push(ev);
    }
    for (const lista of mapa.values()) {
      lista.sort((a, b) => a._timestamp - b._timestamp);
    }
    return mapa;
  }, [solicitudes]);

  const totalAgendadas = useMemo(
    () => Array.from(eventosPorDia.values()).reduce((acc, lista) => acc + lista.length, 0),
    [eventosPorDia]
  );

  const celdasMes = useMemo(() => {
    const anio = mesActual.getFullYear();
    const mes = mesActual.getMonth();
    const primerDia = new Date(anio, mes, 1);
    const ultimoDia = new Date(anio, mes + 1, 0);
    const offsetInicio = (primerDia.getDay() + 6) % 7;
    const totalDias = ultimoDia.getDate();

    const celdas = [];
    for (let i = 0; i < offsetInicio; i++) celdas.push(null);
    for (let d = 1; d <= totalDias; d++) celdas.push(new Date(anio, mes, d));
    while (celdas.length % 7 !== 0) celdas.push(null);
    return celdas;
  }, [mesActual]);

  const cambiarMes = (delta) => {
    setMesActual((prev) => new Date(prev.getFullYear(), prev.getMonth() + delta, 1));
  };

  const irAHoy = () => {
    const ahora = new Date();
    setMesActual(new Date(ahora.getFullYear(), ahora.getMonth(), 1));
    setDiaSeleccionado(claveDia(ahora));
  };

  if (carga === 'cargando') {
    return (
      <Pagina>
        <Cargando texto="Cargando calendario de entrevistas…" />
      </Pagina>
    );
  }

  if (carga === 'error') {
    return (
      <Pagina>
        <ErrorCarga mensaje={error} onReintentar={cargar} />
      </Pagina>
    );
  }

  const eventosDia = eventosPorDia.get(diaSeleccionado) || [];
  const inicioHoy = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()).getTime();
  const proximas = Array.from(eventosPorDia.values())
    .flat()
    .filter((ev) => ev._timestamp >= inicioHoy)
    .sort((a, b) => a._timestamp - b._timestamp)
    .slice(0, 6);

  return (
    <Pagina>
      <Titulo
        titulo="Calendario de entrevistas"
        acciones={
          <>
            <Boton variante="contorno" onClick={cargar}>
              <FaRedo aria-hidden="true" /> Actualizar
            </Boton>
            <Boton as="a" href="https://calendar.google.com" target="_blank" rel="noreferrer">
              <FaExternalLinkAlt aria-hidden="true" /> Abrir Google Calendar
            </Boton>
          </>
        }
      >
        {totalAgendadas}{' '}
        {totalAgendadas === 1 ? 'entrevista programada' : 'entrevistas programadas'}. Sincronizado con Google Calendar.
      </Titulo>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
        {/* ================= GRILLA MENSUAL ================= */}
        <section className={cx(claseTarjeta, 'overflow-hidden')} aria-label="Calendario mensual de entrevistas">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-borde px-4 py-3.5 sm:px-5">
            <div className="flex items-center gap-2.5">
              <h2 className="m-0 text-base font-bold text-titulo sm:text-lg">
                {MESES[mesActual.getMonth()]} {mesActual.getFullYear()}
              </h2>
              <Chip>{totalAgendadas} en agenda</Chip>
            </div>
            <div className="flex items-center gap-1.5">
              <Boton variante="fantasma" tamano="sm" onClick={() => cambiarMes(-1)} aria-label="Mes anterior">
                <FaChevronLeft aria-hidden="true" />
              </Boton>
              <Boton variante="contorno" tamano="sm" onClick={irAHoy}>
                Hoy
              </Boton>
              <Boton variante="fantasma" tamano="sm" onClick={() => cambiarMes(1)} aria-label="Mes siguiente">
                <FaChevronRight aria-hidden="true" />
              </Boton>
            </div>
          </div>

          <div className="p-3.5 sm:p-5">
            <div className="grid grid-cols-7 border-b border-borde pb-2 text-center text-xs font-bold tracking-[0.04em] text-sutil uppercase">
              {DIAS_SEMANA.map((dia) => (
                <div key={dia}>{dia}</div>
              ))}
            </div>

            <div className="mt-2 grid grid-cols-7 gap-1.5">
              {celdasMes.map((fecha, idx) => {
                if (!fecha) {
                  return <div key={`vacio-${idx}`} className="min-h-[84px] rounded-lg bg-superficie-2/40" />;
                }

                const clave = claveDia(fecha);
                const eventos = eventosPorDia.get(clave) || [];
                const esHoy = clave === claveDia(hoy);
                const esSeleccionado = clave === diaSeleccionado;

                return (
                  <button
                    key={clave}
                    type="button"
                    onClick={() => setDiaSeleccionado(clave)}
                    className={cx(
                      'flex min-h-[84px] cursor-pointer flex-col items-stretch rounded-lg border p-1.5 text-left transition-colors',
                      esSeleccionado
                        ? 'border-acento bg-acento-suave ring-2 ring-anillo'
                        : 'border-borde bg-superficie hover:border-acento/60 hover:bg-superficie-2',
                      FOCO_ENLACE
                    )}
                  >
                    <span
                      className={cx(
                        'inline-flex size-6 items-center justify-center rounded-full text-xs font-bold tabular-nums',
                        esHoy ? 'bg-acento-solido text-white' : 'text-texto'
                      )}
                    >
                      {fecha.getDate()}
                    </span>

                    <div className="mt-1 flex flex-col gap-1">
                      {eventos.slice(0, 2).map((ev) => (
                        <span
                          key={ev.id}
                          className="truncate rounded bg-acento-suave px-1.5 py-0.5 text-[11px] font-semibold text-acento"
                          title={`${horaCorta(ev._fechaIso)} - ${ev.candidatoNombre}`}
                        >
                          {horaCorta(ev._fechaIso)} {ev.candidatoNombre.split(' ')[0]}
                        </span>
                      ))}
                      {eventos.length > 2 && (
                        <span className="px-1 text-[10.5px] font-semibold text-tenue">
                          +{eventos.length - 2} más
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* ================= PANEL LATERAL ================= */}
        <aside className="flex flex-col gap-5">
          <section className={cx(claseTarjeta, 'overflow-hidden')}>
            <div className="flex items-center gap-2 border-b border-borde px-4 py-3.5 sm:px-5">
              <FaCalendarAlt aria-hidden="true" className="text-acento" />
              <h2 className="m-0 text-[15px] font-bold text-titulo">
                Entrevistas · {formatearFecha(`${diaSeleccionado}T12:00:00`)}
              </h2>
            </div>

            <div className="p-4 sm:p-5">
              {eventosDia.length === 0 ? (
                <Vacio
                  titulo="Sin entrevistas este día"
                  texto="Selecciona otro día en el calendario o agenda una fecha desde la ficha de solicitud."
                />
              ) : (
                <ul className="m-0 flex list-none flex-col gap-3 p-0">
                  {eventosDia.map((ev) => (
                    <li key={ev.id} className="rounded-[10px] border border-borde bg-superficie-2 p-3">
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-acento tabular-nums">
                          <FaClock aria-hidden="true" /> {horaCorta(ev._fechaIso)} hrs
                        </span>
                        {ev.etapa && <Chip>{ev.etapa}</Chip>}
                      </div>
                      <p className="m-0 text-sm font-bold text-texto">{ev.candidatoNombre}</p>
                      <p className="mt-0.5 mb-2 text-xs text-tenue">{ev.nombreCargo}</p>
                      <div className="mb-2.5 flex flex-col gap-1 text-xs text-tenue">
                        <span className="inline-flex items-center gap-1.5">
                          <FaMapMarkerAlt aria-hidden="true" className="text-sutil" /> {ev.ubicacion}
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <FaUserMd aria-hidden="true" className="text-sutil" /> {ev.evaluadorNombre}
                        </span>
                      </div>
                      <Link
                        to={`/solicitudes/${ev.id}`}
                        className={cx(
                          'inline-flex items-center gap-1.5 text-xs font-semibold text-acento no-underline hover:underline',
                          FOCO_ENLACE
                        )}
                      >
                        Ir a la evaluación <FaArrowRight aria-hidden="true" className="text-[10px]" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          <section className={cx(claseTarjeta, 'overflow-hidden')}>
            <div className="flex items-center gap-2 border-b border-borde px-4 py-3.5 sm:px-5">
              <FaClock aria-hidden="true" className="text-acento" />
              <h2 className="m-0 text-[15px] font-bold text-titulo">Próximas entrevistas</h2>
            </div>

            <div className="p-4 sm:p-5">
              {proximas.length === 0 ? (
                <p className="m-0 text-sm text-tenue">No hay entrevistas próximas programadas.</p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                  {proximas.map((ev) => (
                    <li key={ev.id}>
                      <Link
                        to={`/solicitudes/${ev.id}`}
                        className={cx(
                          'flex items-center justify-between gap-2 rounded-[10px] border border-borde bg-superficie-2 px-3 py-2 text-left no-underline transition-colors hover:border-acento hover:bg-acento-suave',
                          FOCO_ENLACE
                        )}
                      >
                        <div className="min-w-0">
                          <strong className="block truncate text-[13px] text-texto">{ev.candidatoNombre}</strong>
                          <span className="block text-xs text-tenue">
                            {formatearFecha(ev._fechaIso)} · {horaCorta(ev._fechaIso)} hrs
                          </span>
                        </div>
                        <FaArrowRight aria-hidden="true" className="shrink-0 text-xs text-acento" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </aside>
      </div>
    </Pagina>
  );
};

export default Calendario;