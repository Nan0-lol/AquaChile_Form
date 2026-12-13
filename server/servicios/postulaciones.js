// =====================================================================
// SERVICIO DE POSTULACIONES (formulario público /postular)
// =====================================================================
import { validarPostulacion, hayErrores } from '../validaciones.js';
import { ESTADOS_POSTULACION, esClave } from '../modelos/catalogos.js';
import { aPostulacion } from './formato.js';
import { noEncontrado, datosInvalidos, reglaNegocio } from './errores.js';

const POSTULACION = 'La postulación';

const obtenerFila = async (repo, id) => {
  const fila = await repo.postulaciones.obtener(id);
  if (!fila) throw noEncontrado(POSTULACION);
  return fila;
};

export async function recibirPostulacion(repo, body = {}, cv = null) {
  if (typeof body.sitioWeb === 'string' && body.sitioWeb.trim()) return { id: null, ignorada: true };

  const { errores, datos } = validarPostulacion(body);
  if (!cv) errores.cv = 'Adjunta tu CV en PDF.';
  if (hayErrores(errores)) throw datosInvalidos(errores);

  const id = await repo.postulaciones.crear({
    ...datos,
    cvArchivo: cv.filename,
    cvNombreOriginal: cv.originalname,
    cvBytes: cv.size,
  });
  return { id, ignorada: false };
}

export async function listarPostulaciones(repo, filtros = {}) {
  const limpios = {};
  if (esClave(ESTADOS_POSTULACION, filtros.estado)) limpios.estado = filtros.estado;
  if (typeof filtros.q === 'string' && filtros.q.trim()) limpios.q = filtros.q.trim().slice(0, 100);
  const filas = await repo.postulaciones.listar(limpios);
  return filas.map(aPostulacion);
}

export async function obtenerPostulacion(repo, id) {
  return aPostulacion(await obtenerFila(repo, id));
}

export async function cambiarEstadoPostulacion(repo, usuario, id, estado) {
  if (estado !== 'nueva' && estado !== 'descartada') {
    throw datosInvalidos({ estado: 'Estado no válido.' }, 'Estado no válido.');
  }
  const fila = await obtenerFila(repo, id);
  if (fila.estado === 'en_evaluacion') {
    throw reglaNegocio('Esta postulación ya pasó a evaluación: revisa su solicitud.');
  }
  if (fila.estado !== estado) await repo.postulaciones.cambiarEstado(id, estado, usuario.id);
  return obtenerPostulacion(repo, id);
}

export async function postulacionParaEvaluar(repo, id) {
  const fila = await obtenerFila(repo, id);
  if (fila.estado === 'en_evaluacion') throw reglaNegocio('Esta postulación ya pasó a evaluación.');
  if (fila.estado === 'descartada') throw reglaNegocio('Esta postulación fue descartada. Reábrela primero.');
  return fila;
}

export async function archivoDePostulacion(repo, id) {
  const fila = await obtenerFila(repo, id);
  return { archivo: fila.cv_archivo, nombre: fila.cv_nombre_original };
}

export async function eliminarPostulacion(repo, id) {
  const fila = await obtenerFila(repo, id);
  await repo.postulaciones.eliminar(id);
  return { archivos: [fila.cv_archivo] };
}