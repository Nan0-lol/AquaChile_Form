// =====================================================================
// SERVICIO DE CANDIDATOS: reglas para registrar, editar, consultar y borrar.
// =====================================================================
import { validarCandidato, hayErrores } from '../validaciones.js';
import { aCandidato, aSolicitud } from './formato.js';
import { ErrorServicio, noEncontrado, datosInvalidos } from './errores.js';

const CANDIDATO = 'El candidato';

const correoDuplicado = (existente) =>
  new ErrorServicio(409, `Ya existe un candidato con ese correo: ${existente.nombre}.`, {
    errores: { correo: `Este correo ya está registrado para ${existente.nombre}.` },
    candidatoExistente: { id: existente.id, nombre: existente.nombre },
  });

export async function listarCandidatos(repo, { q } = {}) {
  const busqueda = typeof q === 'string' ? q.trim().slice(0, 100) : '';
  const filas = await repo.candidatos.listar({ q: busqueda });
  return filas.map(aCandidato);
}

/** Candidato con todas sus solicitudes (su historia en el proceso) */
export async function obtenerCandidato(repo, id) {
  const fila = await repo.candidatos.obtener(id);
  if (!fila) throw noEncontrado(CANDIDATO);
  const filasSolicitudes = await repo.solicitudes.listar({ candidatoId: id });
  return {
    ...aCandidato(fila),
    solicitudes: filasSolicitudes.map(aSolicitud),
  };
}

export async function crearCandidato(repo, body) {
  const { errores, datos } = validarCandidato(body);
  if (hayErrores(errores)) throw datosInvalidos(errores);
  const existente = await repo.candidatos.buscarPorCorreo(datos.correo);
  if (existente) throw correoDuplicado(existente);
  const id = await repo.candidatos.crear(datos);
  return aCandidato(await repo.candidatos.obtener(id));
}

export async function actualizarCandidato(repo, id, body) {
  if (!(await repo.candidatos.obtener(id))) throw noEncontrado(CANDIDATO);
  const { errores, datos } = validarCandidato(body, { parcial: true });
  if (hayErrores(errores)) throw datosInvalidos(errores);
  if (datos.correo) {
    const existente = await repo.candidatos.buscarPorCorreo(datos.correo);
    if (existente && existente.id !== id) throw correoDuplicado(existente);
  }
  await repo.candidatos.actualizar(id, datos);
  return aCandidato(await repo.candidatos.obtener(id));
}

/**
 * Borra al candidato y todo lo asociado (solicitudes, evaluaciones, historial).
 * Devuelve los nombres de archivo que hay que eliminar del disco.
 */
export async function eliminarCandidato(repo, id) {
  if (!(await repo.candidatos.obtener(id))) throw noEncontrado(CANDIDATO);
  const listaArchivos = await repo.candidatos.archivos(id);
  const archivos = listaArchivos
    .flatMap((f) => [f.cv_archivo, f.descriptor_archivo])
    .filter(Boolean);
  await repo.candidatos.eliminar(id);
  return { archivos };
}