// =====================================================================
// AGENTE DE IA CON GEMINI
// Asiste al equipo de Reclutamiento y Evaluaciones en:
//   1. Consultar tareas pendientes (postulaciones por revisar y solicitudes activas).
//   2. Pasar postulaciones web a Nueva Solicitud o autocompletar formularios.
//   3. Guardar solicitudes, cambiar etapas o registrar evaluaciones confirmadas.
//   4. Orientar sobre etapas, familias de cargo y criterios de evaluación.
// =====================================================================
import { GoogleGenAI, Type } from '@google/genai';
import {
  FAMILIAS_CARGO,
  UNIDADES,
  UBICACIONES_SUGERIDAS,
  ETAPAS,
  RESULTADOS,
  ORIGENES,
  AREAS_INTERES,
  esClave,
} from './modelos/catalogos.js';

const MAX_ITERACIONES_HERRAMIENTAS = 5;
const PAUSA_SATURACION_MS = 5 * 60 * 1000;

const MODELOS_RESPALDO = [
  process.env.GEMINI_MODEL || 'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
];

const DECLARACIONES_HERRAMIENTAS = [
  {
    name: 'consultar_pendientes',
    description:
      'Consulta las tareas pendientes del sistema: postulaciones públicas sin revisar y solicitudes de evaluación en curso según el rol del usuario.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        etapa: {
          type: Type.STRING,
          description: 'Opcional. Filtra solicitudes por etapa: recibida, agendada, realizada o informe_enviado.',
        },
        busqueda: {
          type: Type.STRING,
          description: 'Opcional. Nombre del candidato, correo o cargo a buscar.',
        },
      },
    },
  },
  {
    name: 'obtener_detalle_solicitud',
    description:
      'Obtiene el detalle completo de una solicitud de evaluación psicolaboral, su candidato, aspectos a indagar y estado de su informe.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        solicitudId: {
          type: Type.STRING,
          description: 'ID exacto de la solicitud (UUID) si se conoce.',
        },
        busqueda: {
          type: Type.STRING,
          description: 'Nombre o correo del candidato si no se tiene el ID.',
        },
      },
    },
  },
  {
    name: 'listar_evaluadores',
    description: 'Lista los profesionales evaluadores activos disponibles para asignar a una solicitud.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'pasar_postulacion_a_evaluacion',
    description:
      'Toma una postulación web pendiente y abre el formulario de Nueva Solicitud con los datos de contacto y CV del postulante ya cargados para completar el cargo.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        postulacionId: {
          type: Type.STRING,
          description: 'ID exacto de la postulación si se conoce.',
        },
        busqueda: {
          type: Type.STRING,
          description: 'Nombre o correo del postulante si no se tiene el ID.',
        },
      },
    },
  },
  {
    name: 'preparar_autocompletado_solicitud',
    description:
      'Prepara los campos validados para rellenar automáticamente el formulario de Nueva Solicitud en la pantalla del usuario (no guarda en base de datos todavía).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        candidatoNombre: { type: Type.STRING, description: 'Nombre completo del candidato.' },
        candidatoCorreo: { type: Type.STRING, description: 'Correo electrónico del candidato.' },
        candidatoTelefono: { type: Type.STRING, description: 'Teléfono del candidato.' },
        candidatoOrigen: { type: Type.STRING, description: 'interno o externo.' },
        familiaCargo: {
          type: Type.STRING,
          description:
            'Clave del catálogo: profesional_a, profesional_bc, tecnico_a, tecnico_bc, operario_calificado, supervisor_b o jefatura.',
        },
        nombreCargo: { type: Type.STRING, description: 'Nombre específico del cargo.' },
        ubicacion: { type: Type.STRING, description: 'Planta, oficina o centro (ej: Planta Calbuco, Oficina Central).' },
        unidad: {
          type: Type.STRING,
          description: 'Clave del catálogo: corporativo, industrial, produccion_am, produccion_ad u otros_produccion.',
        },
        ceco: { type: Type.STRING, description: 'Centro de costo (opcional).' },
        evaluadorId: { type: Type.STRING, description: 'ID del evaluador asignado (opcional).' },
        requiereReferencias: { type: Type.BOOLEAN, description: 'true si requiere chequeo de referencias.' },
        referido: { type: Type.BOOLEAN, description: 'true si es candidato referido.' },
        aspectosIndagar: { type: Type.STRING, description: 'Competencias o focos específicos a evaluar.' },
      },
      required: ['candidatoNombre', 'nombreCargo'],
    },
  },
  {
    name: 'crear_solicitud_confirmada',
    description:
      'Crea y guarda definitivamente una nueva solicitud de evaluación en la base de datos. Usar SOLO cuando el usuario ya revisó los datos y confirmó explícitamente que desea guardarla.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        candidatoNombre: { type: Type.STRING },
        candidatoCorreo: { type: Type.STRING },
        candidatoTelefono: { type: Type.STRING },
        candidatoOrigen: { type: Type.STRING, description: 'interno o externo' },
        familiaCargo: { type: Type.STRING },
        nombreCargo: { type: Type.STRING },
        ubicacion: { type: Type.STRING },
        unidad: { type: Type.STRING },
        ceco: { type: Type.STRING },
        evaluadorId: { type: Type.STRING },
        requiereReferencias: { type: Type.BOOLEAN },
        referido: { type: Type.BOOLEAN },
        aspectosIndagar: { type: Type.STRING },
      },
      required: [
        'candidatoNombre',
        'candidatoCorreo',
        'candidatoTelefono',
        'candidatoOrigen',
        'familiaCargo',
        'nombreCargo',
        'ubicacion',
        'unidad',
      ],
    },
  },
  {
    name: 'cambiar_etapa_solicitud',
    description:
      'Cambia la etapa de una solicitud de evaluación existente (recibida, agendada, realizada o informe_enviado) tras confirmación del usuario.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        solicitudId: { type: Type.STRING, description: 'ID de la solicitud si se conoce.' },
        busqueda: { type: Type.STRING, description: 'Nombre o correo del candidato si no se tiene el ID.' },
        etapa: {
          type: Type.STRING,
          description: 'Nueva etapa oficial: recibida, agendada, realizada o informe_enviado.',
        },
      },
      required: ['etapa'],
    },
  },
  {
    name: 'preparar_autocompletado_evaluacion',
    description:
      'Prepara los campos estructurados para rellenar la ficha de Evaluación Psicolaboral en pantalla antes de que el evaluador confirme su envío.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        solicitudId: { type: Type.STRING, description: 'ID de la solicitud que se está evaluando.' },
        fechaEntrevista: { type: Type.STRING, description: 'Fecha/hora ISO o YYYY-MM-DD de la entrevista.' },
        observaciones: { type: Type.STRING, description: 'Síntesis psicolaboral redactada en tono profesional.' },
        resultado: {
          type: Type.STRING,
          description: 'Clave oficial: recomendado, recomendado_obs o no_recomendado.',
        },
        enviarInforme: {
          type: Type.BOOLEAN,
          description: 'true si la evaluación queda cerrada para marcar etapa informe_enviado.',
        },
      },
      required: ['solicitudId'],
    },
  },
  {
    name: 'guardar_evaluacion_confirmada',
    description:
      'Guarda los datos de la evaluación psicolaboral en la base de datos y actualiza la etapa de la solicitud. Usar SOLO tras confirmación explícita del usuario.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        solicitudId: { type: Type.STRING },
        fechaEntrevista: { type: Type.STRING },
        observaciones: { type: Type.STRING },
        resultado: { type: Type.STRING, description: 'recomendado, recomendado_obs o no_recomendado' },
        enviarInforme: { type: Type.BOOLEAN },
      },
      required: ['solicitudId'],
    },
  },
];

