// Rutas PÚBLICAS (sin iniciar sesión). Es lo único del sistema que ve un postulante:
//   GET  /api/publico/opciones       → áreas de interés para el formulario
//   POST /api/publico/postulaciones  → enviar la postulación con el CV
// Solo reciben datos: nunca devuelven información de otras personas ni del proceso.
import { Router } from 'express';
import path from 'node:path';
import { opcionesPublicas } from '../modelos/catalogos.js';
import { validarArchivo } from '../validaciones.js';
import { recibirPostulacion } from '../servicios/postulaciones.js';
import { manejar, borrarArchivos } from './utilidades.js';
import { guardarEnCarpetaDePersona } from '../servicios/archivos.js';
import { notificarNuevaPostulacion } from '../correo.js';

export const MENSAJE_RECIBIDA = 'Recibimos tu postulación. Si tu perfil calza con la vacante, te contactaremos por correo.';

export function rutasPublicas({ repo, subida, carpetaArchivos, limitarPostulaciones, drive }) {
  const router = Router();

  router.get('/opciones', (_req, res) => {
    res.json(opcionesPublicas());
  });

  router.post(
    '/postulaciones',
    limitarPostulaciones,
    subida.single('cv'),
    manejar(async (req, res) => {
      const cv = req.file ?? null;
      const borrarCv = () => borrarArchivos(carpetaArchivos, cv ? [cv.filename] : []);
      try {
        if (cv) {
          // Solo PDF, y el contenido real debe serlo (no basta con la extensión)
          const extension = path.extname(cv.filename).toLowerCase();
          const error =
            extension === '.pdf' ? await validarArchivo(cv.path, extension) : 'El CV debe estar en formato PDF.';
          if (error) {
            await borrarCv();
            return res.status(400).json({ ok: false, mensaje: 'Revisa el archivo adjunto.', errores: { cv: error } });
          }
        }
        const body = req.body || {};
        // Bot (campo trampa lleno): se borra el archivo, pero se responde igual
        if (typeof body.sitioWeb === 'string' && body.sitioWeb.trim()) {
          await borrarCv();
          return res.status(201).json({ ok: true, mensaje: MENSAJE_RECIBIDA });
        }
        // El CV pasa a la carpeta de la persona: uploads/Nombre-Apellido-xxxxxx/CV-postulacion.pdf
        if (cv && typeof body.nombre === 'string' && body.nombre.trim()) {
          cv.filename = await guardarEnCarpetaDePersona(carpetaArchivos, cv.path, {
            nombre: body.nombre,
            correo: body.correo,
            tipo: 'CV-postulacion',
          });
        }
        await recibirPostulacion(repo, body, cv);

        // Respaldo automático en Google Drive (si Drive falla, la postulación local igual queda guardada)
        let resultadoDrive = null;
        if (drive && cv && typeof body.nombre === 'string' && body.nombre.trim()) {
          const rutaLocal = path.join(carpetaArchivos, cv.filename);
          try {
            resultadoDrive = await drive.subirDocumentoPostulante({
              nombrePostulante: body.nombre.trim(),
              rutaArchivo: rutaLocal,
              rutaLocal,
              nombreArchivo: cv.originalname || path.basename(cv.filename),
              mimeType: cv.mimetype || 'application/pdf',
            });
          } catch (driveErr) {
            console.error('[Drive] No se pudo respaldar el CV:', driveErr.message);
          }
        }

        // Notificación por correo vía Resend (si falla, no interrumpe la postulación)
        await notificarNuevaPostulacion({
          nombre: body.nombre,
          correo: body.correo,
          telefono: body.telefono,
          cargo: body.cargo,
          area: body.area || body.areaInteres,
          enlaceDrive:
            resultadoDrive?.archivo?.webViewLink ||
            resultadoDrive?.webViewLink ||
            resultadoDrive?.enlace ||
            resultadoDrive?.url ||
            '',
        });

        res.status(201).json({ ok: true, mensaje: MENSAJE_RECIBIDA });
      } catch (err) {
        await borrarCv(); // si no se guardó, no deja archivos huérfanos
        throw err;
      }
    })
  );

  return router;
}