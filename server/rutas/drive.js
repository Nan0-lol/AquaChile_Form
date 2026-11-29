import { Router } from 'express';

export function rutasDrive({ auth, drive }) {
  const router = Router();

  // En tu proyecto el método de autenticación se llama auth.requerir.
  // Si es middleware directo (req, res, next) se pasa tal cual;
  // si es una fábrica auth.requerir(permiso?), se ejecuta para exigir solo sesión.
  const proteger = auth.requerir.length >= 2 ? auth.requerir : auth.requerir();

  router.get('/', proteger, async (_req, res, next) => {
    try {
      const datos = await drive.listarEstructuraDrive();
      res.json({ ok: true, ...datos });
    } catch (err) {
      next(err);
    }
  });

  return router;
}