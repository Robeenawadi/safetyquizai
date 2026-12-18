import { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { exams, type ExamQuestion } from './data/exams'
import { answeredCount, calculateScore, createInitialAnswers, getQuestionStatus } from './utils/examLogic.js'
import './styles.css'

type View = 'home' | 'exam' | 'results'
type ResultFilter = 'all' | 'wrong' | 'correct'
type Answer = number | null

type SavedSession = {
  examIndex: number
  answers: Answer[]
  currentIndex: number
}

const STORAGE_KEY = 'safetyquiz-active-session-v1'
const optionLetters = ['א', 'ב', 'ג', 'ד']
const examMeta = [
  { label: 'מבחן תרגול 01', title: 'יסודות הבטיחות באתר', description: 'עקרונות יסוד, אחריות מנהל העבודה וסביבת עבודה בטוחה.', tone: 'amber' },
  { label: 'מבחן תרגול 02', title: 'עבודה בגובה ובנייה', description: 'סולמות, פיגומים, הגנות נפילה ועבודות בנייה.', tone: 'blue' },
  { label: 'מבחן תרגול 03', title: 'עגורנים, הרמה וניהול סיכונים', description: 'מכונות הרמה, ציוד, בדיקות וניהול סיכונים באתר.', tone: 'green' },
  ...Array.from({ length: 8 }, (_, index) => ({
    label: `מבחן תרגול ${String(index + 4).padStart(2, '0')}`,
    title: `מאגר משרד העבודה ${index + 4}`,
    description: '50 שאלות נוספות מתוך המאגר המצורף, לפי פרקי הבטיחות המקוריים.',
    tone: ['amber', 'blue', 'green'][index % 3],
  })),
]

function readSavedSession(): SavedSession | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as SavedSession
    if (!Array.isArray(parsed.answers) || !exams[parsed.examIndex]) return null
    return parsed
  } catch {
    return null
  }
}

