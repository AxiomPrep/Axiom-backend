export type UserRole = "student" | "teacher" | "admin" | "parent";
export type ExamTrack = "jee" | "neet" | "both";
export type PlanType = "trial" | "one_time" | "subscription";
export type SubscriptionStatus = "trial" | "active" | "expired" | "cancelled";
export type ResourceType = "batch" | "subject" | "content" | "feature";
export type ContentType = "video" | "note_pdf" | "original";
export type QuestionType = "mcq" | "numerical";
export type Difficulty = "easy" | "medium" | "hard";
export type ExamKind = "jee_main" | "jee_adv" | "neet" | "practice";
export type TestType = "practice" | "pyq" | "mock";
export type AttemptStatus = "in_progress" | "submitted";
export type ProctoringEventType =
  | "session_start"
  | "face_detected"
  | "face_missing"
  | "tab_switch"
  | "multiple_faces"
  | "audio_detected"
  | "snapshot_uploaded"
  | "session_end";
export type ProctoringSessionStatus = "active" | "flagged" | "cleared" | "ended";
export type ProctoringStatus = "clean" | "flagged";
export type RagDocumentStatus = "pending" | "indexed" | "failed";
export type RagSourceType = "content" | "question" | "admin_upload";

export interface Profile {
  id: string;
  role: UserRole;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  exam_track: ExamTrack;
  avatar_url: string | null;
  created_at: string;
}

export interface Plan {
  id: string;
  name: string;
  type: PlanType;
  price_paise: number;
  duration_days: number;
  razorpay_plan_id: string | null;
  features: Record<string, unknown>;
  is_active: boolean;
}

export interface Subscription {
  id: string;
  user_id: string;
  plan_id: string;
  status: SubscriptionStatus;
  starts_at: string;
  ends_at: string;
}

export interface Batch {
  id: string;
  title: string;
  exam_track: ExamTrack;
  description: string | null;
  price_paise: number;
  is_published: boolean;
  cover_url: string | null;
  teacher_id: string | null;
}

export interface Teacher {
  id: string;
  bio: string | null;
  subjects: string[];
  badge: string | null;
  is_featured: boolean;
  image_url: string | null;
}

export interface Content {
  id: string;
  batch_id: string | null;
  chapter_id: string | null;
  teacher_id: string | null;
  type: ContentType;
  title: string;
  description: string | null;
  storage_path: string | null;
  external_url: string | null;
  duration_sec: number | null;
  is_free_preview: boolean;
  is_published: boolean;
  sort_order: number;
}

export interface Question {
  id: string;
  subject_id: string;
  chapter_id: string | null;
  type: QuestionType;
  stem: string;
  options: string[] | null;
  correct_answer: string;
  difficulty: Difficulty;
  year: number | null;
  exam: ExamKind;
  explanation: string | null;
  is_premium: boolean;
}

export interface Test {
  id: string;
  title: string;
  type: TestType;
  subject_id: string | null;
  duration_sec: number;
  negative_marking: number;
  marks_per_correct: number;
  question_ids: string[];
  is_published: boolean;
}

export interface Attempt {
  id: string;
  test_id: string;
  user_id: string;
  status: AttemptStatus;
  started_at: string;
  submitted_at: string | null;
  server_deadline: string;
  score: number | null;
  max_score: number | null;
  accuracy: number | null;
  proctoring_status?: ProctoringStatus | null;
}

export interface ProctoringSession {
  id: string;
  attempt_id: string;
  user_id: string;
  status: ProctoringSessionStatus;
  violation_count: number;
  started_at: string;
  ended_at: string | null;
}

export interface RagDocument {
  id: string;
  source_type: RagSourceType;
  source_id: string | null;
  subject_id: string | null;
  chapter_id: string | null;
  title: string;
  status: RagDocumentStatus;
  error_message: string | null;
}

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
