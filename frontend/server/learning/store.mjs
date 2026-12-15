import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { nextStage } from "./catalog.mjs";

export class LearningConflict extends Error {}

export function openLearningStore(filename) {
  if (filename !== ":memory:") mkdirSync(dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS learners (
      id TEXT PRIMARY KEY
    );
    CREATE TABLE IF NOT EXISTS attempts (
      id INTEGER PRIMARY KEY,
      learner_id TEXT NOT NULL REFERENCES learners(id),
      lesson_id TEXT NOT NULL,
      request_id TEXT NOT NULL,
      question_id TEXT NOT NULL,
      derivative REAL NOT NULL,
      next_x REAL NOT NULL,
      correct INTEGER NOT NULL,
      step TEXT,
      hint TEXT NOT NULL,
      stage_after TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (learner_id, lesson_id, request_id)
    );
    CREATE INDEX IF NOT EXISTS attempts_progress ON attempts(learner_id, lesson_id, id DESC);
    CREATE TABLE IF NOT EXISTS notes (
      attempt_id INTEGER PRIMARY KEY REFERENCES attempts(id),
      correction_id INTEGER NOT NULL REFERENCES attempts(id),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  const addLearner = db.prepare("INSERT INTO learners(id) VALUES (?)");
  const existingLearner = db.prepare("SELECT 1 FROM learners WHERE id = ?");
  const lastAttempt = db.prepare(
    "SELECT stage_after FROM attempts WHERE learner_id = ? AND lesson_id = ? ORDER BY id DESC LIMIT 1",
  );
  const previousRequest = db.prepare(
    "SELECT * FROM attempts WHERE learner_id = ? AND lesson_id = ? AND request_id = ?",
  );
  const insertAttempt = db.prepare(`
    INSERT INTO attempts (learner_id, lesson_id, request_id, question_id, derivative, next_x, correct, step, hint, stage_after)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *
  `);
  const recent = db.prepare(`
    SELECT a.*, n.attempt_id IS NOT NULL AS archived,
      EXISTS (SELECT 1 FROM attempts AS c
        WHERE c.learner_id = a.learner_id AND c.lesson_id = a.lesson_id AND c.id > a.id AND c.correct = 1) AS corrected
    FROM attempts AS a LEFT JOIN notes AS n ON a.id = n.attempt_id
    WHERE a.learner_id = ? AND a.lesson_id = ? ORDER BY a.id DESC LIMIT 20
  `);
  const archived = db.prepare(`
    SELECT a.*, c.question_id AS correction_question, c.derivative AS correction_derivative, c.next_x AS correction_next_x
    FROM notes AS n JOIN attempts AS a ON a.id = n.attempt_id JOIN attempts AS c ON c.id = n.correction_id
    WHERE a.learner_id = ? AND a.lesson_id = ? ORDER BY a.id DESC
  `);
  const canArchive = db.prepare(`
    SELECT c.id FROM attempts AS a JOIN attempts AS c ON
      c.learner_id = a.learner_id AND c.lesson_id = a.lesson_id AND c.id > a.id AND c.correct = 1
    WHERE a.id = ? AND a.learner_id = ? AND a.lesson_id = ? AND a.correct = 0
    ORDER BY c.id LIMIT 1
  `);
  const archive = db.prepare("INSERT OR IGNORE INTO notes (attempt_id, correction_id) VALUES (?, ?)");

  function stage(learner, lesson) {
    return lastAttempt.get(learner, lesson.id)?.stage_after ?? "initial";
  }

  function snapshot(learner, lesson) {
    const current = stage(learner, lesson);
    return {
      lesson: { id: lesson.id, title: lesson.title, source: lesson.source },
      stage: current,
      status: lesson.states[current],
      question: lesson.questions[current] ?? null,
      attempts: recent.all(learner, lesson.id).map(attemptOutput),
      notes: archived.all(learner, lesson.id).map(attemptOutput),
    };
  }

  return {
    learnerExists: (id) => Boolean(existingLearner.get(id)),
    createLearner() {
      const id = randomBytes(32).toString("hex");
      addLearner.run(id);
      return id;
    },
    snapshot,
    submit(learner, lesson, answer) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const previous = previousRequest.get(learner, lesson.id, answer.requestId);
        let row = previous;
        if (previous) {
          if (previous.question_id !== answer.questionId || previous.derivative !== answer.derivative || previous.next_x !== answer.nextX) {
            throw new LearningConflict("此提交编号已用于另一份作答。");
          }
        } else {
          const current = stage(learner, lesson);
          const question = lesson.questions[current];
          if (!question || question.id !== answer.questionId) {
            throw new LearningConflict("练习已更新，请重新读取当前题目。");
          }
          const result = lesson.grade(question, answer);
          row = insertAttempt.get(
            learner, lesson.id, answer.requestId, question.id, answer.derivative, answer.nextX,
            Number(result.correct), result.step, result.hint, nextStage(current, result.correct),
          );
        }
        const state = snapshot(learner, lesson);
        db.exec("COMMIT");
        return { attempt: attemptOutput(row), ...state };
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    confirmNote(learner, lesson, id) {
      const correction = canArchive.get(id, learner, lesson.id);
      if (!correction) {
        throw new LearningConflict("完成后续订正练习后，可以归档这条错步。");
      }
      archive.run(id, correction.id);
      return snapshot(learner, lesson);
    },
    close: () => db.close(),
  };
}

function attemptOutput(row) {
  return {
    id: row.id,
    questionId: row.question_id,
    derivative: row.derivative,
    nextX: row.next_x,
    correct: Boolean(row.correct),
    step: row.step,
    hint: row.hint,
    createdAt: row.created_at,
    canArchive: !row.correct && Boolean(row.corrected) && !row.archived,
    ...(row.correction_question ? {
      correction: { questionId: row.correction_question, derivative: row.correction_derivative, nextX: row.correction_next_x },
    } : {}),
  };
}
