import assert from 'node:assert/strict'
import test from 'node:test'
import { isValidResultPayload } from '../server/resultValidation.ts'

const answers = Array.from({ length: 50 }, (_, index) => index % 5 === 0 ? null : index % 4)
const valid = {
  examIndex: 0,
  examTitle: 'יסודות הבטיחות באתר',
  score: 76,
  correctAnswers: 38,
  totalQuestions: 50,
  answers,
}

test('accepts a complete 50-question result payload', () => {
  assert.equal(isValidResultPayload(valid), true)
})

test('rejects an answer array that could be used to corrupt stored results', () => {
  assert.equal(isValidResultPayload({ ...valid, answers: [0, 1] }), false)
  assert.equal(isValidResultPayload({ ...valid, answers: answers.map((answer, index) => index === 4 ? 9 : answer) }), false)
})

test('rejects impossible scores and exam indexes', () => {
  assert.equal(isValidResultPayload({ ...valid, score: 101 }), false)
  assert.equal(isValidResultPayload({ ...valid, correctAnswers: -1 }), false)
  assert.equal(isValidResultPayload({ ...valid, examIndex: 999 }), false)
})
