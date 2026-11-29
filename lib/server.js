import { neon } from '@neondatabase/serverless';
import { createHash, timingSafeEqual } from 'node:crypto';
import { ensureSchools } from './schools.js';

const clients = new Map();
const ensuredTables = new WeakMap();

export function database() {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) throw new Error('DATABASE_NOT_CONFIGURED');
  let client = clients.get(url);
  if (!client) {
    client = neon(url);
    clients.set(url, client);
  }
  return client;
}

export async function ensureTableOnce(sql) {
  let pending = ensuredTables.get(sql);
  if (!pending) {
    pending = ensureTable(sql).catch(error => {
      ensuredTables.delete(sql);
      throw error;
    });
    ensuredTables.set(sql, pending);
  }
  return pending;
}

export async function ensureTable(sql) {
  await ensureSchools(sql);
  await sql`CREATE TABLE IF NOT EXISTS quiz_attempts (
    id uuid PRIMARY KEY,
    lesson_id text NOT NULL,
    student_name text NOT NULL,
    class_name text NOT NULL,
    answers jsonb NOT NULL,
    correct_count integer NOT NULL,
    total_questions integer NOT NULL,
    score numeric(5,2) NOT NULL,
    time_taken_seconds integer,
    academic_year text,
    submitted_at timestamptz NOT NULL DEFAULT now()
  )`;
  await sql`ALTER TABLE quiz_attempts
    ADD COLUMN IF NOT EXISTS time_taken_seconds integer,
    ADD COLUMN IF NOT EXISTS original_student_name text,
    ADD COLUMN IF NOT EXISTS original_class_name text,
    ADD COLUMN IF NOT EXISTS academic_year text,
    ADD COLUMN IF NOT EXISTS school_id text NOT NULL DEFAULT 'quynh-loc' REFERENCES quiz_schools(id)`;
  await sql`CREATE INDEX IF NOT EXISTS quiz_attempts_school_class ON quiz_attempts (school_id, class_name, lesson_id)`;
  await sql`CREATE INDEX IF NOT EXISTS quiz_attempts_lesson_time ON quiz_attempts (lesson_id, submitted_at DESC)`;
  await sql`CREATE INDEX IF NOT EXISTS quiz_attempts_school_lesson_time ON quiz_attempts (school_id, lesson_id, submitted_at DESC, id DESC)`;
  await sql`CREATE INDEX IF NOT EXISTS quiz_attempts_school_year_lesson ON quiz_attempts (school_id, academic_year, lesson_id, submitted_at DESC)`;
  await sql`CREATE TABLE IF NOT EXISTS teacher_login_limits (
    client_key text PRIMARY KEY,
    failures integer NOT NULL DEFAULT 0,
    window_start timestamptz NOT NULL DEFAULT now(),
    blocked_until timestamptz NOT NULL DEFAULT 'epoch'
  )`;
  await sql`CREATE TABLE IF NOT EXISTS submission_limits (
    client_key text PRIMARY KEY,
    attempts integer NOT NULL DEFAULT 0,
    window_start timestamptz NOT NULL DEFAULT now()
  )`;
}

export function grade(lesson, answers) {
  if (!Array.isArray(answers) || answers.length > lesson.questions.length) throw new Error('INVALID_ANSWERS');
  let correctCount = 0;
  for (let i = 0; i < lesson.questions.length; i++) {
    const answer = answers[i];
    if (answer !== null && answer !== undefined && (!Number.isInteger(answer) || answer < 0 || answer >= lesson.questions[i].options.length)) throw new Error('INVALID_ANSWERS');
    if (answer === lesson.questions[i].correctIndex) correctCount++;
  }
  return { correctCount, totalQuestions: lesson.questions.length, score: Number((correctCount * lesson.pointsPerQuestion).toFixed(2)) };
}

export function equalSecret(left, right) {
  if (!left || !right) return false;
  const a = Buffer.from(left); const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function loginClientKey(request, secret) {
  const headers = request.headers || {};
  const address = String(headers['x-vercel-forwarded-for'] || headers['x-forwarded-for'] || request.socket?.remoteAddress || 'unknown').split(',')[0].trim();
  return createHash('sha256').update(secret).update(':').update(address).digest('hex');
}

export function json(response, status, body) {
  response.setHeader('Cache-Control', 'no-store');
  response.status(status).json(body);
}