function construirInstruccionesSistema(usuario) {
  return [
    'Eres el asistente interno de Gestión de Evaluaciones Psicolaborales de AquaChile.',
    `Usuario autenticado actual: ${usuario.nombre} (rol: ${usuario.rol}, id: ${usuario.id}).`,
    'Responde siempre en español de Chile, de forma directa, profesional y concisa.',
    '',
    'CATÁLOGOS OFICIALES DEL SISTEMA (usa siempre estas claves exactas en herramientas):',
    `- Orígenes: ${JSON.stringify(ORIGENES)}`,
    `- Familias de cargo: ${JSON.stringify(FAMILIAS_CARGO)}`,
    `- Unidades: ${JSON.stringify(UNIDADES)}`,
    `- Ubicaciones frecuentes: ${UBICACIONES_SUGERIDAS.join(', ')}`,
    `- Etapas del proceso: ${JSON.stringify(ETAPAS)}`,
    `- Resultados de evaluación: ${JSON.stringify(RESULTADOS)}`,
    `- Áreas postulación pública: ${JSON.stringify(AREAS_INTERES)}`,
    '',
    'REGLAS DE OPERACIÓN:',
    '1. Si el usuario pide pasar un postulante web a evaluación (o abrir su solicitud), usa "pasar_postulacion_a_evaluacion" para abrir el formulario con sus datos y CV precargados.',
    '2. Cuando te pidan rellenar un formulario con datos dictados o pegados, usa primero "preparar_autocompletado_solicitud" o "preparar_autocompletado_evaluacion" para volcar los valores en pantalla y pídele confirmación antes de guardar.',
    '3. Nunca ejecutes "crear_solicitud_confirmada", "guardar_evaluacion_confirmada" ni "cambiar_etapa_solicitud" sin confirmación explícita del usuario.',
    '4. Si el usuario tiene rol "evaluador", prioriza sus evaluaciones asignadas; si es "analista" o "admin", incluye también postulaciones públicas en estado "nueva" pendientes de revisión.',
    '5. Al redactar observaciones psicolaborales, mantén objetividad técnica, foco en competencias del cargo y coherencia con el resultado elegido.',
  ].join('\n');
}

