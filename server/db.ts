import mysql from 'mysql2/promise'
import type { ResultSetHeader, RowDataPacket } from 'mysql2'

const IDLE_TIMEOUT_MS = 240_000
const MIGRATION_VERSION = '001_online_results'

const MIGRATION_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    open_id VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    name VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
    email VARCHAR(320) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
    login_method VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_signed_in TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY users_open_id_unique (open_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS quiz_results (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_open_id VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    exam_index INT UNSIGNED NOT NULL,
    exam_title VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
    score TINYINT UNSIGNED NOT NULL,
    correct_answers TINYINT UNSIGNED NOT NULL,
    total_questions TINYINT UNSIGNED NOT NULL,
    answers_json JSON NOT NULL,
    completed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY quiz_results_user_date (user_open_id, completed_at),
    CONSTRAINT quiz_results_user_fk FOREIGN KEY (user_open_id) REFERENCES users(open_id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
]

type UserRow = RowDataPacket & {
  open_id: string
  name: string | null
  email: string | null
  login_method: string | null
}

type ResultRow = RowDataPacket & {
  id: number
  exam_index: number
  exam_title: string
  score: number
  correct_answers: number
  total_questions: number
  answers_json: string | unknown[]
  completed_at: Date | string
}

let pool: mysql.Pool | null = null
let migrationPromise: Promise<void> | null = null

export function getPool(): mysql.Pool {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not configured')
  if (!pool) {
    pool = mysql.createPool({
      uri: process.env.DATABASE_URL,
      connectionLimit: 10,
      maxIdle: 5,
      idleTimeout: IDLE_TIMEOUT_MS,
      enableKeepAlive: true,
    })
  }
  return pool
}

export async function migrate(): Promise<void> {
  if (migrationPromise) return migrationPromise
  migrationPromise = (async () => {
    const db = getPool()
    await db.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(128) NOT NULL PRIMARY KEY,
      applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB`)

    const [rows] = await db.query<RowDataPacket[]>('SELECT version FROM schema_migrations')
    const applied = new Set(rows.map((row) => String(row.version)))
    if (applied.has(MIGRATION_VERSION)) return

    const connection = await db.getConnection()
    try {
      await connection.beginTransaction()
      for (const statement of MIGRATION_STATEMENTS) await connection.query(statement)
      await connection.query('INSERT INTO schema_migrations (version) VALUES (?)', [MIGRATION_VERSION])
      await connection.commit()
    } catch (error) {
      await connection.rollback()
      throw error
    } finally {
      connection.release()
    }
  })()
  try {
    await migrationPromise
  } catch (error) {
    migrationPromise = null
    throw error
  }
}

export async function upsertUser(user: {
  openId: string
  name?: string | null
  email?: string | null
  loginMethod?: string | null
}): Promise<void> {
  const db = getPool()
  await db.execute(
    `INSERT INTO users (open_id, name, email, login_method, last_signed_in)
     VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
     ON DUPLICATE KEY UPDATE
       name = COALESCE(VALUES(name), name),
       email = COALESCE(VALUES(email), email),
       login_method = COALESCE(VALUES(login_method), login_method),
       last_signed_in = CURRENT_TIMESTAMP`,
    [user.openId, user.name ?? null, user.email ?? null, user.loginMethod ?? null],
  )
}

export async function findUser(openId: string): Promise<UserRow | null> {
  const db = getPool()
  const [rows] = await db.execute<UserRow[]>(
    'SELECT open_id, name, email, login_method FROM users WHERE open_id = ? LIMIT 1',
    [openId],
  )
  return rows[0] ?? null
}

export async function insertQuizResult(result: {
  userOpenId: string
  examIndex: number
  examTitle: string
  score: number
  correctAnswers: number
  totalQuestions: number
  answers: Array<number | null>
}): Promise<number> {
  const db = getPool()
  const [response] = await db.execute<ResultSetHeader>(
    `INSERT INTO quiz_results
      (user_open_id, exam_index, exam_title, score, correct_answers, total_questions, answers_json)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      result.userOpenId,
      result.examIndex,
      result.examTitle,
      result.score,
      result.correctAnswers,
      result.totalQuestions,
      JSON.stringify(result.answers),
    ],
  )
  return response.insertId
}

export async function listQuizResults(userOpenId: string, limit = 30): Promise<ResultRow[]> {
  const db = getPool()
  const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 100)
  const [rows] = await db.query<ResultRow[]>(
    `SELECT id, exam_index, exam_title, score, correct_answers, total_questions,
            answers_json, completed_at
       FROM quiz_results
      WHERE user_open_id = ?
      ORDER BY completed_at DESC, id DESC
      LIMIT ${safeLimit}`,
    [userOpenId],
  )
  return rows
}

export function normalizeAnswers(value: unknown): Array<number | null> | null {
  if (!Array.isArray(value) || value.length !== 50) return null
  if (!value.every((answer) => answer === null || (Number.isInteger(answer) && answer >= 0 && answer <= 3))) return null
  return value as Array<number | null>
}

export function parseStoredAnswers(value: ResultRow['answers_json']): Array<number | null> {
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value
    return normalizeAnswers(parsed) ?? Array.from({ length: 50 }, () => null)
  } catch {
    return Array.from({ length: 50 }, () => null)
  }
}
