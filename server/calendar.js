// =====================================================================
// INTEGRACIÓN CON GOOGLE CALENDAR (v3)
// Crea, actualiza y elimina eventos de entrevista psicolaboral.
// =====================================================================
import { google } from 'googleapis';

const SCOPES = ['https://www.googleapis.com/auth/calendar'];
const ZONA_HORARIA = 'America/Santiago';

function crearClienteCalendar() {
  if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REFRESH_TOKEN) {
    const oauth2 = new google.auth.OAuth2(
      process.env.GOOGLE_CLIENT_ID,
      process.env.GOOGLE_CLIENT_SECRET
    );
    oauth2.setCredentials({ refresh_token: process.env.GOOGLE_REFRESH_TOKEN });
    return google.calendar({ version: 'v3', auth: oauth2 });
  }

  if (process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL && process.env.GOOGLE_PRIVATE_KEY) {
    const auth = new google.auth.JWT({
      email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
      key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, '\n'),
      scopes: SCOPES,
    });
    return google.calendar({ version: 'v3', auth });
  }

  return null;
}

export function crearServicioCalendario() {
  const calendar = crearClienteCalendar();
  const calendarId = process.env.GOOGLE_CALENDAR_ID || 'primary';

  /** Busca si ya existe un evento en Google Calendar asociado a la solicitud */
  async function buscarEventoPorSolicitud(solicitudId) {
    if (!calendar || !solicitudId) return null;
    const res = await calendar.events.list({
      calendarId,
      privateExtendedProperty: `solicitudId=${solicitudId}`,
      maxResults: 1,
      singleEvents: true,
    });
    return res.data.items?.[0] || null;
  }

  /** Crea o actualiza la entrevista en Google Calendar */
  async function sincronizarEntrevista(solicitud, duracionMinutos = 45) {
    if (!calendar) {
      console.warn('[Calendar] No sincronizado: faltan credenciales de Google en server/.env');
      return null;
    }

    const fechaEntrevista =
      solicitud?.evaluacion?.fechaEntrevista ||
      solicitud?.fechaEntrevista ||
      solicitud?.fecha_entrevista;

    if (!fechaEntrevista) return null;

    const inicio = new Date(fechaEntrevista);
    if (Number.isNaN(inicio.getTime())) {
      console.warn('[Calendar] Fecha de entrevista inválida:', fechaEntrevista);
      return null;
    }

    const fin = new Date(inicio.getTime() + duracionMinutos * 60 * 1000);
    const candidatoNombre = solicitud.candidato?.nombre ?? solicitud.candidato_nombre ?? 'Candidato';
    const candidatoCorreo = solicitud.candidato?.correo ?? solicitud.candidato_correo ?? '';
    const candidatoTelefono = solicitud.candidato?.telefono ?? solicitud.candidato_telefono ?? '';
    const nombreCargo = solicitud.nombreCargo ?? solicitud.nombre_cargo ?? '';
    const evaluadorNombre = solicitud.evaluador?.nombre ?? solicitud.evaluador_nombre ?? 'Por asignar';
    const aspectosIndagar = solicitud.aspectosIndagar ?? solicitud.aspectos_indagar ?? '';

    const requestBody = {
      summary: `Entrevista psicolaboral: ${candidatoNombre} — ${nombreCargo}`,
      location: solicitud.ubicacion || 'Por confirmar',
      description: [
        `Candidato: ${candidatoNombre}`,
        candidatoCorreo ? `Correo: ${candidatoCorreo}` : null,
        candidatoTelefono ? `Teléfono: ${candidatoTelefono}` : null,
        `Cargo: ${nombreCargo}`,
        `Evaluador: ${evaluadorNombre}`,
        aspectosIndagar ? `\nAspectos a indagar:\n${aspectosIndagar}` : null,
      ]
        .filter(Boolean)
        .join('\n'),
      start: {
        dateTime: inicio.toISOString(),
        timeZone: ZONA_HORARIA,
      },
      end: {
        dateTime: fin.toISOString(),
        timeZone: ZONA_HORARIA,
      },
      extendedProperties: {
        private: {
          solicitudId: String(solicitud.id),
        },
      },
      reminders: {
        useDefault: false,
        overrides: [
          { method: 'popup', minutes: 30 },
          { method: 'email', minutes: 1440 },
        ],
      },
    };

    try {
      const existente = await buscarEventoPorSolicitud(solicitud.id);
      if (existente) {
        const res = await calendar.events.patch({
          calendarId,
          eventId: existente.id,
          requestBody,
        });
        console.log(`[Calendar] Evento actualizado para ${candidatoNombre}:`, res.data.htmlLink);
        return { id: res.data.id, htmlLink: res.data.htmlLink };
      }

      const res = await calendar.events.insert({
        calendarId,
        requestBody,
      });
      console.log(`[Calendar] Evento creado para ${candidatoNombre}:`, res.data.htmlLink);
      return { id: res.data.id, htmlLink: res.data.htmlLink };
    } catch (err) {
      console.error('[Calendar] Error sincronizando entrevista:', err?.response?.data || err?.message || err);
      return null;
    }
  }

  /** Elimina el evento del calendario si se borra la solicitud */
  async function eliminarEventoSolicitud(solicitudId) {
    if (!calendar || !solicitudId) return;
    try {
      const existente = await buscarEventoPorSolicitud(solicitudId);
      if (existente) {
        await calendar.events.delete({ calendarId, eventId: existente.id });
        console.log(`[Calendar] Evento eliminado (solicitud ${solicitudId})`);
      }
    } catch (err) {
      console.error('[Calendar] Error eliminando evento:', err?.response?.data || err?.message || err);
    }
  }

  return {
    conectado: Boolean(calendar),
    sincronizarEntrevista,
    eliminarEventoSolicitud,
  };
}