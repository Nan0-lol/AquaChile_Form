// =====================================================================
// RUTA DEL ASISTENTE IA (protegida con sesión activa)
//   POST /api/asistente/mensaje
// =====================================================================
import { Router } from 'express';
import { crearLimitador } from '../seguridad.js';

export function rutasAsistente({ auth, ia }) {
  const router = Router();

  const limitarChat = crearLimitador({
    ventanaMs: 60 * 1000,
    maximo: 25,
    mensaje: 'Has enviado demasiados mensajes seguidos al asistente. Espera unos segundos.',
  });

  router.post('/mensaje', auth.requerir, limitarChat, async (req, res) => {
    try {
      const { mensajes, contextoPantalla } = req.body || {};

      if (!Array.isArray(mensajes) || mensajes.length === 0) {
        return res.status(400).json({ ok: false, mensaje: 'Debes enviar al menos un mensaje.' });
      }

      const resultado = await ia.responderChat({
        mensajes,
        usuario: req.usuario,
        contextoPantalla: contextoPantalla || null,
      });

      if (!resultado.ok) {
        return res.status(400).json(resultado);
      }

      return res.json(resultado);
    } catch (err) {
      console.error('[IA] Error al procesar mensaje:', err);
      return res.status(502).json({
        ok: false,
        mensaje: 'El asistente no pudo responder en este momento. Intenta nuevamente.',
      });
    }
  });

  router.detener = () => limitarChat.detener();
  return router;
}