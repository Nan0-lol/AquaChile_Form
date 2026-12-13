import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rutaEnv = path.join(__dirname, '.env');
if (fs.existsSync(rutaEnv) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(rutaEnv);
}

const { Pool, types } = pg;

// Devuelve TIMESTAMPTZ (OID 1184) como string ISO para mantener compatibilidad con SQLite
types.setTypeParser(1184, (val) => (val ? new Date(val).toISOString() : null));

const SELECT_SOLICITUD = `
  SELECT s.*,
         c.nombre   AS candidato_nombre,
         c.correo   AS candidato_correo,
         c.telefono AS candidato_telefono,
         c.origen   AS candidato_origen,
         a.nombre   AS analista_nombre,
         a.correo   AS analista_correo,
         ev.nombre  AS evaluador_nombre,
         ev.correo  AS evaluador_correo,
         e.fecha_entrevista,
         e.observaciones,
         e.resultado,
         e.fecha_informe
    FROM solicitudes s
    JOIN candidatos c   ON c.id = s.candidato_id
    JOIN usuarios a     ON a.id = s.analista_id
    LEFT JOIN usuarios ev ON ev.id = s.evaluador_id
    LEFT JOIN evaluaciones e ON e.solicitud_id = s.id
`;

const ahoraIso = () => new Date().toISOString();
const nuevoId = () => crypto.randomUUID();
const bit = (valor) => (valor ? 1 : 0);

/**
 * Crea el repositorio conectado a Supabase (PostgreSQL).
 * @param {string} [connectionString] Por defecto usa process.env.DATABASE_URL
 */
