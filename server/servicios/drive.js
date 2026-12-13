import fs from 'node:fs';
import { google } from 'googleapis';

const SCOPES = ['https://www.googleapis.com/auth/drive'];

function escaparConsultaDrive(texto = '') {
  return String(texto).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function obtenerCarpetaRaizId() {
  return process.env.GOOGLE_DRIVE_FOLDER_ID?.trim() || '';
}

function crearAutenticacion() {
  // Opción 1: OAuth2 (funciona en Gmail personal y en Google Workspace)
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const refreshToken = process.env.GOOGLE_REFRESH_TOKEN?.trim();

  if (clientId && clientSecret && refreshToken) {
    const oauth2 = new google.auth.OAuth2(clientId, clientSecret);
    oauth2.setCredentials({ refresh_token: refreshToken });
    return oauth2;
  }

  // Opción 2: Cuenta de servicio (requiere Unidad Compartida en Google Workspace para subir archivos)
  const clientEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim();
  const privateKey = process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, '\n').trim();

  if (clientEmail && privateKey) {
    return new google.auth.JWT({
      email: clientEmail,
      key: privateKey,
      scopes: SCOPES,
    });
  }

  return null;
}

function obtenerClienteDrive() {
  const carpetaRaizId = obtenerCarpetaRaizId();
  const auth = crearAutenticacion();
  if (!carpetaRaizId || !auth) return null;

  return {
    carpetaRaizId,
    drive: google.drive({ version: 'v3', auth }),
  };
}

/**
 * Busca una carpeta por nombre dentro de la carpeta raíz; si no existe, la crea.
 */
async function buscarOCrearCarpeta(drive, nombreCarpeta, carpetaPadreId) {
  const nombreLimpio = nombreCarpeta.trim() || 'Sin nombre';
  const q = [
    `'${escaparConsultaDrive(carpetaPadreId)}' in parents`,
    `name = '${escaparConsultaDrive(nombreLimpio)}'`,
    `mimeType = 'application/vnd.google-apps.folder'`,
    'trashed = false',
  ].join(' and ');

  const existente = await drive.files.list({
    q,
    fields: 'files(id, name, webViewLink)',
    pageSize: 1,
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
  });

  if (existente.data.files?.length) {
    return existente.data.files[0];
  }

  const creada = await drive.files.create({
    requestBody: {
      name: nombreLimpio,
      mimeType: 'application/vnd.google-apps.folder',
      parents: [carpetaPadreId],
    },
    fields: 'id, name, webViewLink',
    supportsAllDrives: true,
  });

  return creada.data;
}

/**
 * Lista todas las carpetas de postulantes y los documentos dentro de cada una.
 * Formato compatible con src/pages/Drive.jsx y server/rutas/drive.js.
 */
export async function listarEstructuraDrive() {
  const cliente = obtenerClienteDrive();
  if (!cliente) {
    return { conectado: false, carpetas: [] };
  }

  const { drive, carpetaRaizId } = cliente;

  const resCarpetas = await drive.files.list({
    q: `'${escaparConsultaDrive(carpetaRaizId)}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
    orderBy: 'createdTime desc',
    pageSize: 100,
    fields: 'files(id, name, createdTime, webViewLink)',
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
  });

  const listaCarpetas = resCarpetas.data.files ?? [];

  const carpetas = await Promise.all(
    listaCarpetas.map(async (carpeta) => {
      const resDocs = await drive.files.list({
        q: `'${escaparConsultaDrive(carpeta.id)}' in parents and mimeType != 'application/vnd.google-apps.folder' and trashed = false`,
        orderBy: 'createdTime desc',
        pageSize: 100,
        fields: 'files(id, name, mimeType, size, createdTime, webViewLink, webContentLink)',
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
      });

      return {
        id: carpeta.id,
        nombre: carpeta.name,
        url: carpeta.webViewLink || `https://drive.google.com/drive/folders/${carpeta.id}`,
        creadoEn: carpeta.createdTime || null,
        documentos: resDocs.data.files ?? [],
      };
    })
  );

  return { conectado: true, carpetas };
}

/**
 * Crea (o reutiliza) la carpeta del postulante y sube el archivo allí.
 */
export async function subirDocumentoPostulante({
  nombrePostulante,
  rutaArchivo,
  rutaLocal,
  nombreArchivo,
  mimeType = 'application/pdf',
}) {
  const rutaFinal = rutaArchivo || rutaLocal;
  if (!rutaFinal) {
    throw new Error('No se recibió la ruta del archivo local para subir a Google Drive.');
  }

  const cliente = obtenerClienteDrive();
  if (!cliente) {
    console.warn('[Drive] Credenciales no configuradas; se omitió el respaldo en Google Drive.');
    return null;
  }

  const { drive, carpetaRaizId } = cliente;
  const carpeta = await buscarOCrearCarpeta(drive, nombrePostulante, carpetaRaizId);

  const archivo = await drive.files.create({
    requestBody: {
      name: nombreArchivo,
      parents: [carpeta.id],
    },
    media: {
      mimeType,
      body: fs.createReadStream(rutaFinal),
    },
    fields: 'id, name, webViewLink, webContentLink, createdTime, size, mimeType',
    supportsAllDrives: true,
  });

  return {
    carpetaId: carpeta.id,
    archivo: archivo.data,
  };
}

// Exportación agrupada para pasar directo a rutasDrive({ auth, drive })
export const servicioDrive = {
  listarEstructuraDrive,
  subirDocumentoPostulante,
};

export default servicioDrive;