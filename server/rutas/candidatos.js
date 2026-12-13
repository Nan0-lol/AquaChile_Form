// Rutas de candidatos: listado, detalle, registro, edición y borrado.
import { Router } from 'express';
import { permitir } from '../seguridad.js';
import { manejar, borrarArchivos } from './utilidades.js';
import {
  listarCandidatos,
  obtenerCandidato,
  crearCandidato,
  actualizarCandidato,
  eliminarCandidato,
} from '../servicios/candidatos.js';

export function rutasCandidatos({ repo, auth, carpetaArchivos }) {
  const router = Router();
  router.use(auth.requerir);

  router.get('/', permitir('candidato:ver'), manejar(async (req, res) => {
    res.json(await listarCandidatos(repo, { q: req.query.q }));
  }));

  router.get('/:id', permitir('candidato:ver'), manejar(async (req, res) => {
    res.json(await obtenerCandidato(repo, req.params.id));
  }));

  router.post('/', permitir('candidato:crear'), manejar(async (req, res) => {
    res.status(201).json(await crearCandidato(repo, req.body || {}));
  }));

  router.put('/:id', permitir('candidato:editar'), manejar(async (req, res) => {
    res.json(await actualizarCandidato(repo, req.params.id, req.body || {}));
  }));

  // Borrado permanente: datos, solicitudes, evaluaciones y archivos del candidato
  router.delete('/:id', permitir('candidato:eliminar'), manejar(async (req, res) => {
    const { archivos } = await eliminarCandidato(repo, req.params.id);
    await borrarArchivos(carpetaArchivos, archivos);
    console.log(`Candidato ${req.params.id} eliminado por ${req.usuario.nombre}.`);
    res.json({ ok: true });
  }));

  return router;
}