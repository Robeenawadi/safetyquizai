import { exams } from '../src/data/exams.js'
import { normalizeAnswers } from './db.js'

export type ResultPayload = {
  examIndex: number
  examTitle: string
  score: number
  correctAnswers: number
  totalQuestions: number
  answers: Array<number | null>
}

export function isValidResultPayload(body: unknown): body is ResultPayload {
  if (!body || typeof body !== 'object') return false
  const value = body as Record<string, unknown>
  const answers = normalizeAnswers(value.answers)
  return (
    answers !== null &&
    Number.isInteger(value.examIndex) && Number(value.examIndex) >= 0 && Number(value.examIndex) < exams.length &&
    typeof value.examTitle === 'string' && value.examTitle.trim().length > 0 && value.examTitle.length <= 255 &&
    Number.isInteger(value.score) && Number(value.score) >= 0 && Number(value.score) <= 100 &&
    Number.isInteger(value.correctAnswers) && Number(value.correctAnswers) >= 0 && Number(value.correctAnswers) <= 50 &&
    Number(value.totalQuestions) === 50
  )
}
