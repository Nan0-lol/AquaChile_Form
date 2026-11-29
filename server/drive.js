// =====================================================================
// INTEGRACIÓN CON GOOGLE DRIVE (v3)
// Crea una carpeta por postulante, sube sus documentos y lista el árbol.
// =====================================================================
import fs from 'node:fs';
import { google } from 'googleapis';

const SCOPES = ['https://www.googleapis.com/auth/drive'];

function crearClienteDrive() {
  if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REFRESH_TOKEN) {
    const oauth2 = new google.auth.OAuth2(
      process.env.GOOGLE_CLIENT_ID,
      process.env.GOOGLE_CLIENT_SECRET
    );
    oauth2.setCredentials({ refresh_token: process.env.GOOGLE_REFRESH_TOKEN });
    return google.drive({ version: 'v3', auth: oauth2 });
  }

  if (process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL && process.env.GOOGLE_PRIVATE_KEY) {
    const auth = new google.auth.JWT({
      email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
      key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, '\n'),
      scopes: SCOPES,
    });
    return google.drive({ version: 'v3', auth });
  }

  return null;
}

export function crearServicioDrive() {
  const drive = crearClienteDrive();
  const carpetaRaizId = process.env.GOOGLE_DRIVE_FOLDER_ID;

  /** Busca la carpeta del postulante; si no existe, la crea */
  async function obtenerOCrearCarpetaPostulante(nombrePostulante) {
    if (!drive || !carpetaRaizId) return null;

    const nombreLimpio = String(nombrePostulante || 'Sin nombre').trim();
    const nombreEscapado = nombreLimpio.replace(/'/g, "\\'");

    const busqueda = await drive.files.list({
      q: `mimeType='application/vnd.google-apps.folder' and name='${nombreEscapado}' and '${carpetaRaizId}' in parents and trashed=false`,
      fields: 'files(id, name, webViewLink)',
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });

    if (busqueda.data.files?.length > 0) {
      return busqueda.data.files[0];
    }

    const creada = await drive.files.create({
      requestBody: {
        name: nombreLimpio,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [carpetaRaizId],
      },
      fields: 'id, name, webViewLink',
      supportsAllDrives: true,
    });

    return creada.data;
  }

  /** Sube un documento desde carpetaArchivos hacia la carpeta del postulante */
  async function subirDocumentoPostulante({ nombrePostulante, rutaLocal, nombreArchivo, mimeType }) {
    if (!drive || !carpetaRaizId) return null;

    const carpeta = await obtenerOCrearCarpetaPostulante(nombrePostulante);
    const subido = await drive.files.create({
      requestBody: {
        name: nombreArchivo,
        parents: [carpeta.id],
      },
      media: {
        mimeType: mimeType || 'application/octet-stream',
        body: fs.createReadStream(rutaLocal),
      },
      fields: 'id, name, mimeType, size, createdTime, webViewLink, webContentLink',
      supportsAllDrives: true,
    });

    return { carpeta, archivo: subido.data };
  }

  /** Lista todas las carpetas de postulantes y los documentos que contienen */
  async function listarEstructuraDrive() {
    if (!drive || !carpetaRaizId) {
      return { conectado: false, carpetas: [] };
    }

    const resCarpetas = await drive.files.list({
      q: `mimeType='application/vnd.google-apps.folder' and '${carpetaRaizId}' in parents and trashed=false`,
      orderBy: 'createdTime desc',
      fields: 'files(id, name, createdTime, webViewLink)',
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });

    const carpetas = resCarpetas.data.files || [];

    const resultado = await Promise.all(
      carpetas.map(async (carpeta) => {
        const resArchivos = await drive.files.list({
          q: `'${carpeta.id}' in parents and trashed=false`,
          orderBy: 'createdTime desc',
          fields: 'files(id, name, mimeType, size, createdTime, webViewLink, webContentLink)',
          supportsAllDrives: true,
          includeItemsFromAllDrives: true,
        });

        return {
          id: carpeta.id,
          nombre: carpeta.name,
          creadoEn: carpeta.createdTime,
          url: carpeta.webViewLink,
          documentos: resArchivos.data.files || [],
        };
      })
    );

    return { conectado: true, carpetas: resultado };
  }

  return {
    obtenerOCrearCarpetaPostulante,
    subirDocumentoPostulante,
    listarEstructuraDrive,
  };
}