export function crearServicioIA({ repo, correo }) {
  const apiKey = process.env.GOOGLE_GEMINI_API_KEY || process.env.GEMINI_API_KEY;
  const ai = apiKey ? new GoogleGenAI({ apiKey }) : null;
  const modelosSaturados = new Map();

  async function generarConRespaldo(paramsBase) {
    const ahora = Date.now();
    const disponibles = MODELOS_RESPALDO.filter((m) => {
      const hasta = modelosSaturados.get(m);
      return !hasta || ahora > hasta;
    });
    const listaIntentos = disponibles.length > 0 ? disponibles : MODELOS_RESPALDO;
    let ultimoError;

    for (const model of listaIntentos) {
      try {
        const res = await ai.models.generateContent({
          ...paramsBase,
          model,
        });
        modelosSaturados.delete(model);
        return res;
      } catch (err) {
        ultimoError = err;
        const estado = err?.status ?? err?.code;
        if (estado === 503 || estado === 429) {
          console.warn(`[IA] Modelo ${model} saturado (${estado}), pausando 5 min y probando respaldo…`);
          modelosSaturados.set(model, Date.now() + PAUSA_SATURACION_MS);
          continue;
        }
        throw err;
      }
    }

    throw ultimoError;
  }

  async function ejecutarHerramienta(nombre, args = {}, { usuario, accionesFrontend }) {
    switch (nombre) {
      case 'consultar_pendientes': {
        const filtrosSolicitudes = {};
        if (args.etapa && esClave(ETAPAS, args.etapa)) filtrosSolicitudes.etapa = args.etapa;
        if (args.busqueda) filtrosSolicitudes.q = String(args.busqueda).trim();
        if (usuario.rol === 'evaluador') filtrosSolicitudes.evaluadorId = usuario.id;

        const todasSolicitudes = await repo.solicitudes.listar(filtrosSolicitudes);
        const activas = args.etapa
          ? todasSolicitudes
          : todasSolicitudes.filter((s) => s.etapa !== 'informe_enviado');

        const postulacionesNuevas =
          usuario.rol === 'evaluador'
            ? []
            : await repo.postulaciones.listar({ estado: 'nueva', q: args.busqueda });

        return {
          rolConsultante: usuario.rol,
          totalPostulacionesPorRevisar: postulacionesNuevas.length,
          postulacionesPorRevisar: postulacionesNuevas.slice(0, 10).map((p) => ({
            id: p.id,
            nombre: p.nombre,
            correo: p.correo,
            telefono: p.telefono,
            area: AREAS_INTERES[p.area] || p.area,
            creadoEn: p.creadoEn ?? p.creado_en,
          })),
          totalSolicitudesActivas: activas.length,
          solicitudesActivas: activas.slice(0, 15).map((s) => ({
            id: s.id,
            candidato: s.candidato_nombre,
            cargo: s.nombre_cargo,
            familiaCargo: FAMILIAS_CARGO[s.familia_cargo] || s.familia_cargo,
            ubicacion: s.ubicacion,
            etapa: s.etapa,
            etapaTexto: ETAPAS[s.etapa] || s.etapa,
            evaluador: s.evaluador_nombre || 'Sin asignar',
            fechaSolicitud: s.fecha_solicitud,
            fechaEntrevista: s.fecha_entrevista || null,
          })),
        };
      }

      case 'obtener_detalle_solicitud': {
        let solicitud = args.solicitudId ? await repo.solicitudes.obtener(args.solicitudId) : null;
        if (!solicitud && args.busqueda) {
          const coincidencias = await repo.solicitudes.listar({ q: String(args.busqueda).trim() });
          solicitud = coincidencias[0] || null;
        }
        if (!solicitud) {
          return { ok: false, mensaje: 'No se encontró ninguna solicitud con ese criterio.' };
        }
        return {
          ok: true,
          solicitud: {
            id: solicitud.id,
            candidato: {
              nombre: solicitud.candidato_nombre,
              correo: solicitud.candidato_correo,
              telefono: solicitud.candidato_telefono,
              origen: solicitud.candidato_origen,
            },
            familiaCargo: solicitud.familia_cargo,
            familiaCargoTexto: FAMILIAS_CARGO[solicitud.familia_cargo] || solicitud.familia_cargo,
            nombreCargo: solicitud.nombre_cargo,
            ubicacion: solicitud.ubicacion,
            unidad: solicitud.unidad,
            unidadTexto: UNIDADES[solicitud.unidad] || solicitud.unidad,
            ceco: solicitud.ceco,
            etapa: solicitud.etapa,
            etapaTexto: ETAPAS[solicitud.etapa] || solicitud.etapa,
            evaluador: solicitud.evaluador_nombre || 'Sin asignar',
            aspectosIndagar: solicitud.aspectos_indagar,
            evaluacion: {
              fechaEntrevista: solicitud.fecha_entrevista || '',
              observaciones: solicitud.observaciones || '',
              resultado: solicitud.resultado || '',
              resultadoTexto: RESULTADOS[solicitud.resultado] || 'Pendiente',
              fechaInforme: solicitud.fecha_informe || null,
            },
          },
        };
      }

      case 'listar_evaluadores': {
        return {
          evaluadores: await repo.usuarios.listar({ rol: 'evaluador' }),
        };
      }

      case 'pasar_postulacion_a_evaluacion': {
        if (!['admin', 'analista'].includes(usuario.rol)) {
          return { ok: false, mensaje: 'Tu rol no tiene permisos para crear solicitudes desde postulaciones.' };
        }

        let postulacion =
          args.postulacionId && repo.postulaciones.obtener
            ? await repo.postulaciones.obtener(args.postulacionId)
            : null;

        if (!postulacion) {
          const lista = await repo.postulaciones.listar({
            q: args.busqueda ? String(args.busqueda).trim() : undefined,
          });
          postulacion = args.postulacionId
            ? lista.find((p) => p.id === args.postulacionId) || null
            : lista[0] || null;
        }

        if (!postulacion) {
          return { ok: false, mensaje: 'No se encontró ninguna postulación web con ese nombre o ID.' };
        }

        const postulacionNormalizada = {
          ...postulacion,
          id: postulacion.id,
          candidatoId: postulacion.candidatoId ?? postulacion.candidato_id ?? null,
          nombre: postulacion.nombre,
          correo: postulacion.correo,
          telefono: postulacion.telefono,
          area: postulacion.area,
          creadoEn: postulacion.creadoEn ?? postulacion.creado_en,
          cv: postulacion.cv ?? {
            nombre: postulacion.cv_nombre_original || postulacion.cv_nombre || 'CV_postulacion.pdf',
            bytes: postulacion.cv_bytes || 0,
          },
        };

        accionesFrontend.push({
          tipo: 'ABRIR_POSTULACION_SOLICITUD',
          postulacion: postulacionNormalizada,
        });

        return {
          ok: true,
          mensaje: `Abriendo el formulario de Nueva Solicitud con los datos y CV de ${postulacionNormalizada.nombre}. Solo falta completar origen, cargo y unidad.`,
        };
      }

      case 'preparar_autocompletado_solicitud': {
        const campos = {
          candidatoNombre: args.candidatoNombre || '',
          candidatoCorreo: args.candidatoCorreo || '',
          candidatoTelefono: args.candidatoTelefono || '',
          candidatoOrigen: esClave(ORIGENES, args.candidatoOrigen) ? args.candidatoOrigen : 'externo',
          familiaCargo: esClave(FAMILIAS_CARGO, args.familiaCargo) ? args.familiaCargo : '',
          nombreCargo: args.nombreCargo || '',
          ubicacion: args.ubicacion || '',
          unidad: esClave(UNIDADES, args.unidad) ? args.unidad : '',
          ceco: args.ceco || '',
          evaluadorId: args.evaluadorId || '',
          requiereReferencias: Boolean(args.requiereReferencias),
          referido: Boolean(args.referido),
          aspectosIndagar: args.aspectosIndagar || '',
        };

        accionesFrontend.push({
          tipo: 'RELLENAR_SOLICITUD',
          campos,
        });

        return {
          ok: true,
          mensaje: 'Campos preparados y enviados al formulario en pantalla.',
          camposPreparados: campos,
        };
      }

      case 'crear_solicitud_confirmada': {
        if (!['admin', 'analista'].includes(usuario.rol)) {
          return { ok: false, mensaje: 'Tu rol no tiene permisos para crear solicitudes de evaluación.' };
        }
        if (
          !esClave(ORIGENES, args.candidatoOrigen) ||
          !esClave(FAMILIAS_CARGO, args.familiaCargo) ||
          !esClave(UNIDADES, args.unidad)
        ) {
          return { ok: false, mensaje: 'Faltan claves válidas de origen, familia de cargo o unidad.' };
        }

        const solicitudId = await repo.transaccion(async () => {
          const correoLimpio = String(args.candidatoCorreo).trim().toLowerCase();
          const candidato = await repo.candidatos.buscarPorCorreo(correoLimpio);
          const candidatoId = candidato
            ? candidato.id
            : await repo.candidatos.crear({
                nombre: String(args.candidatoNombre).trim(),
                correo: correoLimpio,
                telefono: String(args.candidatoTelefono).trim(),
                origen: args.candidatoOrigen,
              });

          const idCreado = await repo.solicitudes.crear({
            candidatoId,
            analistaId: usuario.id,
            evaluadorId: args.evaluadorId || null,
            familiaCargo: args.familiaCargo,
            nombreCargo: String(args.nombreCargo).trim(),
            ubicacion: String(args.ubicacion).trim(),
            unidad: args.unidad,
            ceco: String(args.ceco || '').trim(),
            requiereReferencias: Boolean(args.requiereReferencias),
            referido: Boolean(args.referido),
            aspectosIndagar: String(args.aspectosIndagar || '').trim(),
          });

          await repo.historial.registrar(idCreado, usuario.id, 'creada', 'Solicitud creada mediante asistente IA');
          return idCreado;
        });

        const creada = await repo.solicitudes.obtener(solicitudId);
        if (correo && creada?.evaluador_correo) {
          correo
            .avisarNuevaSolicitud(
              {
                creadoEn: creada.fecha_solicitud,
                familiaCargo: creada.familia_cargo,
                nombreCargo: creada.nombre_cargo,
                ubicacion: creada.ubicacion,
                candidato: { nombre: creada.candidato_nombre },
                analista: { nombre: creada.analista_nombre },
                evaluador: { nombre: creada.evaluador_nombre },
              },
              creada.evaluador_correo
            )
            .catch(() => {});
        }

        accionesFrontend.push({
          tipo: 'SOLICITUD_GUARDADA',
          solicitudId,
        });

        return {
          ok: true,
          solicitudId,
          mensaje: `Solicitud creada correctamente para ${creada.candidato_nombre} (${creada.nombre_cargo}).`,
        };
      }

      case 'cambiar_etapa_solicitud': {
        if (!['admin', 'evaluador'].includes(usuario.rol)) {
          return { ok: false, mensaje: 'Tu rol no tiene permisos para cambiar la etapa de una solicitud.' };
        }
        if (!esClave(ETAPAS, args.etapa)) {
          return { ok: false, mensaje: 'La etapa indicada no es válida.' };
        }

        let solicitud = args.solicitudId ? await repo.solicitudes.obtener(args.solicitudId) : null;
        if (!solicitud && args.busqueda) {
          const coincidencias = await repo.solicitudes.listar({ q: String(args.busqueda).trim() });
          solicitud = coincidencias[0] || null;
        }
        if (!solicitud) {
          return { ok: false, mensaje: 'No se encontró la solicitud indicada.' };
        }

        await repo.transaccion(async () => {
          await repo.solicitudes.cambiarEtapa(solicitud.id, args.etapa);
          await repo.historial.registrar(
            solicitud.id,
            usuario.id,
            'cambio_etapa',
            `Etapa cambiada a «${ETAPAS[args.etapa]}» mediante asistente IA`
          );
        });

        accionesFrontend.push({
          tipo: 'EVALUACION_GUARDADA',
          solicitudId: solicitud.id,
        });

        return {
          ok: true,
          solicitudId: solicitud.id,
          mensaje: `La solicitud de ${solicitud.candidato_nombre} pasó a la etapa «${ETAPAS[args.etapa]}».`,
        };
      }

      case 'preparar_autocompletado_evaluacion': {
        const solicitud = await repo.solicitudes.obtener(args.solicitudId);
        if (!solicitud) {
          return { ok: false, mensaje: 'No existe una solicitud con ese ID.' };
        }
        const campos = {
          fechaEntrevista: args.fechaEntrevista || solicitud.fecha_entrevista || '',
          observaciones: args.observaciones || solicitud.observaciones || '',
          resultado: esClave(RESULTADOS, args.resultado) ? args.resultado : solicitud.resultado || '',
          enviarInforme: Boolean(args.enviarInforme),
        };

        accionesFrontend.push({
          tipo: 'RELLENAR_EVALUACION',
          solicitudId: solicitud.id,
          campos,
        });

        return {
          ok: true,
          mensaje: 'Ficha de evaluación preparada en pantalla para revisión.',
          camposPreparados: campos,
        };
      }

      case 'guardar_evaluacion_confirmada': {
        if (!['admin', 'evaluador'].includes(usuario.rol)) {
          return { ok: false, mensaje: 'Tu rol no tiene permisos para registrar evaluaciones.' };
        }
        const solicitud = await repo.solicitudes.obtener(args.solicitudId);
        if (!solicitud) {
          return { ok: false, mensaje: 'No se encontró la solicitud indicada.' };
        }
        if (usuario.rol === 'evaluador' && solicitud.evaluador_id && solicitud.evaluador_id !== usuario.id) {
          return { ok: false, mensaje: 'Esta solicitud está asignada a otro evaluador.' };
        }

        const datosEval = {};
        if (args.fechaEntrevista) datosEval.fechaEntrevista = args.fechaEntrevista;
        if (typeof args.observaciones === 'string') datosEval.observaciones = args.observaciones.trim();
        if (args.resultado && esClave(RESULTADOS, args.resultado)) datosEval.resultado = args.resultado;
        if (args.enviarInforme) datosEval.fechaInforme = new Date().toISOString();

        await repo.transaccion(async () => {
          if (Object.keys(datosEval).length > 0) {
            await repo.evaluaciones.guardar(solicitud.id, datosEval);
          }

          let nuevaEtapa = solicitud.etapa;
          if (args.enviarInforme) nuevaEtapa = 'informe_enviado';
          else if (datosEval.observaciones || datosEval.resultado) nuevaEtapa = 'realizada';
          else if (datosEval.fechaEntrevista && solicitud.etapa === 'recibida') nuevaEtapa = 'agendada';

          if (nuevaEtapa !== solicitud.etapa) {
            await repo.solicitudes.cambiarEtapa(solicitud.id, nuevaEtapa);
          }
          await repo.historial.registrar(
            solicitud.id,
            usuario.id,
            args.enviarInforme ? 'informe_enviado' : 'evaluacion_actualizada',
            'Actualizado mediante asistente IA'
          );
        });

        const actualizada = await repo.solicitudes.obtener(solicitud.id);
        if (args.enviarInforme && correo && actualizada?.analista_correo) {
          correo
            .avisarInformeEnviado(
              {
                nombreCargo: actualizada.nombre_cargo,
                candidato: { nombre: actualizada.candidato_nombre },
                analista: { nombre: actualizada.analista_nombre },
                evaluacion: { resultado: actualizada.resultado },
              },
              actualizada.analista_correo
            )
            .catch(() => {});
        }

        accionesFrontend.push({
          tipo: 'EVALUACION_GUARDADA',
          solicitudId: solicitud.id,
        });

        return {
          ok: true,
          etapaActual: actualizada.etapa,
          mensaje: args.enviarInforme
            ? 'Evaluación finalizada e informe marcado como enviado.'
            : 'Avance de la evaluación guardado correctamente.',
        };
      }

      default:
        return { ok: false, mensaje: `Herramienta desconocida: ${nombre}` };
    }
  }

  /**
   * Procesa un turno de conversación del usuario autenticado.
   * @param {object} params
   * @param {Array<{rol: 'user'|'model', texto: string}>} params.mensajes
   * @param {object} params.usuario  Usuario de la sesión activa (req.usuario)
   */
  async function responderChat({ mensajes = [], usuario }) {
    if (!ai) {
      throw new Error('Falta configurar GOOGLE_GEMINI_API_KEY en server/.env');
    }

    const limpios = mensajes
      .slice(-12)
      .filter((m) => m && typeof m.texto === 'string' && m.texto.trim())
      .map((m) => ({
        role: m.rol === 'model' ? 'model' : 'user',
        parts: [{ text: m.texto.trim() }],
      }));

    // Agrupa mensajes consecutivos del mismo rol por si un turno previo falló
    const contents = [];
    for (const item of limpios) {
      const anterior = contents[contents.length - 1];
      if (anterior && anterior.role === item.role) {
        anterior.parts[0].text += `\n\n${item.parts[0].text}`;
      } else {
        contents.push(item);
      }
    }

    if (contents.length === 0) {
      return { ok: false, mensaje: 'Escribe un mensaje para iniciar la consulta.' };
    }

    const accionesFrontend = [];
    const systemInstruction = construirInstruccionesSistema(usuario);

    for (let paso = 0; paso < MAX_ITERACIONES_HERRAMIENTAS; paso++) {
      const respuesta = await generarConRespaldo({
        contents,
        config: {
          systemInstruction,
          tools: [{ functionDeclarations: DECLARACIONES_HERRAMIENTAS }],
          temperature: 0.2,
        },
      });

      const llamadas = respuesta.functionCalls;
      if (!llamadas || llamadas.length === 0) {
        return {
          ok: true,
          respuesta: respuesta.text || 'Listo.',
          accionesFrontend,
        };
      }

      const contenidoModelo = respuesta.candidates?.[0]?.content;
      if (contenidoModelo) {
        contents.push(contenidoModelo);
      }

      const partesRespuesta = [];
      for (const llamada of llamadas) {
        let resultado;
        try {
          resultado = await ejecutarHerramienta(llamada.name, llamada.args, { usuario, accionesFrontend });
        } catch (err) {
          console.error(`[IA] Error ejecutando herramienta ${llamada.name}:`, err);
          resultado = {
            ok: false,
            mensaje: `No se pudo completar la acción (${err.message}). Pide al usuario los datos obligatorios faltantes.`,
          };
        }
        partesRespuesta.push({
          functionResponse: {
            id: llamada.id,
            name: llamada.name,
            response: resultado,
          },
        });
      }

      contents.push({
        role: 'user',
        parts: partesRespuesta,
      });
    }

    return {
      ok: true,
      respuesta: 'Procesé las consultas solicitadas. ¿En qué más te ayudo?',
      accionesFrontend,
    };
  }

  return { responderChat };
}