export function crearRepositorio(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) {
    throw new Error('Falta la variable de entorno DATABASE_URL para conectar con Supabase.');
  }

  const pool = new Pool({
    connectionString,
    ssl: { rejectUnauthorized: false },
    max: 10,
    idleTimeoutMillis: 30000,
  });

  const contextoTx = new AsyncLocalStorage();

  // Usa el cliente de la transacción activa si existe; de lo contrario usa el pool
  const ejecutar = (sql, params = []) => {
    const cliente = contextoTx.getStore() || pool;
    return cliente.query(sql, params);
  };

  const uno = async (sql, params = []) => {
    const { rows } = await ejecutar(sql, params);
    return rows[0] ?? null;
  };

  const todos = async (sql, params = []) => {
    const { rows } = await ejecutar(sql, params);
    return rows;
  };

  // Ejecuta varias operaciones asíncronas dentro de una misma transacción SQL
  const transaccion = async (fn) => {
    const clienteExistente = contextoTx.getStore();
    if (clienteExistente) return fn();

    const cliente = await pool.connect();
    try {
      await cliente.query('BEGIN');
      const resultado = await contextoTx.run(cliente, fn);
      await cliente.query('COMMIT');
      return resultado;
    } catch (err) {
      await cliente.query('ROLLBACK');
      throw err;
    } finally {
      cliente.release();
    }
  };

  // -------------------------------------------------------------------
  // USUARIOS
  // -------------------------------------------------------------------
  const usuarios = {
    async crear({ usuario, nombre, correo = '', rol, passwordHash, passwordSal }) {
      const id = nuevoId();
      await ejecutar(
        `INSERT INTO usuarios (id, usuario, nombre, correo, rol, password_hash, password_sal, creado_en)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (usuario) DO NOTHING`,
        [id, usuario, nombre, correo, rol, passwordHash, passwordSal, ahoraIso()]
      );
      return id;
    },
    buscarPorUsuario(usuario) {
      return uno('SELECT * FROM usuarios WHERE usuario = $1 AND activo = 1', [usuario]);
    },
    obtener(id) {
      return uno('SELECT * FROM usuarios WHERE id = $1', [id]);
    },
    listar({ rol } = {}) {
      if (rol) {
        return todos(
          'SELECT id, usuario, nombre, correo, rol FROM usuarios WHERE activo = 1 AND rol = $1 ORDER BY nombre',
          [rol]
        );
      }
      return todos('SELECT id, usuario, nombre, correo, rol FROM usuarios WHERE activo = 1 ORDER BY nombre');
    },
    async contar() {
      const fila = await uno('SELECT COUNT(*)::int AS n FROM usuarios');
      return fila.n;
    },
  };

  // -------------------------------------------------------------------
  // CANDIDATOS
  // -------------------------------------------------------------------
  const candidatos = {
    async crear({ nombre, correo, telefono, origen }) {
      const id = nuevoId();
      await ejecutar(
        `INSERT INTO candidatos (id, nombre, correo, telefono, origen, creado_en)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, nombre, correo, telefono, origen, ahoraIso()]
      );
      return id;
    },
    async actualizar(id, campos) {
      const columnas = { nombre: 'nombre', correo: 'correo', telefono: 'telefono', origen: 'origen' };
      const sets = [];
      const valores = [];
      for (const [campo, columna] of Object.entries(columnas)) {
        if (Object.hasOwn(campos, campo)) {
          valores.push(campos[campo]);
          sets.push(`${columna} = $${valores.length}`);
        }
      }
      if (sets.length === 0) return Boolean(await candidatos.obtener(id));
      valores.push(ahoraIso());
      sets.push(`actualizado_en = $${valores.length}`);
      valores.push(id);
      const res = await ejecutar(`UPDATE candidatos SET ${sets.join(', ')} WHERE id = $${valores.length}`, valores);
      return res.rowCount > 0;
    },
    obtener(id) {
      return uno('SELECT * FROM candidatos WHERE id = $1', [id]);
    },
    buscarPorCorreo(correo) {
      return uno('SELECT * FROM candidatos WHERE correo = $1', [correo]);
    },
    listar({ q: busqueda } = {}) {
      const base = `
        SELECT c.*,
               COUNT(s.id)::int AS total_solicitudes,
               MAX(s.fecha_solicitud) AS ultima_solicitud
          FROM candidatos c
          LEFT JOIN solicitudes s ON s.candidato_id = c.id`;
      if (busqueda) {
        const patron = `%${busqueda.toLowerCase()}%`;
        return todos(
          `${base}
           WHERE lower(c.nombre) LIKE $1 OR lower(c.correo) LIKE $2
           GROUP BY c.id ORDER BY c.nombre`,
          [patron, patron]
        );
      }
      return todos(`${base} GROUP BY c.id ORDER BY c.nombre`);
    },
    archivos(id) {
      return todos('SELECT cv_archivo, descriptor_archivo FROM solicitudes WHERE candidato_id = $1', [id]);
    },
    async eliminar(id) {
      const res = await ejecutar('DELETE FROM candidatos WHERE id = $1', [id]);
      return res.rowCount > 0;
    },
    async contar() {
      const fila = await uno('SELECT COUNT(*)::int AS n FROM candidatos');
      return fila.n;
    },
  };

  // -------------------------------------------------------------------
  // SOLICITUDES
  // -------------------------------------------------------------------
  const COLUMNAS_SOLICITUD = {
    evaluadorId: 'evaluador_id',
    familiaCargo: 'familia_cargo',
    nombreCargo: 'nombre_cargo',
    ubicacion: 'ubicacion',
    unidad: 'unidad',
    ceco: 'ceco',
    requiereReferencias: 'requiere_referencias',
    referido: 'referido',
    aspectosIndagar: 'aspectos_indagar',
  };
  const BOOLEANAS = new Set(['requiereReferencias', 'referido']);

  const solicitudes = {
    async crear(s) {
      const id = s.id ?? nuevoId();
      await ejecutar(
        `INSERT INTO solicitudes (
           id, candidato_id, analista_id, evaluador_id, familia_cargo, nombre_cargo, ubicacion,
           unidad, ceco, requiere_referencias, referido, aspectos_indagar,
           cv_archivo, cv_nombre_original, cv_bytes, descriptor_archivo, descriptor_nombre_original,
           etapa, fecha_solicitud
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)`,
        [
          id,
          s.candidatoId,
          s.analistaId,
          s.evaluadorId ?? null,
          s.familiaCargo,
          s.nombreCargo,
          s.ubicacion,
          s.unidad,
          s.ceco ?? '',
          bit(s.requiereReferencias),
          bit(s.referido),
          s.aspectosIndagar ?? '',
          s.cvArchivo ?? null,
          s.cvNombreOriginal ?? null,
          s.cvBytes ?? null,
          s.descriptorArchivo ?? null,
          s.descriptorNombreOriginal ?? null,
          s.etapa ?? 'recibida',
          s.fechaSolicitud ?? ahoraIso(),
        ]
      );
      return id;
    },
    async actualizar(id, campos) {
      const sets = [];
      const valores = [];
      for (const [campo, columna] of Object.entries(COLUMNAS_SOLICITUD)) {
        if (Object.hasOwn(campos, campo)) {
          valores.push(BOOLEANAS.has(campo) ? bit(campos[campo]) : campos[campo]);
          sets.push(`${columna} = $${valores.length}`);
        }
      }
      if (sets.length === 0) return Boolean(await solicitudes.obtener(id));
      valores.push(ahoraIso());
      sets.push(`actualizado_en = $${valores.length}`);
      valores.push(id);
      const res = await ejecutar(`UPDATE solicitudes SET ${sets.join(', ')} WHERE id = $${valores.length}`, valores);
      return res.rowCount > 0;
    },
    async cambiarEtapa(id, etapa) {
      const res = await ejecutar('UPDATE solicitudes SET etapa = $1, actualizado_en = $2 WHERE id = $3', [
        etapa,
        ahoraIso(),
        id,
      ]);
      return res.rowCount > 0;
    },
    obtener(id) {
      return uno(`${SELECT_SOLICITUD} WHERE s.id = $1`, [id]);
    },
    listar(filtros = {}) {
      const condiciones = [];
      const valores = [];
      const filtro = (columnaSql, operador, valor) => {
        valores.push(valor);
        condiciones.push(`${columnaSql} ${operador} $${valores.length}`);
      };

      if (filtros.etapa) filtro('s.etapa', '=', filtros.etapa);
      if (filtros.familiaCargo) filtro('s.familia_cargo', '=', filtros.familiaCargo);
      if (filtros.evaluadorId) filtro('s.evaluador_id', '=', filtros.evaluadorId);
      if (filtros.candidatoId) filtro('s.candidato_id', '=', filtros.candidatoId);
      if (filtros.desde) filtro('s.fecha_solicitud', '>=', filtros.desde);
      if (filtros.hasta) filtro('s.fecha_solicitud', '<', `${filtros.hasta}T23:59:59.999Z`);
      if (filtros.q) {
        const patron = `%${String(filtros.q).toLowerCase()}%`;
        valores.push(patron);
        const idx = valores.length;
        condiciones.push(`(lower(c.nombre) LIKE $${idx} OR lower(s.nombre_cargo) LIKE $${idx} OR lower(c.correo) LIKE $${idx})`);
      }

      const where = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';
      return todos(`${SELECT_SOLICITUD} ${where} ORDER BY s.fecha_solicitud DESC`, valores);
    },
    async eliminar(id) {
      const res = await ejecutar('DELETE FROM solicitudes WHERE id = $1', [id]);
      return res.rowCount > 0;
    },
    async contar() {
      const fila = await uno('SELECT COUNT(*)::int AS n FROM solicitudes');
      return fila.n;
    },
  };

  // -------------------------------------------------------------------
  // EVALUACIONES
  // -------------------------------------------------------------------
  const COLUMNAS_EVALUACION = {
    fechaEntrevista: 'fecha_entrevista',
    observaciones: 'observaciones',
    resultado: 'resultado',
    fechaInforme: 'fecha_informe',
  };

  const evaluaciones = {
    obtenerPorSolicitud(solicitudId) {
      return uno('SELECT * FROM evaluaciones WHERE solicitud_id = $1', [solicitudId]);
    },
    async guardar(solicitudId, campos) {
      await ejecutar(
        `INSERT INTO evaluaciones (id, solicitud_id, actualizado_en)
         VALUES ($1, $2, $3)
         ON CONFLICT (solicitud_id) DO NOTHING`,
        [nuevoId(), solicitudId, ahoraIso()]
      );

      const sets = [];
      const valores = [];
      for (const [campo, columna] of Object.entries(COLUMNAS_EVALUACION)) {
        if (Object.hasOwn(campos, campo)) {
          valores.push(campos[campo]);
          sets.push(`${columna} = $${valores.length}`);
        }
      }
      if (sets.length) {
        valores.push(ahoraIso());
        sets.push(`actualizado_en = $${valores.length}`);
        valores.push(solicitudId);
        await ejecutar(`UPDATE evaluaciones SET ${sets.join(', ')} WHERE solicitud_id = $${valores.length}`, valores);
      }
      return evaluaciones.obtenerPorSolicitud(solicitudId);
    },
  };

  // -------------------------------------------------------------------
  // HISTORIAL
  // -------------------------------------------------------------------
  const historial = {
    async registrar(solicitudId, usuarioId, accion, detalle = '') {
      await ejecutar(
        `INSERT INTO historial (id, solicitud_id, usuario_id, accion, detalle, creado_en)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [nuevoId(), solicitudId, usuarioId ?? null, accion, detalle, ahoraIso()]
      );
    },
    listar(solicitudId) {
      return todos(
        `SELECT h.*, u.nombre AS usuario_nombre
           FROM historial h LEFT JOIN usuarios u ON u.id = h.usuario_id
          WHERE h.solicitud_id = $1
          ORDER BY h.creado_en DESC, h.seq DESC`,
        [solicitudId]
      );
    },
  };

  // -------------------------------------------------------------------
  // POSTULACIONES
  // -------------------------------------------------------------------
  const SELECT_POSTULACION = `
    SELECT p.*,
           r.nombre AS revisor_nombre,
           (SELECT c.id FROM candidatos c WHERE c.correo = p.correo LIMIT 1) AS candidato_id
      FROM postulaciones p
      LEFT JOIN usuarios r ON r.id = p.revisado_por`;

  const postulaciones = {
    async crear(p) {
      const id = nuevoId();
      await ejecutar(
        `INSERT INTO postulaciones (
           id, nombre, correo, telefono, area,
           cv_archivo, cv_nombre_original, cv_bytes, creado_en
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          id,
          p.nombre,
          p.correo,
          p.telefono,
          p.area,
          p.cvArchivo,
          p.cvNombreOriginal,
          p.cvBytes,
          p.creadoEn ?? ahoraIso(),
        ]
      );
      return id;
    },
    obtener(id) {
      return uno(`${SELECT_POSTULACION} WHERE p.id = $1`, [id]);
    },
    listar({ estado, q: busqueda } = {}) {
      const condiciones = [];
      const valores = [];
      if (estado) {
        valores.push(estado);
        condiciones.push(`p.estado = $${valores.length}`);
      }
      if (busqueda) {
        const patron = `%${busqueda.toLowerCase()}%`;
        valores.push(patron);
        const idx = valores.length;
        condiciones.push(`(lower(p.nombre) LIKE $${idx} OR lower(p.correo) LIKE $${idx})`);
      }
      const where = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';
      return todos(`${SELECT_POSTULACION} ${where} ORDER BY p.creado_en DESC`, valores);
    },
    async cambiarEstado(id, estado, usuarioId, solicitudId = null) {
      const res = await ejecutar(
        `UPDATE postulaciones
            SET estado = $1, solicitud_id = $2, revisado_por = $3, revisado_en = $4
          WHERE id = $5`,
        [estado, solicitudId, usuarioId ?? null, ahoraIso(), id]
      );
      return res.rowCount > 0;
    },
    async eliminar(id) {
      const res = await ejecutar('DELETE FROM postulaciones WHERE id = $1', [id]);
      return res.rowCount > 0;
    },
    async contar({ estado } = {}) {
      const fila = estado
        ? await uno('SELECT COUNT(*)::int AS n FROM postulaciones WHERE estado = $1', [estado])
        : await uno('SELECT COUNT(*)::int AS n FROM postulaciones');
      return fila.n;
    },
  };

  return {
    usuarios,
    candidatos,
    solicitudes,
    evaluaciones,
    historial,
    postulaciones,
    transaccion,
    cerrar() {
      return pool.end();
    },
  };
}