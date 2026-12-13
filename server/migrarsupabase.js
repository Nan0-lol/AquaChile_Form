import 'dotenv/config';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RUTA_SQLITE = path.join(__dirname, 'data', 'aquachile.db');

if (!process.env.DATABASE_URL) {
  console.error('Falta DATABASE_URL en server/.env');
  process.exit(1);
}

const sqlite = new DatabaseSync(RUTA_SQLITE, { readOnly: true });
const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

const TABLAS_ORDEN = [
  'usuarios',
  'candidatos',
  'solicitudes',
  'evaluaciones',
  'historial',
  'postulaciones',
];

async function migrar() {
  await client.connect();
  try {
    await client.query('BEGIN');

    for (const tabla of TABLAS_ORDEN) {
      const filas = sqlite.prepare(`SELECT * FROM ${tabla}`).all();
      if (!filas.length) {
        console.log(`[${tabla}] 0 registros en origen.`);
        continue;
      }

      const columnas = Object.keys(filas[0]);
      const colsSql = columnas.join(', ');
      const placeholders = columnas.map((_, i) => `$${i + 1}`).join(', ');
      const sql = `INSERT INTO ${tabla} (${colsSql}) VALUES (${placeholders}) ON CONFLICT (id) DO NOTHING`;

      for (const fila of filas) {
        const valores = columnas.map((col) => fila[col] ?? null);
        await client.query(sql, valores);
      }

      const { rows } = await client.query(`SELECT COUNT(*)::int AS total FROM ${tabla}`);
      if (rows[0].total < filas.length) {
        throw new Error(`Conteo inconsistente en ${tabla}: origen=${filas.length}, destino=${rows[0].total}`);
      }
      console.log(`[${tabla}] Migrados correctamente (${rows[0].total} registros en Supabase).`);
    }

    await client.query('COMMIT');
    console.log('\nMigración completada sin errores.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('\nError durante la migración. Se revirtieron todos los cambios:', err.message);
    process.exitCode = 1;
  } finally {
    sqlite.close();
    await client.end();
  }
}

migrar();