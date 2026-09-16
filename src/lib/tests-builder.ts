import { createAdminClient } from "@/lib/supabase/admin";
import { isSchemaError } from "@/lib/schema";
import { ApiError } from "@/lib/types";

export async function createEphemeralTest(opts: {
  title: string;
  type: "practice" | "pyq" | "mock";
  subjectId?: string | null;
  chapterId?: string | null;
  classLevel?: string | null;
  quizTier?: string | null;
  questionIds: string[];
  durationSec?: number;
  negativeMarking?: number;
  marksPerCorrect?: number;
  examPattern?: string | null;
  isNamedQuiz?: boolean;
}) {
  if (!opts.questionIds.length) {
    throw new ApiError(400, "empty_test", "No questions matched your filters");
  }
  const admin = createAdminClient();
  const duration =
    opts.durationSec ?? Math.min(Math.max(opts.questionIds.length * 120, 600), 10800);

  const full = {
    title: opts.title,
    type: opts.type,
    subject_id: opts.subjectId ?? null,
    chapter_id: opts.chapterId ?? null,
    class_level: opts.classLevel ?? null,
    quiz_tier: opts.quizTier ?? null,
    exam_pattern: opts.examPattern ?? null,
    question_ids: opts.questionIds,
    duration_sec: duration,
    negative_marking: opts.negativeMarking ?? 1,
    marks_per_correct: opts.marksPerCorrect ?? 4,
    total_marks: (opts.marksPerCorrect ?? 4) * opts.questionIds.length,
    is_published: true,
    is_fst: false,
    is_named_quiz: opts.isNamedQuiz ?? false,
  };
  const base = {
    title: opts.title,
    type: opts.type,
    subject_id: opts.subjectId ?? null,
    question_ids: opts.questionIds,
    duration_sec: duration,
    negative_marking: opts.negativeMarking ?? 1,
    marks_per_correct: opts.marksPerCorrect ?? 4,
    is_published: true,
  };
  let { data, error } = await admin.from("tests").insert(full).select("*").single();
  if (error && isSchemaError(error)) {
    ({ data, error } = await admin.from("tests").insert(base).select("*").single());
  }
  if (error) throw error;
  return data;
}

export async function pickQuestions(filters: {
  subjectId?: string;
  chapterId?: string;
  classLevel?: string;
  practiceTier?: string;
  exam?: string;
  format?: string[];
  limit: number;
  difficultyMix?: { easy: number; medium: number; hard: number };
}) {
  const admin = createAdminClient();
  const run = async (withExtras: boolean) => {
    let q = admin
      .from("questions")
      .select("id, difficulty, exam")
      .limit(Math.max(filters.limit * 4, 50));
    if (filters.subjectId) q = q.eq("subject_id", filters.subjectId);
    if (filters.chapterId) q = q.eq("chapter_id", filters.chapterId);
    if (withExtras && filters.classLevel) q = q.eq("class_level", filters.classLevel);
    if (withExtras && filters.practiceTier) q = q.eq("practice_tier", filters.practiceTier);
    if (filters.exam) q = q.eq("exam", filters.exam);
    if (withExtras && filters.format?.length) q = q.in("format", filters.format);
    return q;
  };

  let { data, error } = await run(true);
  if (error && isSchemaError(error)) {
    ({ data, error } = await run(false));
  }
  if (error) throw error;
  const rows = data ?? [];
  if (!rows.length) return [] as string[];

  if (!filters.difficultyMix) {
    return shuffle(rows.map((r) => r.id)).slice(0, filters.limit);
  }

  const easyN = Math.round(filters.limit * filters.difficultyMix.easy);
  const medN = Math.round(filters.limit * filters.difficultyMix.medium);
  const hardN = filters.limit - easyN - medN;
  const byDiff = {
    easy: shuffle(rows.filter((r) => r.difficulty === "easy").map((r) => r.id)),
    medium: shuffle(rows.filter((r) => r.difficulty === "medium").map((r) => r.id)),
    hard: shuffle(rows.filter((r) => r.difficulty === "hard").map((r) => r.id)),
  };
  const picked = [
    ...byDiff.easy.slice(0, easyN),
    ...byDiff.medium.slice(0, medN),
    ...byDiff.hard.slice(0, hardN),
  ];
  if (picked.length < filters.limit) {
    const rest = shuffle(rows.map((r) => r.id).filter((id) => !picked.includes(id)));
    picked.push(...rest.slice(0, filters.limit - picked.length));
  }
  return picked.slice(0, filters.limit);
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
