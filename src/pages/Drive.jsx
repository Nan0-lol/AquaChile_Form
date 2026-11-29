import React, { useEffect, useMemo, useState } from 'react';
import {
  FaArrowLeft,
  FaDownload,
  FaExternalLinkAlt,
  FaEye,
  FaFileAlt,
  FaFilePdf,
  FaFileWord,
  FaFolder,
  FaRedo,
  FaSearch,
} from 'react-icons/fa';
import { obtenerCarpetasDrive, ErrorApi } from '../services/api';
import { normalizar, formatearFecha, hace } from '../utils/proceso';
import {
  cx,
  Boton,
  Chip,
  Pagina,
  Titulo,
  Cargando,
  ErrorCarga,
  Vacio,
  SinDato,
  claseTarjeta,
  claseVolver,
} from '../components/ui';

const ENLACE_FILA =
  'cursor-pointer border-0 bg-transparent p-0 text-left font-semibold text-texto hover:text-acento hover:underline rounded-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acento';

function formatearTamano(bytes) {
  if (!bytes) return null;
  const kb = Number(bytes) / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function tipoDocumento(nombre = '', mimeType = '') {
  const lower = nombre.toLowerCase();
  if (lower.endsWith('.pdf') || mimeType === 'application/pdf') return 'PDF';
  if (lower.endsWith('.docx') || lower.endsWith('.doc') || mimeType.includes('word')) return 'Word';
  return 'Archivo';
}

const IconoDocumento = ({ nombre = '', mimeType = '' }) => {
  const tipo = tipoDocumento(nombre, mimeType);
  if (tipo === 'PDF') return <FaFilePdf aria-hidden="true" className="shrink-0 text-base text-peligro" />;
  if (tipo === 'Word') return <FaFileWord aria-hidden="true" className="shrink-0 text-base text-acento" />;
  return <FaFileAlt aria-hidden="true" className="shrink-0 text-base text-tenue" />;
};

const Drive = () => {
  const [carpetas, setCarpetas] = useState([]);
  const [conectado, setConectado] = useState(true);
  const [carpetaActivaId, setCarpetaActivaId] = useState(null);
  const [carga, setCarga] = useState('cargando');
  const [error, setError] = useState('');
  const [q, setQ] = useState('');

  const cargar = () => {
    setCarga('cargando');
    setError('');
    obtenerCarpetasDrive()
      .then((res) => {
        setConectado(res.conectado ?? true);
        setCarpetas(res.carpetas ?? []);
        setCarga('lista');
      })
      .catch((err) => {
        if (err instanceof ErrorApi && err.estado === 401) return;
        setError(err.message);
        setCarga('error');
      });
  };

  useEffect(cargar, []);

  const carpetaActiva = useMemo(
    () => carpetas.find((c) => c.id === carpetaActivaId) ?? null,
    [carpetas, carpetaActivaId]
  );

  const carpetasVisibles = useMemo(() => {
    const busqueda = normalizar(q);
    if (!busqueda) return carpetas;
    return carpetas.filter(
      (c) =>
        normalizar(c.nombre).includes(busqueda) ||
        (c.documentos ?? []).some((doc) => normalizar(doc.name).includes(busqueda))
    );
  }, [carpetas, q]);

  const abrirCarpeta = (id) => {
    setCarpetaActivaId(id);
    setQ('');
  };

  const volverACarpetas = () => {
    setCarpetaActivaId(null);
    setQ('');
  };

  if (carga === 'cargando') return <Pagina><Cargando texto="Cargando carpetas de Google Drive…" /></Pagina>;
  if (carga === 'error') return <Pagina><ErrorCarga mensaje={error} onReintentar={cargar} /></Pagina>;

  // ===================================================================
  // VISTA 2: DOCUMENTOS DENTRO DE LA CARPETA DE UN POSTULANTE
  // ===================================================================
  if (carpetaActiva) {
    const documentos = carpetaActiva.documentos ?? [];
    const busquedaDoc = normalizar(q);
    const docsVisibles = busquedaDoc
      ? documentos.filter((doc) => normalizar(doc.name).includes(busquedaDoc))
      : documentos;

    return (
      <Pagina>
        <button type="button" onClick={volverACarpetas} className={cx(claseVolver, 'cursor-pointer border-0 bg-transparent p-0')}>
          <FaArrowLeft aria-hidden="true" /> Carpetas de postulantes
        </button>

        <Titulo
          titulo={carpetaActiva.nombre}
          acciones={
            <>
              <Boton variante="contorno" onClick={cargar}>
                <FaRedo aria-hidden="true" /> Actualizar
              </Boton>
              {carpetaActiva.url && (
                <Boton as="a" href={carpetaActiva.url} target="_blank" rel="noreferrer">
                  <FaExternalLinkAlt aria-hidden="true" /> Abrir en Drive
                </Boton>
              )}
            </>
          }
        >
          {documentos.length} {documentos.length === 1 ? 'documento entregado' : 'documentos entregados'} en esta carpeta.
        </Titulo>

        <section className={cx(claseTarjeta, 'overflow-hidden')} aria-label={`Documentos de ${carpetaActiva.nombre}`}>
          <div className="border-b border-borde px-3.5 py-3.5 sm:px-5 sm:py-[18px]">
            <div className="flex h-11 items-center gap-2.5 rounded-lg border border-borde-fuerte bg-superficie px-3 transition-[border-color,box-shadow] focus-within:border-acento focus-within:ring-3 focus-within:ring-anillo">
              <FaSearch aria-hidden="true" className="shrink-0 text-sutil" />
              <label htmlFor="drive-doc-q" className="sr-only">
                Buscar documento
              </label>
              <input
                id="drive-doc-q"
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Buscar documento por nombre"
                autoComplete="off"
                className="h-full min-w-0 flex-1 border-0 bg-transparent text-[14.5px] text-texto outline-none placeholder:text-sutil"
              />
            </div>
          </div>

          {docsVisibles.length === 0 ? (
            <Vacio
              titulo={documentos.length ? 'Ningún documento coincide con la búsqueda' : 'Esta carpeta aún no tiene documentos'}
              texto={documentos.length ? 'Revisa cómo está escrito el nombre.' : 'Los archivos aparecerán aquí cuando se suban desde el formulario.'}
            />
          ) : (
            <>
              {/* Tabla en pantallas medianas y grandes */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="bg-superficie-2 text-left text-xs font-bold tracking-[0.04em] text-sutil uppercase">
                      <th scope="col" className="border-b border-borde px-4 py-3">Documento</th>
                      <th scope="col" className="border-b border-borde px-4 py-3">Formato</th>
                      <th scope="col" className="border-b border-borde px-4 py-3">Tamaño</th>
                      <th scope="col" className="border-b border-borde px-4 py-3">Subido</th>
                      <th scope="col" className="border-b border-borde px-4 py-3 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-borde">
                    {docsVisibles.map((doc) => {
                      const tamano = formatearTamano(doc.size);
                      return (
                        <tr key={doc.id} className="transition-colors hover:bg-acento-suave">
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              <span
                                aria-hidden="true"
                                className="inline-flex size-[34px] shrink-0 items-center justify-center rounded-full bg-superficie-2"
                              >
                                <IconoDocumento nombre={doc.name} mimeType={doc.mimeType} />
                              </span>
                              <span className="font-semibold text-texto [overflow-wrap:anywhere]">{doc.name}</span>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <Chip>{tipoDocumento(doc.name, doc.mimeType)}</Chip>
                          </td>
                          <td className="px-4 py-3 text-texto tabular-nums">{tamano ?? <SinDato />}</td>
                          <td className="px-4 py-3">
                            {doc.createdTime ? (
                              <>
                                <span className="block font-semibold whitespace-nowrap text-texto">
                                  {formatearFecha(doc.createdTime)}
                                </span>
                                <span className="mt-0.5 block text-[12.5px] text-tenue">{hace(doc.createdTime)}</span>
                              </>
                            ) : (
                              <SinDato />
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center justify-end gap-2">
                              {doc.webViewLink && (
                                <Boton as="a" href={doc.webViewLink} target="_blank" rel="noreferrer" variante="contorno" tamano="sm">
                                  <FaEye aria-hidden="true" /> Ver
                                </Boton>
                              )}
                              {doc.webContentLink && (
                                <Boton as="a" href={doc.webContentLink} variante="primario" tamano="sm">
                                  <FaDownload aria-hidden="true" /> Descargar
                                </Boton>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Tarjetas en celulares */}
              <ul className="m-0 list-none divide-y divide-borde p-0 md:hidden">
                {docsVisibles.map((doc) => {
                  const tamano = formatearTamano(doc.size);
                  return (
                    <li key={doc.id} className="px-3.5 py-3.5">
                      <div className="flex items-start gap-3">
                        <span
                          aria-hidden="true"
                          className="mt-0.5 inline-flex size-[34px] shrink-0 items-center justify-center rounded-full bg-superficie-2"
                        >
                          <IconoDocumento nombre={doc.name} mimeType={doc.mimeType} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <strong className="block text-sm text-texto [overflow-wrap:anywhere]">{doc.name}</strong>
                          <span className="mt-0.5 block text-[12.5px] text-tenue">
                            {tipoDocumento(doc.name, doc.mimeType)}
                            {tamano ? ` · ${tamano}` : ''}
                            {doc.createdTime ? ` · ${formatearFecha(doc.createdTime)}` : ''}
                          </span>
                          <div className="mt-2.5 flex flex-wrap gap-2">
                            {doc.webViewLink && (
                              <Boton as="a" href={doc.webViewLink} target="_blank" rel="noreferrer" variante="contorno" tamano="sm">
                                <FaEye aria-hidden="true" /> Ver
                              </Boton>
                            )}
                            {doc.webContentLink && (
                              <Boton as="a" href={doc.webContentLink} variante="primario" tamano="sm">
                                <FaDownload aria-hidden="true" /> Descargar
                              </Boton>
                            )}
                          </div>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>

              <p aria-live="polite" className="m-0 border-t border-borde px-5 py-3 text-[13px] text-sutil">
                Mostrando {docsVisibles.length} de {documentos.length} {documentos.length === 1 ? 'documento' : 'documentos'}
              </p>
            </>
          )}
        </section>
      </Pagina>
    );
  }

  // ===================================================================
  // VISTA 1: LISTADO DE CARPETAS POR POSTULANTE
  // ===================================================================
  const textoDocs = (n) => `${n} ${n === 1 ? 'documento' : 'documentos'}`;

  return (
    <Pagina>
      <Titulo
        titulo="Documentos en Drive"
        acciones={
          <Boton variante="contorno" onClick={cargar}>
            <FaRedo aria-hidden="true" /> Actualizar
          </Boton>
        }
      >
        {conectado
          ? `${carpetas.length} ${carpetas.length === 1 ? 'carpeta registrada' : 'carpetas registradas'}. Cada carpeta agrupa los archivos entregados por un postulante.`
          : 'Repositorio sincronizado con Google Drive.'}
      </Titulo>

      <section className={cx(claseTarjeta, 'overflow-hidden')} aria-label="Carpetas de postulantes en Google Drive">
        {!conectado ? (
          <Vacio
            titulo="Google Drive aún no está conectado"
            texto="Completa las credenciales de Google Drive en server/.env y reinicia el servidor."
          />
        ) : (
          <>
            <div className="border-b border-borde px-3.5 py-3.5 sm:px-5 sm:py-[18px]">
              <div className="flex h-11 items-center gap-2.5 rounded-lg border border-borde-fuerte bg-superficie px-3 transition-[border-color,box-shadow] focus-within:border-acento focus-within:ring-3 focus-within:ring-anillo">
                <FaSearch aria-hidden="true" className="shrink-0 text-sutil" />
                <label htmlFor="drive-q" className="sr-only">
                  Buscar carpeta o documento
                </label>
                <input
                  id="drive-q"
                  type="search"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Buscar por nombre de postulante o archivo"
                  autoComplete="off"
                  className="h-full min-w-0 flex-1 border-0 bg-transparent text-[14.5px] text-texto outline-none placeholder:text-sutil"
                />
              </div>
            </div>

            {carpetasVisibles.length === 0 ? (
              <Vacio
                titulo={carpetas.length ? 'Ninguna carpeta coincide con la búsqueda' : 'Todavía no hay carpetas en Drive'}
                texto={
                  carpetas.length
                    ? 'Revisa cómo está escrito el nombre o limpia el buscador.'
                    : 'Se crean automáticamente cuando un postulante envía sus documentos.'
                }
              />
            ) : (
              <>
                {/* Tabla en pantallas medianas y grandes */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full border-collapse text-sm">
                    <thead>
                      <tr className="bg-superficie-2 text-left text-xs font-bold tracking-[0.04em] text-sutil uppercase">
                        <th scope="col" className="border-b border-borde px-4 py-3">Postulante</th>
                        <th scope="col" className="border-b border-borde px-4 py-3">Documentos</th>
                        <th scope="col" className="border-b border-borde px-4 py-3">Creada</th>
                        <th scope="col" className="border-b border-borde px-4 py-3 text-right">Drive</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-borde">
                      {carpetasVisibles.map((c) => {
                        const totalDocs = c.documentos?.length ?? 0;
                        return (
                          <tr
                            key={c.id}
                            onClick={() => abrirCarpeta(c.id)}
                            className="cursor-pointer transition-colors hover:bg-acento-suave"
                          >
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-3">
                                <span
                                  aria-hidden="true"
                                  className="inline-flex size-[34px] shrink-0 items-center justify-center rounded-full bg-acento-suave text-sm text-acento"
                                >
                                  <FaFolder />
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    abrirCarpeta(c.id);
                                  }}
                                  className={ENLACE_FILA}
                                >
                                  {c.nombre}
                                </button>
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <Chip>{textoDocs(totalDocs)}</Chip>
                            </td>
                            <td className="px-4 py-3">
                              {c.creadoEn ? (
                                <>
                                  <span className="block font-semibold whitespace-nowrap text-texto">
                                    {formatearFecha(c.creadoEn)}
                                  </span>
                                  <span className="mt-0.5 block text-[12.5px] text-tenue">{hace(c.creadoEn)}</span>
                                </>
                              ) : (
                                <SinDato />
                              )}
                            </td>
                            <td className="px-4 py-3 text-right">
                              {c.url ? (
                                <Boton
                                  as="a"
                                  href={c.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  variante="fantasma"
                                  tamano="sm"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <FaExternalLinkAlt aria-hidden="true" /> Abrir
                                </Boton>
                              ) : (
                                <SinDato />
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Tarjetas en celulares */}
                <ul className="m-0 list-none divide-y divide-borde p-0 md:hidden">
                  {carpetasVisibles.map((c) => {
                    const totalDocs = c.documentos?.length ?? 0;
                    return (
                      <li key={c.id}>
                        <button
                          type="button"
                          onClick={() => abrirCarpeta(c.id)}
                          className="flex w-full cursor-pointer items-center gap-3 border-0 bg-transparent px-3.5 py-3.5 text-left text-texto outline-none hover:bg-acento-suave focus-visible:bg-acento-suave"
                        >
                          <span
                            aria-hidden="true"
                            className="inline-flex size-[34px] shrink-0 items-center justify-center rounded-full bg-acento-suave text-sm text-acento"
                          >
                            <FaFolder />
                          </span>
                          <span className="min-w-0 flex-1">
                            <strong className="block truncate text-sm text-texto">{c.nombre}</strong>
                            <span className="block text-[12.5px] text-tenue">
                              {textoDocs(totalDocs)}
                              {c.creadoEn ? ` · ${formatearFecha(c.creadoEn)}` : ''}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>

                <p aria-live="polite" className="m-0 border-t border-borde px-5 py-3 text-[13px] text-sutil">
                  Mostrando {carpetasVisibles.length} de {carpetas.length}{' '}
                  {carpetas.length === 1 ? 'carpeta' : 'carpetas'}
                </p>
              </>
            )}
          </>
        )}
      </section>
    </Pagina>
  );
};

export default Drive;