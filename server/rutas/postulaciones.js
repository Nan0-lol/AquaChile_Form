// Bandeja de postulaciones (solo con sesión): el analista revisa lo que llegó
// por el formulario público, descarga el CV, la descarta o la pasa a evaluación.
import { Router } from 'express';
import { permitir } from '../seguridad.js';
import { manejar, borrarArchivos, enviarAdjunto } from './utilidades.js';
import {
  listarPostulaciones,
  obtenerPostulacion,
  cambiarEstadoPostulacion,
  archivoDePostulacion,
  eliminarPostulacion,
} from '../servicios/postulaciones.js';

export function rutasPostulaciones({ repo, auth, carpetaArchivos }) {
  const router = Router();
  router.use(auth.requerir);

  router.get('/', permitir('postulacion:ver'), manejar(async (req, res) => {
    res.json(await listarPostulaciones(repo, req.query));
  }));

  router.get('/:id', permitir('postulacion:ver'), manejar(async (req, res) => {
    res.json(await obtenerPostulacion(repo, req.params.id));
  }));

  router.get('/:id/cv', permitir('postulacion:ver'), manejar(async (req, res) => {
    const { archivo, nombre } = await archivoDePostulacion(repo, req.params.id);
    enviarAdjunto(res, carpetaArchivos, archivo, nombre);
  }));

  // { estado: 'descartada' } o { estado: 'nueva' } (reabrir)
  router.patch('/:id/estado', permitir('postulacion:gestionar'), manejar(async (req, res) => {
    res.json(await cambiarEstadoPostulacion(repo, req.usuario, req.params.id, req.body?.estado));
  }));

  router.delete('/:id', permitir('postulacion:eliminar'), manejar(async (req, res) => {
    const { archivos } = await eliminarPostulacion(repo, req.params.id);
    await borrarArchivos(carpetaArchivos, archivos);
    console.log(`Postulación ${req.params.id} eliminada por ${req.usuario.nombre}.`);
    res.json({ ok: true });
  }));

  return router;
}