function App() {
  const [view, setView] = useState<View>('home')
  const [activeExamIndex, setActiveExamIndex] = useState(0)
  const [answers, setAnswers] = useState<Answer[]>(() => createInitialAnswers(50))
  const [currentIndex, setCurrentIndex] = useState(0)
  const [submittedAnswers, setSubmittedAnswers] = useState<Answer[] | null>(null)
  const [reviewMode, setReviewMode] = useState(false)
  const [submitOpen, setSubmitOpen] = useState(false)
  const [resultFilter, setResultFilter] = useState<ResultFilter>('all')
  const [savedSession, setSavedSession] = useState<SavedSession | null>(() => readSavedSession())

  const activeExam = exams[activeExamIndex]
  const currentQuestion = activeExam[currentIndex]
  const answered = answeredCount(answers)
  const progress = Math.round((answered / activeExam.length) * 100)

  useEffect(() => {
    if (view !== 'exam') return
    const session: SavedSession = { examIndex: activeExamIndex, answers, currentIndex }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session))
    setSavedSession(session)
  }, [activeExamIndex, answers, currentIndex, view])

  const startExam = (index: number) => {
    setActiveExamIndex(index)
    setAnswers(createInitialAnswers(exams[index].length))
    setCurrentIndex(0)
    setSubmittedAnswers(null)
    setReviewMode(false)
    setSubmitOpen(false)
    setView('exam')
  }

  const resumeExam = () => {
    if (!savedSession || !exams[savedSession.examIndex]) return
    setActiveExamIndex(savedSession.examIndex)
    setAnswers(savedSession.answers.length === 50 ? savedSession.answers : createInitialAnswers(50))
    setCurrentIndex(Math.min(savedSession.currentIndex || 0, 49))
    setReviewMode(false)
    setView('exam')
  }

  const chooseAnswer = (optionIndex: number) => {
    if (reviewMode) return
    setAnswers((previous) => previous.map((answer, index) => index === currentIndex ? optionIndex : answer))
  }

  const openQuestion = (index: number) => {
    setCurrentIndex(index)
    if (reviewMode) setReviewMode(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const submitExam = () => {
    setSubmittedAnswers([...answers])
    window.localStorage.removeItem(STORAGE_KEY)
    setSavedSession(null)
    setSubmitOpen(false)
    setResultFilter('all')
    setView('results')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const returnHome = () => {
    setView('home')
    setReviewMode(false)
    setSubmitOpen(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  if (view === 'results' && submittedAnswers) {
    return <ResultsScreen exam={activeExam} examIndex={activeExamIndex} answers={submittedAnswers} onHome={returnHome} onOpenQuestion={(index) => { setCurrentIndex(index); setView('exam'); setReviewMode(false) }} resultFilter={resultFilter} setResultFilter={setResultFilter} />
  }

  if (view === 'exam') {
    return (
      <ExamScreen
        exam={activeExam}
        examIndex={activeExamIndex}
        question={currentQuestion}
        currentIndex={currentIndex}
        answers={answers}
        answered={answered}
        progress={progress}
        reviewMode={reviewMode}
        submitOpen={submitOpen}
        onAnswer={chooseAnswer}
        onOpenQuestion={openQuestion}
        onPrevious={() => setCurrentIndex((index) => Math.max(0, index - 1))}
        onNext={() => setCurrentIndex((index) => Math.min(activeExam.length - 1, index + 1))}
        onReview={() => setReviewMode(true)}
        onCloseReview={() => setReviewMode(false)}
        onRequestSubmit={() => setSubmitOpen(true)}
        onCancelSubmit={() => setSubmitOpen(false)}
        onConfirmSubmit={submitExam}
        onHome={returnHome}
      />
    )
  }

  return <HomeScreen savedSession={savedSession} onStart={startExam} onResume={resumeExam} />
}

function BrandMark() {
  return <div className="brand-mark" aria-hidden="true"><span>50</span></div>
}

function Header({ onHome, compact = false }: { onHome?: () => void; compact?: boolean }) {
  return (
    <header className={`topbar ${compact ? 'topbar-compact' : ''}`}>
      <button className="brand" onClick={onHome} aria-label="חזרה למסך הבית">
        <BrandMark />
        <span className="brand-copy"><strong>תרגול בטיחות</strong><small>למנהל עבודה</small></span>
      </button>
      <div className="header-note"><span className="status-dot" /> תרגול אישי · ללא הרשמה</div>
    </header>
  )
}

function HomeScreen({ savedSession, onStart, onResume }: { savedSession: SavedSession | null; onStart: (index: number) => void; onResume: () => void }) {
  return (
    <div className="app-shell home-shell">
      <Header />
      <main className="home-main">
        <section className="hero-section">
          <div className="hero-copy">
            <p className="eyebrow"><span className="eyebrow-line" /> הכנה ממוקדת למבחן הבטיחות</p>
            <h1>{exams.length} ערכות.<br /><em>{exams.length * 50} שאלות.</em><br />תרגול אחד שמתקדם איתך.</h1>
            <p className="hero-description">תרגול דיגיטלי בעברית למנהל עבודה בבנייה — בחר מבחן, ענה בקצב שלך וקבל מפתח תשובות עם הסברים בסיום.</p>
            <div className="hero-actions">
              <a className="text-link" href="#exam-list">בחירת מבחן <span>←</span></a>
              <span className="hero-divider" />
              <span className="hero-meta">50 שאלות בכל מבחן</span>
            </div>
          </div>
          <div className="hero-panel" aria-label="סיכום התרגול">
            <div className="panel-topline"><span>תרגול דיגיטלי</span><span>2026</span></div>
            <div className="panel-number">{String(exams.length).padStart(2, '0')}</div>
            <div className="panel-title">מבחני תרגול<br /><strong>בטיחות בבנייה</strong></div>
            <div className="panel-rule" />
            <div className="panel-foot"><span>{exams.length * 50} שאלות ייחודיות</span><span>01—{String(exams.length).padStart(2, '0')}</span></div>
          </div>
        </section>

        {savedSession && (
          <section className="resume-banner" aria-label="המשך מבחן שמור">
            <div className="resume-icon">↗</div>
            <div className="resume-copy"><strong>יש לך מבחן בהמתנה</strong><span>{examMeta[savedSession.examIndex].title} · {answeredCount(savedSession.answers)} מתוך 50 שאלות נענו</span></div>
            <button className="button button-dark" onClick={onResume}>המשך מאותה נקודה</button>
          </section>
        )}

        <section className="exam-list-section" id="exam-list">
          <div className="section-heading"><div><p className="eyebrow"><span className="eyebrow-line" /> בחר את נקודת הפתיחה</p><h2>מבחני התרגול</h2></div><span className="section-count">{exams.length} ערכות · {exams.length * 50} שאלות</span></div>
          <div className="exam-cards">
            {examMeta.map((meta, index) => (
              <article className={`exam-card exam-card-${meta.tone}`} key={meta.label}>
                <div className="exam-card-head"><span className="card-index">0{index + 1}</span><span className="card-arrow">↗</span></div>
                <div className="card-content"><p className="card-label">{meta.label}</p><h3>{meta.title}</h3><p>{meta.description}</p></div>
                <div className="card-bottom"><span>50 שאלות</span><button onClick={() => onStart(index)}>התחל מבחן <span>←</span></button></div>
              </article>
            ))}
          </div>
        </section>

        <section className="how-section"><div className="how-intro"><p className="eyebrow"><span className="eyebrow-line" /> פשוט להתחיל</p><h2>איך זה עובד?</h2></div><div className="how-steps"><div><b>01</b><strong>בחר מבחן</strong><span>{exams.length} ערכות, 50 שאלות בכל אחת.</span></div><div><b>02</b><strong>ענה וקבל תיקון</strong><span>התשובה הנכונה וההסבר מופיעים מיד.</span></div><div><b>03</b><strong>למד מהתוצאה</strong><span>סקור, הגש וקבל ציון מלא בסיום.</span></div></div></section>
      </main>
      <footer className="site-footer"><span>תרגול בטיחות למנהל עבודה</span><span>מקור השאלות וההסברים מצוין במסך התוצאות</span></footer>
    </div>
  )
}

type ExamScreenProps = {
  exam: ExamQuestion[]
  examIndex: number
  question: ExamQuestion
  currentIndex: number
  answers: Answer[]
  answered: number
  progress: number
  reviewMode: boolean
  submitOpen: boolean
  onAnswer: (index: number) => void
  onOpenQuestion: (index: number) => void
  onPrevious: () => void
  onNext: () => void
  onReview: () => void
  onCloseReview: () => void
  onRequestSubmit: () => void
  onCancelSubmit: () => void
  onConfirmSubmit: () => void
  onHome: () => void
}

function ExamScreen({ exam, examIndex, question, currentIndex, answers, answered, progress, reviewMode, submitOpen, onAnswer, onOpenQuestion, onPrevious, onNext, onReview, onCloseReview, onRequestSubmit, onCancelSubmit, onConfirmSubmit, onHome }: ExamScreenProps) {
  const unanswered = exam.length - answered
  return (
    <div className="app-shell exam-shell">
      <Header onHome={onHome} compact />
      <main className="exam-main">
        <div className="exam-heading"><div><p className="eyebrow"><span className="eyebrow-line" /> מבחן תרגול 0{examIndex + 1}</p><h1>{examMeta[examIndex].title}</h1></div><button className="back-home" onClick={onHome}>יציאה למסך הבית <span>↗</span></button></div>
        <section className="progress-block" aria-label="התקדמות במבחן"><div className="progress-meta"><span><strong>{answered}</strong> מתוך {exam.length} נענו</span><span>{progress}% הושלם</span></div><div className="progress-track"><span style={{ width: `${progress}%` }} /></div></section>
        <nav className="question-strip" aria-label="ניווט בין שאלות">{exam.map((_, index) => <button key={index} className={`${answers[index] !== null ? 'is-answered' : ''} ${index === currentIndex && !reviewMode ? 'is-current' : ''}`} onClick={() => onOpenQuestion(index)} aria-label={`שאלה ${index + 1}${answers[index] !== null ? ', נענתה' : ', לא נענתה'}`}>{index + 1}</button>)}</nav>

        {reviewMode ? (
          <ReviewPanel exam={exam} answers={answers} unanswered={unanswered} onOpenQuestion={onOpenQuestion} onCloseReview={onCloseReview} onRequestSubmit={onRequestSubmit} />
        ) : (
          <section className="question-layout">
            <div className="question-main-card">
              <div className="question-kicker"><span>שאלה {String(currentIndex + 1).padStart(2, '0')}</span><span className="question-tag">בחירה אחת</span></div>
              <h2>{question.stem}</h2>
              <div className="options-list">{question.options.map((option, index) => <button key={option} className={`option-button ${answers[currentIndex] === index ? 'selected' : ''}`} onClick={() => onAnswer(index)}><span className="option-letter">{optionLetters[index]}</span><span className="option-text">{option}</span><span className="option-check">✓</span></button>)}</div>
              {answers[currentIndex] !== null && <InstantFeedback question={question} selected={answers[currentIndex] as number} />}
              <div className="question-navigation"><button className="nav-button secondary" onClick={onPrevious} disabled={currentIndex === 0}>→ הקודם</button><span>{currentIndex + 1} / {exam.length}</span>{currentIndex === exam.length - 1 ? <button className="nav-button primary" onClick={onReview}>סקירה והגשה <span>←</span></button> : <button className="nav-button primary" onClick={onNext}>השאלה הבאה <span>←</span></button>}</div>
            </div>
            <aside className="exam-aside"><div className="aside-card"><span className="aside-number">{String(currentIndex + 1).padStart(2, '0')}</span><div><strong>השאלה שלך</strong><span>בחר תשובה אחת כדי לקבל תיקון והסבר מיד במקום.</span></div></div><div className="aside-note"><span className="note-mark">i</span><span>אפשר לשנות תשובה בכל שלב. המשוב יתעדכן מיד.</span></div></aside>
          </section>
        )}
      </main>
      {submitOpen && <SubmitDialog unanswered={unanswered} onCancel={onCancelSubmit} onConfirm={onConfirmSubmit} />}
    </div>
  )
}

function InstantFeedback({ question, selected }: { question: ExamQuestion; selected: number }) {
  const correct = selected === question.answer
  return <div className={`instant-feedback ${correct ? 'is-correct' : 'is-wrong'}`} role="status"><div className="feedback-heading"><span className="feedback-icon">{correct ? '✓' : '!'}</span><strong>{correct ? 'נכון — כל הכבוד' : 'לא הפעם — הנה התיקון'}</strong><span className="feedback-label">משוב מיידי</span></div><p>{correct ? 'התשובה שבחרת נכונה.' : <>התשובה הנכונה היא <b>{optionLetters[question.answer]}. {question.options[question.answer]}</b></>}</p><div className="feedback-explanation"><strong>הסבר:</strong> {question.explanation}</div></div>
}

function ReviewPanel({ exam, answers, unanswered, onOpenQuestion, onCloseReview, onRequestSubmit }: { exam: ExamQuestion[]; answers: Answer[]; unanswered: number; onOpenQuestion: (index: number) => void; onCloseReview: () => void; onRequestSubmit: () => void }) {
  return <section className="review-layout"><div className="review-card"><div className="review-card-heading"><div><p className="eyebrow"><span className="eyebrow-line" /> רגע לפני ההגשה</p><h2>סקירת תשובות</h2></div><span className={`review-status ${unanswered ? 'warning' : 'ready'}`}>{unanswered ? `${unanswered} שאלות ממתינות` : 'כל השאלות נענו'}</span></div><p className="review-intro">לחץ על מספר שאלה כדי לחזור אליה ולתקן את התשובה. אפשר להגיש גם אם נשארו שאלות ללא מענה.</p><div className="review-grid">{exam.map((_, index) => <button key={index} className={answers[index] !== null ? 'review-answered' : 'review-empty'} onClick={() => onOpenQuestion(index)}><span>{String(index + 1).padStart(2, '0')}</span><small>{answers[index] !== null ? 'נענתה' : 'ריקה'}</small></button>)}</div><div className="review-actions"><button className="button button-outline" onClick={onCloseReview}>חזרה לשאלה האחרונה</button><button className="button button-primary" onClick={onRequestSubmit}>הגשת המבחן <span>←</span></button></div></div></section>
}

function SubmitDialog({ unanswered, onCancel, onConfirm }: { unanswered: number; onCancel: () => void; onConfirm: () => void }) {
  return <div className="dialog-backdrop" role="presentation"><div className="submit-dialog" role="dialog" aria-modal="true" aria-labelledby="submit-title"><div className="dialog-mark">!</div><p className="eyebrow"><span className="eyebrow-line" /> אישור הגשה</p><h2 id="submit-title">להגיש את המבחן עכשיו?</h2><p>{unanswered ? `נותרו ${unanswered} שאלות ללא מענה. שאלות אלה ייחשבו כתשובה שגויה.` : 'כל 50 השאלות נענו. לאחר ההגשה יוצגו הציון וההסברים.'}</p><div className="dialog-actions"><button className="button button-outline" onClick={onCancel}>חזרה לסקירה</button><button className="button button-primary" onClick={onConfirm}>כן, להגיש</button></div></div></div>
}

type ResultsScreenProps = { exam: ExamQuestion[]; examIndex: number; answers: Answer[]; onHome: () => void; onOpenQuestion: (index: number) => void; resultFilter: ResultFilter; setResultFilter: (filter: ResultFilter) => void }

function ResultsScreen({ exam, examIndex, answers, onHome, onOpenQuestion, resultFilter, setResultFilter }: ResultsScreenProps) {
  const result = useMemo(() => calculateScore(answers, exam), [answers, exam])
  const filteredQuestions = exam.map((question, index) => ({ question, index })).filter(({ index }) => resultFilter === 'all' || getQuestionStatus(answers, exam, index) === resultFilter)
  const scoreMessage = result.score >= 80 ? 'מעולה, יש לך בסיס חזק.' : result.score >= 60 ? 'בסיס טוב — עוד סבב אחד וישתפר.' : 'זה בדיוק הזמן לחזור להסברים ולתרגל שוב.'
  return <div className="app-shell results-shell"><Header onHome={onHome} compact /><main className="results-main"><div className="results-heading"><div><p className="eyebrow"><span className="eyebrow-line" /> המבחן הושלם</p><h1>התוצאה שלך</h1><p>{examMeta[examIndex].title} · {scoreMessage}</p></div><button className="back-home" onClick={onHome}>בחירת מבחן חדש <span>↗</span></button></div><section className="score-overview"><div className="score-ring"><div><strong>{result.score}</strong><span>מתוך 100</span></div></div><div className="score-copy"><span className="result-badge">תוצאה סופית</span><h2>{result.correct} תשובות נכונות</h2><p>עברת על {result.total} שאלות. עכשיו אפשר לעבור על המפתח, להבין את ההיגיון ולחזור על כל נושא שדורש חיזוק.</p></div><div className="score-stats"><div><strong>{result.correct}</strong><span>נכונות</span></div><div><strong>{result.total - result.correct}</strong><span>לתיקון</span></div><div><strong>{result.total}</strong><span>סה״כ</span></div></div></section><section className="answer-key-section"><div className="section-heading results-section-heading"><div><p className="eyebrow"><span className="eyebrow-line" /> ללמוד מהתוצאה</p><h2>מפתח תשובות והסברים</h2></div><div className="filter-tabs" role="tablist"><button className={resultFilter === 'all' ? 'active' : ''} onClick={() => setResultFilter('all')}>הכול <span>{result.total}</span></button><button className={resultFilter === 'wrong' ? 'active' : ''} onClick={() => setResultFilter('wrong')}>לתיקון <span>{result.total - result.correct}</span></button><button className={resultFilter === 'correct' ? 'active' : ''} onClick={() => setResultFilter('correct')}>נכונות <span>{result.correct}</span></button></div></div><div className="results-list">{filteredQuestions.map(({ question, index }) => <ResultQuestion key={question.id} question={question} index={index} selected={answers[index]} onOpen={onOpenQuestion} />)}</div></section></main></div>
}

function ResultQuestion({ question, index, selected, onOpen }: { question: ExamQuestion; index: number; selected: Answer; onOpen: (index: number) => void }) {
  const status = selected === question.answer ? 'correct' : 'wrong'
  return <article className={`result-question ${status}`}><div className="result-question-head"><div><span className="result-number">שאלה {String(index + 1).padStart(2, '0')}</span><span className={`result-status ${status}`}>{status === 'correct' ? 'תשובה נכונה' : selected === null ? 'ללא מענה' : 'דורש תיקון'}</span></div><button className="result-jump" onClick={() => onOpen(index)}>לשאלה <span>↗</span></button></div><h3>{question.stem}</h3><div className="result-options">{question.options.map((option, optionIndex) => <div key={option} className={`result-option ${optionIndex === question.answer ? 'is-correct' : ''} ${optionIndex === selected ? 'is-selected' : ''}`}><span className="option-letter">{optionLetters[optionIndex]}</span><span>{option}</span>{optionIndex === question.answer && <b>נכון</b>}{optionIndex === selected && optionIndex !== question.answer && <b>נבחר</b>}</div>)}</div><div className="explanation-box"><div className="explanation-title"><span>הסבר קצר</span><span className="explanation-line" /></div><p>{question.explanation}</p><div className="source-row"><span><strong>מקור:</strong> {question.source}</span>{question.source_url && <a href={question.source_url} target="_blank" rel="noreferrer">פתיחת המקור ↗</a>}</div></div></article>
}

createRoot(document.getElementById('root')!).render(<App />)
