export function createInitialAnswers(total) {
  return Array.from({ length: total }, () => null)
}

export function answeredCount(answers) {
  return answers.filter((answer) => answer !== null && answer !== undefined).length
}

export function calculateScore(answers, questions) {
  const correct = questions.reduce((count, question, index) => {
    return count + (answers[index] === question.answer ? 1 : 0)
  }, 0)
  return {
    correct,
    total: questions.length,
    score: Math.round((correct / questions.length) * 100),
  }
}

export function getQuestionStatus(answers, questions, index) {
  const selected = answers[index]
  if (selected === null || selected === undefined) return 'unanswered'
  return selected === questions[index].answer ? 'correct' : 'wrong'
}
