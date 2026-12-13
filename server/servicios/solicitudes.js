// =====================================================================
// SERVICIO DE SOLICITUDES DE EVALUACIÓN PSICOLABORAL
// =====================================================================
import {
  validarCandidato,
  validarSolicitud,
  validarEvaluacion,
  hayErrores,
} from '../validaciones.js';
import { ETAPAS, ORDEN_ETAPAS, FAMILIAS_CARGO, RESULTADOS, esClave } from '../modelos/catalogos.js';
import { aSolicitud, aHistorial } from './formato.js';
import { ErrorServicio, noEncontrado, datosInvalidos, reglaNegocio } from './errores.js';
import { postulacionParaEvaluar } from './postulaciones.js';

const SOLICITUD = 'La solicitud';
const REGEX_FECHA = /^\d{4}-\d{2}-\d{2}$/;

const hoy = () => new Date().toLocaleDateString('sv-SE');
const ahoraLocal = () => {
  const d = new Date();
  return `${d.toLocaleDateString('sv-SE')}T${d.toTimeString().slice(0, 5)}`;
};
const diaLocal = (iso) => new Date(iso).toLocaleDateString('sv-SE');
const sumarDias = (dia, dias) => {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
};
const MAX_DIAS_ENTREVISTA = 365;
const ETAPAS_CON_ENTREVISTA_HECHA = ['realizada', 'informe_enviado'];

const NOMBRES_CAMPOS = {
  evaluadorId: 'responsable',
  familiaCargo: 'familia de cargo',
  nombreCargo: 'cargo',
  ubicacion: 'ubicación',
  unidad: 'unidad',
  ceco: 'centro de costo',
  requiereReferencias: 'referencias',
  referido: 'referido',
  aspectosIndagar: 'aspectos a indagar',
  fechaEntrevista: 'fecha de entrevista',
  observaciones: 'observaciones',
  resultado: 'resultado',
  fechaInforme: 'fecha del informe',
};
const listarCampos = (datos) => Object.keys(datos).map((c) => NOMBRES_CAMPOS[c] ?? c).join(', ');

const obtenerFila = async (repo, id) => {
  const fila = await repo.solicitudes.obtener(id);
  if (!fila) throw noEncontrado(SOLICITUD);
  return fila;
};

const revisarEvaluador = async (repo, evaluadorId, errores) => {
  if (!evaluadorId) return;
  const evaluador = await repo.usuarios.obtener(evaluadorId);
  if (!evaluador || evaluador.rol !== 'evaluador' || !evaluador.activo) {
    errores.evaluadorId = 'Selecciona un profesional evaluador válido.';
  }
};

export async function listarSolicitudes(repo, filtros = {}) {
  const limpios = {};
  if (esClave(ETAPAS, filtros.etapa)) limpios.etapa = filtros.etapa;
  if (esClave(FAMILIAS_CARGO, filtros.familiaCargo)) limpios.familiaCargo = filtros.familiaCargo;
  if (typeof filtros.evaluadorId === 'string' && filtros.evaluadorId) limpios.evaluadorId = filtros.evaluadorId;
  if (REGEX_FECHA.test(filtros.desde ?? '')) limpios.desde = filtros.desde;
  if (REGEX_FECHA.test(filtros.hasta ?? '')) limpios.hasta = filtros.hasta;
  if (typeof filtros.q === 'string' && filtros.q.trim()) limpios.q = filtros.q.trim().slice(0, 100);
  const filas = await repo.solicitudes.listar(limpios);
  return filas.map(aSolicitud);
}

export async function obtenerSolicitud(repo, id) {
  const fila = await obtenerFila(repo, id);
  const listaHistorial = await repo.historial.listar(id);
  return { ...aSolicitud(fila), historial: listaHistorial.map(aHistorial) };
}

