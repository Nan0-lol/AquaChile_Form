// Catálogos (familias de cargo, unidades, etapas…), usuarios para las listas
// desplegables e indicadores del dashboard.
import { Router } from 'express';
import { catalogos, esClave, ROLES } from '../modelos/catalogos.js';
import { permitir } from '../seguridad.js';
import { calcularIndicadores } from '../servicios/indicadores.js';
import { manejar } from './utilidades.js';

export function rutasCatalogos({ repo, auth }) {
  const router = Router();
  router.use(auth.requerir);

  router.get('/catalogos', (_req, res) => {
    res.json(catalogos());
  });

  router.get('/usuarios', manejar(async (req, res) => {
    const rol = esClave(ROLES, req.query.rol) ? req.query.rol : undefined;
    res.json(await repo.usuarios.listar({ rol }));
  }));

  router.get('/indicadores', permitir('indicadores:ver'), manejar(async (_req, res) => {
    res.json(await calcularIndicadores(repo));
  }));

  return router;
}