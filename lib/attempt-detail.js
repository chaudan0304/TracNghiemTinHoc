/**
 * Builds question-by-question feedback for a single stored quiz attempt.
 */
export function buildAttemptReview(attempt, lesson) {
  const answers = Array.isArray(attempt?.answers) ? attempt.answers : [];
  if (!lesson || !Array.isArray(lesson.questions)) {
    return {
      attempt: {
        id: attempt.id,
        ...(attempt.school_id ? { schoolId: attempt.school_id } : {}),
        lessonId: attempt.lesson_id,
        lessonTitle: attempt.lesson_id,
        studentName: attempt.student_name,
        className: attempt.class_name,
        correctCount: Number(attempt.correct_count),
        totalQuestions: Number(attempt.total_questions),
        score: Number(attempt.score),
        timeTakenSeconds: attempt.time_taken_seconds ?? null,
        submittedAt: attempt.submitted_at
      },
      lessonMissing: true,
      items: []
    };
  }

  const items = lesson.questions.map((q, questionIndex) => {
    const raw = answers[questionIndex];
    const selectedIndex = Number.isInteger(raw) && raw >= 0 && raw < q.options.length ? raw : null;
    const isCorrect = selectedIndex !== null && selectedIndex === q.correctIndex;
    return {
      questionIndex,
      question: q.question,
      ...(q.imageUrl ? { imageUrl: q.imageUrl } : {}),
      options: q.options,
      correctIndex: q.correctIndex,
      selectedIndex,
      isCorrect,
      explanation: q.explanation || ''
    };
  });

  return {
    attempt: {
      id: attempt.id,
      ...(attempt.school_id ? { schoolId: attempt.school_id } : {}),
      lessonId: attempt.lesson_id,
      lessonTitle: lesson.lessonTitle || attempt.lesson_id,
      grade: lesson.grade ?? null,
      studentName: attempt.student_name,
      className: attempt.class_name,
      correctCount: Number(attempt.correct_count),
      totalQuestions: Number(attempt.total_questions),
      score: Number(attempt.score),
      timeTakenSeconds: attempt.time_taken_seconds ?? null,
      submittedAt: attempt.submitted_at
    },
    lessonMissing: false,
    items
  };
}