export async function crearSolicitud(repo, usuario, body = {}, archivos = {}) {
  const errores = {};
  const postulacionId = typeof body.postulacionId === 'string' ? body.postulacionId.trim() : '';
  if (postulacionId) await postulacionParaEvaluar(repo, postulacionId);
  let candidatoId = typeof body.candidatoId === 'string' ? body.candidatoId.trim() : '';
  let datosCandidato = null;

  if (candidatoId) {
    if (!(await repo.candidatos.obtener(candidatoId))) errores.candidatoId = 'El candidato seleccionado no existe.';
  } else {
    const resultado = validarCandidato(body);
    Object.assign(errores, resultado.errores);
    datosCandidato = resultado.datos;
    if (!resultado.errores.correo) {
      const existente = await repo.candidatos.buscarPorCorreo(datosCandidato.correo);
      if (existente) {
        throw new ErrorServicio(409, `Ya existe un candidato con ese correo: ${existente.nombre}.`, {
          errores: { correo: `Este correo ya está registrado para ${existente.nombre}. Selecciónalo de la lista.` },
          candidatoExistente: { id: existente.id, nombre: existente.nombre },
        });
      }
    }
  }

  const { errores: erroresSolicitud, datos } = validarSolicitud(body);
  Object.assign(errores, erroresSolicitud);
  await revisarEvaluador(repo, datos.evaluadorId, errores);
  if (!archivos.cv) errores.cv = 'Adjunta el CV del candidato (PDF o DOCX).';
  if (hayErrores(errores)) throw datosInvalidos(errores);

  const id = await repo.transaccion(async () => {
    if (datosCandidato) candidatoId = await repo.candidatos.crear(datosCandidato);
    const nuevaId = await repo.solicitudes.crear({
      ...datos,
      candidatoId,
      analistaId: usuario.id,
      cvArchivo: archivos.cv.filename,
      cvNombreOriginal: archivos.cv.originalname,
      cvBytes: archivos.cv.size,
      descriptorArchivo: archivos.descriptor?.filename ?? null,
      descriptorNombreOriginal: archivos.descriptor?.originalname ?? null,
    });
    const detalle = [
      datosCandidato ? 'Con candidato nuevo' : 'Con candidato ya registrado',
      postulacionId && 'desde una postulación web',
    ]
      .filter(Boolean)
      .join(', ');
    await repo.historial.registrar(nuevaId, usuario.id, 'Solicitud creada', detalle);
    if (postulacionId) await repo.postulaciones.cambiarEstado(postulacionId, 'en_evaluacion', usuario.id, nuevaId);
    return nuevaId;
  });

  return obtenerSolicitud(repo, id);
}

export async function actualizarSolicitud(repo, usuario, id, body = {}) {
  await obtenerFila(repo, id);
  const { errores, datos } = validarSolicitud(body, { parcial: true });
  if (Object.hasOwn(datos, 'evaluadorId')) await revisarEvaluador(repo, datos.evaluadorId, errores);
  if (hayErrores(errores)) throw datosInvalidos(errores);
  if (Object.keys(datos).length === 0) return obtenerSolicitud(repo, id);

  await repo.transaccion(async () => {
    await repo.solicitudes.actualizar(id, datos);
    await repo.historial.registrar(id, usuario.id, 'Datos editados', listarCampos(datos));
  });
  return obtenerSolicitud(repo, id);
}

const asignarSiFalta = async (repo, fila, usuario) => {
  if (!fila.evaluador_id && usuario.rol === 'evaluador') {
    await repo.solicitudes.actualizar(fila.id, { evaluadorId: usuario.id });
    await repo.historial.registrar(fila.id, usuario.id, 'Responsable asignado', usuario.nombre);
  }
};

export async function cambiarEtapa(repo, usuario, id, etapa) {
  if (!esClave(ETAPAS, etapa)) throw datosInvalidos({ etapa: 'Etapa no válida.' }, 'Etapa no válida.');
  const fila = await obtenerFila(repo, id);
  if (fila.etapa === etapa) return { solicitud: await obtenerSolicitud(repo, id), informeEnviado: false };

  const necesitaEntrevista = ORDEN_ETAPAS.indexOf(etapa) >= ORDEN_ETAPAS.indexOf('agendada');
  if (necesitaEntrevista && !fila.fecha_entrevista) {
    throw reglaNegocio('Primero registra la fecha y hora de la entrevista.', 'fechaEntrevista');
  }
  if (ETAPAS_CON_ENTREVISTA_HECHA.includes(etapa) && fila.fecha_entrevista > ahoraLocal()) {
    throw reglaNegocio(
      'La entrevista todavía no ocurre: márcala como realizada después de la fecha agendada.',
      'fechaEntrevista'
    );
  }
  if (etapa === 'informe_enviado' && !fila.resultado) {
    throw reglaNegocio('Registra el resultado de la evaluación antes de enviar el informe.', 'resultado');
  }

  await repo.transaccion(async () => {
    if (etapa === 'informe_enviado' && !fila.fecha_informe) {
      await repo.evaluaciones.guardar(id, { fechaInforme: hoy() });
    }
    await repo.solicitudes.cambiarEtapa(id, etapa);
    await asignarSiFalta(repo, fila, usuario);
    await repo.historial.registrar(id, usuario.id, 'Etapa cambiada', `${ETAPAS[fila.etapa]} → ${ETAPAS[etapa]}`);
  });

  return { solicitud: await obtenerSolicitud(repo, id), informeEnviado: etapa === 'informe_enviado' };
}

