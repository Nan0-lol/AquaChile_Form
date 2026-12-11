// Rutas de solicitudes de evaluación: crear (con CV), consultar, editar,
// avanzar de etapa, registrar la evaluación, descargar adjuntos y eliminar.
import { Router } from 'express';
import path from 'node:path';
import { permitir } from '../seguridad.js';
import { validarArchivo } from '../validaciones.js';
import { manejar, borrarArchivos, enviarAdjunto } from './utilidades.js';
import { guardarEnCarpetaDePersona, rutaDentro } from '../servicios/archivos.js';
import {
  listarSolicitudes,
  obtenerSolicitud,
  crearSolicitud,
  actualizarSolicitud,
  cambiarEtapa,
  guardarEvaluacion,
  eliminarSolicitud,
  archivoDeSolicitud,
} from '../servicios/solicitudes.js';
import { postulacionParaEvaluar } from '../servicios/postulaciones.js';
import { ErrorServicio } from '../servicios/errores.js';

export function rutasSolicitudes({ repo, auth, correo, drive, calendario, subida, carpetaArchivos, limitarEnvios }) {
  const router = Router();
  router.use(auth.requerir);

  const correoDe = (usuarioId) => (usuarioId ? repo.usuarios.obtener(usuarioId)?.correo : null);

  /** Busca la fecha de entrevista en cualquiera de los formatos posibles */
  const extraerFechaEntrevista = (solicitud, body = {}) => {
    const candidatos = [
      solicitud?.evaluacion?.fechaEntrevista,
      solicitud?.evaluacion?.fecha_entrevista,
      solicitud?.evaluacion?.fecha,
      solicitud?.fechaEntrevista,
      solicitud?.fecha_entrevista,
      body?.fechaEntrevista,
      body?.fecha_entrevista,
      body?.evaluacion?.fechaEntrevista,
      body?.evaluacion?.fecha_entrevista,
    ];

    for (const fuente of [solicitud?.evaluacion, solicitud, body]) {
      if (!fuente || typeof fuente !== 'object') continue;
      for (const [clave, valor] of Object.entries(fuente)) {
        if (/entrevista/i.test(clave) && /(fecha|hora|cita)/i.test(clave) && valor) {
          candidatos.push(valor);
        }
      }
    }

    return candidatos.find((v) => typeof v === 'string' && v.trim().length >= 8) || null;
  };

  const sincronizarSiCorresponde = async (solicitud, body, origen) => {
    if (!calendario || !solicitud) return;
    const fechaEntrevista = extraerFechaEntrevista(solicitud, body);
    if (!fechaEntrevista) {
      console.log(`[Calendar] (${origen}) Sin fecha detectada. Claves recibidas:`, Object.keys(body || {}));
      return;
    }
    await calendario.sincronizarEntrevista({
      ...solicitud,
      evaluacion: { ...(solicitud.evaluacion || {}), fechaEntrevista },
    });
  };

  router.get('/', permitir('solicitud:ver'), manejar((req, res) => {
    res.json(listarSolicitudes(repo, req.query));
  }));

  router.get('/:id', permitir('solicitud:ver'), manejar((req, res) => {
    res.json(obtenerSolicitud(repo, req.params.id));
  }));

  /** Nombre y correo de la persona evaluada (candidato ya registrado o nuevo) */
  const personaDe = (body) => {
    const id = typeof body.candidatoId === 'string' ? body.candidatoId.trim() : '';
    const registrado = id ? repo.candidatos.obtener(id) : null;
    if (registrado) return { nombre: registrado.nombre, correo: registrado.correo };
    return { nombre: body.nombre, correo: body.correo };
  };

  /**
   * Si la solicitud viene de una postulación y el analista no subió otro CV,
   * se usa una COPIA del CV de la postulación (así borrar una no borra la otra).
   */
  const copiarCvDePostulacion = async (postulacionId, persona) => {
    const fila = postulacionParaEvaluar(repo, postulacionId);
    const origen = rutaDentro(carpetaArchivos, fila.cv_archivo);
    try {
      const filename = await guardarEnCarpetaDePersona(carpetaArchivos, origen, { ...persona, tipo: 'CV', copiar: true });
      return { filename, originalname: fila.cv_nombre_original, size: fila.cv_bytes, copiado: true };
    } catch {
      throw new ErrorServicio(404, 'El CV de la postulación ya no existe en el servidor. Adjunta uno nuevo.', {
        errores: { cv: 'Adjunta el CV del candidato (PDF o DOCX).' },
      });
    }
  };

  // Formulario del analista: datos + CV (obligatorio) + descriptor del cargo (opcional)
  router.post(
    '/',
    permitir('solicitud:crear'),
    limitarEnvios,
    subida.fields([
      { name: 'cv', maxCount: 1 },
      { name: 'descriptor', maxCount: 1 },
    ]),
    manejar(async (req, res) => {
      let cv = req.files?.cv?.[0] ?? null;
      const descriptor = req.files?.descriptor?.[0] ?? null;
      const subidos = [cv, descriptor].filter(Boolean);
      const postulacionId = typeof req.body?.postulacionId === 'string' ? req.body.postulacionId.trim() : '';

      try {
        const errores = {};
        for (const [campo, archivo] of [['cv', cv], ['descriptor', descriptor]]) {
          if (!archivo) continue;
          const error = await validarArchivo(archivo.path, path.extname(archivo.filename).toLowerCase());
          if (error) errores[campo] = error;
        }
        if (Object.keys(errores).length) {
          await borrarArchivos(carpetaArchivos, subidos.map((a) => a.filename));
          return res.status(400).json({ ok: false, mensaje: 'Revisa los archivos adjuntos.', errores });
        }

        const persona = personaDe(req.body || {});
        if (typeof persona.nombre === 'string' && persona.nombre.trim()) {
          for (const [archivo, tipo] of [[cv, 'CV'], [descriptor, 'Descriptor-del-cargo']]) {
            if (archivo) archivo.filename = await guardarEnCarpetaDePersona(carpetaArchivos, archivo.path, { ...persona, tipo });
          }
          if (!cv && postulacionId) {
            cv = await copiarCvDePostulacion(postulacionId, persona);
            subidos.push(cv);
          }
        }

        const solicitud = crearSolicitud(repo, req.usuario, req.body || {}, { cv, descriptor });
        res.status(201).json(solicitud);

        if (solicitud.evaluador) correo.avisarNuevaSolicitud(solicitud, correoDe(solicitud.evaluador.id));
        await sincronizarSiCorresponde(solicitud, req.body, 'POST /');
      } catch (err) {
        await borrarArchivos(carpetaArchivos, subidos.map((a) => a.filename));
        throw err;
      }
    })
  );

  router.put('/:id', permitir('solicitud:editar'), manejar(async (req, res) => {
    const antes = obtenerSolicitud(repo, req.params.id);
    const solicitud = actualizarSolicitud(repo, req.usuario, req.params.id, req.body || {});
    res.json(solicitud);
    if (solicitud.evaluador && solicitud.evaluador.id !== antes.evaluador?.id) {
      correo.avisarNuevaSolicitud(solicitud, correoDe(solicitud.evaluador.id));
    }
    await sincronizarSiCorresponde(solicitud, req.body, 'PUT /:id');
  }));

  router.patch('/:id/etapa', permitir('solicitud:etapa'), manejar(async (req, res) => {
    const { solicitud, informeEnviado } = cambiarEtapa(repo, req.usuario, req.params.id, req.body?.etapa);
    res.json(solicitud);
    if (informeEnviado) correo.avisarInformeEnviado(solicitud, correoDe(solicitud.analista.id));
    await sincronizarSiCorresponde(solicitud, req.body, 'PATCH /:id/etapa');
  }));

  router.put('/:id/evaluacion', permitir('evaluacion:editar'), manejar(async (req, res) => {
    const solicitud = guardarEvaluacion(repo, req.usuario, req.params.id, req.body || {});
    res.json(solicitud);
    await sincronizarSiCorresponde(solicitud, req.body, 'PUT /:id/evaluacion');
  }));

  // Descargas protegidas: solo con sesión iniciada
  for (const tipo of ['cv', 'descriptor']) {
    router.get(`/:id/${tipo}`, permitir('solicitud:ver'), manejar((req, res) => {
      const { archivo, nombre } = archivoDeSolicitud(repo, req.params.id, tipo);
      enviarAdjunto(res, carpetaArchivos, archivo, nombre);
    }));
  }

  router.delete('/:id', permitir('solicitud:eliminar'), manejar(async (req, res) => {
    const { archivos } = eliminarSolicitud(repo, req.params.id);
    await borrarArchivos(carpetaArchivos, archivos);
    if (calendario) await calendario.eliminarEventoSolicitud(req.params.id);
    console.log(`Solicitud ${req.params.id} eliminada por ${req.usuario.nombre}.`);
    res.json({ ok: true });
  }));

  return router;
}