// =====================================================================
// AVISOS POR CORREO CON RESEND:
//   1. Nueva solicitud  → aviso al profesional evaluador asignado.
//   2. Informe enviado  → aviso al analista que pidió la evaluación.
//
// Requiere RESEND_API_KEY en server/.env (y opcionalmente MAIL_FROM).
// =====================================================================
import { Resend } from 'resend';
import { FAMILIAS_CARGO, RESULTADOS } from './modelos/catalogos.js';

export function escaparHtml(valor = '') {
  const amp = String.fromCharCode(38);
  return String(valor)
    .replace(/&/g, `${amp}amp;`)
    .replace(/</g, `${amp}lt;`)
    .replace(/>/g, `${amp}gt;`)
    .replace(/"/g, `${amp}quot;`)
    .replace(/'/g, `${amp}#39;`);
}

const primerNombre = (nombre = '') => String(nombre).trim().split(/\s+/)[0] || '';

const formatearFechaChile = (fecha) => {
  const d = fecha ? new Date(fecha) : new Date();
  return Number.isNaN(d.getTime())
    ? new Date().toLocaleString('es-CL', { timeZone: 'America/Santiago', dateStyle: 'long', timeStyle: 'short' })
    : d.toLocaleString('es-CL', { timeZone: 'America/Santiago', dateStyle: 'long', timeStyle: 'short' });
};

const plantilla = (titulo, parrafos, pie) => `<!doctype html>
<html lang="es">
  <body style="margin:0;padding:24px;background:#f0f4f8;font-family:Arial,Helvetica,sans-serif;color:#1e293b;">
    <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:10px;overflow:hidden;">
      <div style="background:#3e5463;color:#ffffff;padding:18px 24px;font-size:18px;font-weight:bold;">
        ${escaparHtml(titulo)}
      </div>
      <div style="padding:24px;font-size:15px;line-height:1.55;">
        ${parrafos.map((p) => `<p style="margin:0 0 14px;">${p}</p>`).join('\n        ')}
      </div>
      <div style="padding:12px 24px;background:#f8fafc;color:#64748b;font-size:12px;">
        ${escaparHtml(pie)}
      </div>
    </div>
  </body>
</html>`;

const PIE = 'Mensaje automático del Sistema de Evaluaciones Psicolaborales.';

/** Aviso al evaluador: llegó una solicitud nueva */
export function construirAvisoNuevaSolicitud(solicitud) {
  const evaluador = solicitud.evaluador?.nombre ?? '';
  const creador = solicitud.analista?.nombre ?? 'Usuario del sistema';
  const fechaCreacion = formatearFechaChile(solicitud.creadoEn || solicitud.fechaCreacion);
  const familia = FAMILIAS_CARGO[solicitud.familiaCargo] ?? solicitud.familiaCargo;
  const datos = `${solicitud.candidato.nombre} · ${solicitud.nombreCargo} (${familia}) · ${solicitud.ubicacion}`;

  const texto = [
    `Hola ${primerNombre(evaluador)},`,
    '',
    `Se ha creado una nueva solicitud de evaluación psicolaboral:`,
    `Creado por: ${creador}`,
    `Fecha de creación: ${fechaCreacion}`,
    `Detalle: ${datos}`,
    '',
    'Ingresa al sistema para revisar el CV y agendar la entrevista.',
    '',
    PIE,
  ].join('\n');

  const html = plantilla(
    'Nueva solicitud de evaluación',
    [
      `Hola ${escaparHtml(primerNombre(evaluador))},`,
      `Se ha registrado una nueva evaluación psicolaboral:`,
      `<strong>Creado por:</strong> ${escaparHtml(creador)}<br/>` +
        `<strong>Fecha de creación:</strong> ${escaparHtml(fechaCreacion)}<br/>` +
        `<strong>Detalle:</strong> ${escaparHtml(datos)}`,
      'Ingresa al sistema para revisar el CV y agendar la entrevista.',
    ],
    PIE
  );

  return { asunto: 'Nueva solicitud de evaluación psicolaboral', texto, html };
}

/** Aviso al analista: el informe está listo */
export function construirAvisoInformeEnviado(solicitud) {
  const resultado = RESULTADOS[solicitud.evaluacion?.resultado] ?? 'Sin resultado';
  const datos = `${solicitud.candidato.nombre} · ${solicitud.nombreCargo}`;

  const texto = [
    `Hola ${primerNombre(solicitud.analista.nombre)},`,
    '',
    `La evaluación psicolaboral de ${datos} está finalizada.`,
    `Resultado: ${resultado}.`,
    '',
    'Ingresa al sistema para ver el detalle.',
    '',
    PIE,
  ].join('\n');

  const html = plantilla(
    'Evaluación finalizada',
    [
      `Hola ${escaparHtml(primerNombre(solicitud.analista.nombre))},`,
      `La evaluación psicolaboral de <strong>${escaparHtml(datos)}</strong> está finalizada.`,
      `Resultado: <strong>${escaparHtml(resultado)}</strong>.`,
      'Ingresa al sistema para ver el detalle.',
    ],
    PIE
  );

  return { asunto: 'Evaluación psicolaboral finalizada', texto, html };
}

// --- Conexión con Resend ---
async function crearTransporteDesdeEntorno() {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.warn('Correo desactivado: falta definir RESEND_API_KEY en server/.env.');
    return null;
  }

  const resend = new Resend(apiKey);
  const desde = process.env.MAIL_FROM || 'Evaluaciones Psicolaborales <onboarding@resend.dev>';

  return {
    transporte: {
      sendMail: async ({ from, to, subject, text, html }) => {
        const { data, error } = await resend.emails.send({
          from,
          to: Array.isArray(to) ? to : [to],
          subject,
          text,
          html,
        });
        if (error) throw new Error(error.message || 'Error al enviar con Resend');
        return data;
      },
    },
    desde,
    vistaPrevia: null,
  };
}

/**
 * Servicio de correo. Un fallo al enviar NUNCA lanza error:
 * la operación ya quedó guardada y eso es lo importante.
 */
export function crearServicioCorreo({ obtenerTransporte = crearTransporteDesdeEntorno } = {}) {
  let guardado = null;
  const obtener = async () => {
    if (!guardado) guardado = await obtenerTransporte();
    return guardado;
  };

  const enviar = async (para, { asunto, texto, html }) => {
    if (!para) return { ok: false, motivo: 'sin-destinatario' };
    try {
      const conexion = await obtener();
      if (!conexion) return { ok: false, motivo: 'sin-transporte' };
      await conexion.transporte.sendMail({ from: conexion.desde, to: para, subject: asunto, text: texto, html });
      console.log(`Aviso enviado con Resend a ${para}.`);
      return { ok: true };
    } catch (err) {
      console.error('No se pudo enviar el aviso por correo:', err.message);
      return { ok: false, motivo: 'error' };
    }
  };

  return {
    avisarNuevaSolicitud: (solicitud, correoEvaluador) =>
      enviar(correoEvaluador, construirAvisoNuevaSolicitud(solicitud)),
    avisarInformeEnviado: (solicitud, correoAnalista) =>
      enviar(correoAnalista, construirAvisoInformeEnviado(solicitud)),
  };
}