export async function guardarEvaluacion(repo, usuario, id, body = {}) {
  const fila = await obtenerFila(repo, id);
  const { errores, datos } = validarEvaluacion(body);

  const diaSolicitud = diaLocal(fila.fecha_solicitud);
  const entrevista = Object.hasOwn(datos, 'fechaEntrevista') ? datos.fechaEntrevista : fila.fecha_entrevista;
  const informe = Object.hasOwn(datos, 'fechaInforme') ? datos.fechaInforme : fila.fecha_informe;

  if (datos.fechaEntrevista && !errores.fechaEntrevista) {
    const dia = datos.fechaEntrevista.slice(0, 10);
    if (dia < diaSolicitud) {
      errores.fechaEntrevista = 'La entrevista no puede ser anterior a la fecha de la solicitud.';
    } else if (dia > sumarDias(diaSolicitud, MAX_DIAS_ENTREVISTA)) {
      errores.fechaEntrevista = 'La entrevista debe quedar dentro del año siguiente a la solicitud.';
    } else if (ETAPAS_CON_ENTREVISTA_HECHA.includes(fila.etapa) && datos.fechaEntrevista > ahoraLocal()) {
      errores.fechaEntrevista = 'La entrevista ya figura como realizada: su fecha no puede ser futura.';
    }
  }
  if (datos.fechaInforme && !errores.fechaInforme) {
    if (datos.fechaInforme < diaSolicitud) {
      errores.fechaInforme = 'El informe no puede ser anterior a la fecha de la solicitud.';
    } else if (datos.fechaInforme > hoy()) {
      errores.fechaInforme = 'La fecha del informe no puede ser futura.';
    }
  }
  if (informe && entrevista && !errores.fechaInforme && !errores.fechaEntrevista && informe < entrevista.slice(0, 10)) {
    errores[Object.hasOwn(datos, 'fechaInforme') ? 'fechaInforme' : 'fechaEntrevista'] =
      'El informe no puede ser anterior a la entrevista.';
  }
  if (fila.etapa === 'informe_enviado' && Object.hasOwn(datos, 'resultado') && !datos.resultado) {
    errores.resultado = 'El informe ya fue enviado: el resultado no puede quedar vacío.';
  }
  if (hayErrores(errores)) throw datosInvalidos(errores);
  if (Object.keys(datos).length === 0) return obtenerSolicitud(repo, id);

  await repo.transaccion(async () => {
    await repo.evaluaciones.guardar(id, datos);
    await asignarSiFalta(repo, fila, usuario);
    const detalle = datos.resultado
      ? `${listarCampos(datos)} · ${RESULTADOS[datos.resultado]}`
      : listarCampos(datos);
    await repo.historial.registrar(id, usuario.id, 'Evaluación actualizada', detalle);
  });
  return obtenerSolicitud(repo, id);
}

export async function eliminarSolicitud(repo, id) {
  const fila = await obtenerFila(repo, id);
  await repo.solicitudes.eliminar(id);
  return { archivos: [fila.cv_archivo, fila.descriptor_archivo].filter(Boolean) };
}

export async function archivoDeSolicitud(repo, id, tipo) {
  const fila = await obtenerFila(repo, id);
  const archivo = tipo === 'descriptor' ? fila.descriptor_archivo : fila.cv_archivo;
  const nombre = tipo === 'descriptor' ? fila.descriptor_nombre_original : fila.cv_nombre_original;
  if (!archivo) throw noEncontrado(tipo === 'descriptor' ? 'El descriptor del cargo' : 'El CV');
  return { archivo, nombre };
}