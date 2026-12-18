import test from 'node:test'
import assert from 'node:assert/strict'
import { answeredCount, calculateScore, createInitialAnswers, getQuestionStatus } from '../src/utils/examLogic.js'

const questions = [{ answer: 0 }, { answer: 2 }, { answer: 1 }, { answer: 3 }]

test('creates an empty answer sheet for the full test', () => {
  assert.deepEqual(createInitialAnswers(4), [null, null, null, null])
})

test('counts only selected answers', () => {
  assert.equal(answeredCount([0, null, 1, null]), 2)
})

test('calculates a score out of 100', () => {
  assert.deepEqual(calculateScore([0, 0, 1, null], questions), { correct: 2, total: 4, score: 50 })
})

test('reports answer status only from the submitted answer sheet', () => {
  assert.equal(getQuestionStatus([0, null, 0, 3], questions, 0), 'correct')
  assert.equal(getQuestionStatus([0, null, 0, 3], questions, 1), 'unanswered')
  assert.equal(getQuestionStatus([0, null, 0, 3], questions, 2), 'wrong')
})
