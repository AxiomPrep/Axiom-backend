import { z } from "zod";
import { requireProfile } from "@/lib/auth";
import { assertFeature } from "@/lib/entitlements";
import { createSignedContentUrl } from "@/lib/content";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  awardSilverForLectureSeconds,
  logStudyActivity,
} from "@/lib/engagement";
import { handleError, json } from "@/lib/http";
import { createEphemeralTest, pickQuestions } from "@/lib/tests-builder";
import { ApiError } from "@/lib/types";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const admin = createAdminClient();
    const { data: content, error } = await admin
      .from("contents")
      .select("*")
      .eq("id", id)
      .eq("is_published", true)
      .single();
    if (error || !content) throw new ApiError(404, "not_found", "Content not found");

    let url: string | null = content.external_url;
    if (!url && content.storage_path) {
      if (!content.is_free_preview) {
        const { supabase, profile } = await requireProfile();
        await assertFeature(supabase, profile.id, "premium");
      }
      const signed = await createSignedContentUrl(content.storage_path);
      url = signed.url;
    }

    const { resource_storage_path: _rsp, storage_path: _sp, ...safe } = content;
    return json({
      content: safe,
      play_url: url,
      timeline: content.timeline ?? [],
    });
  } catch (err) {
    return handleError(err);
  }
}

const PYQ_CAP: Record<"jee_main" | "neet" | "jee_adv", number> = {
  jee_main: 10,
  neet: 10,
  jee_adv: 5,
};

const relatedSchema = z.object({
  action: z.literal("related_pyq").optional(),
  exam: z.enum(["jee_main", "neet", "jee_adv"]),
  limit: z.number().int().min(5).max(30).optional(),
  start: z.boolean().optional(),
});

const watchSchema = z.object({
  action: z.literal("lecture_watch"),
  watched_sec: z.number().int().positive().max(86400),
  subject_id: z.string().uuid().optional().nullable(),
});

export async function POST(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const { supabase, profile } = await requireProfile();
    const raw = await req.json();

    if (raw.action === "lecture_watch" || raw.watched_sec) {
      const body = watchSchema.parse({ action: "lecture_watch", ...raw });
      const { data: content } = await supabase
        .from("contents")
        .select("id, title, chapter_id, duration_sec")
        .eq("id", id)
        .single();
      if (!content) throw new ApiError(404, "not_found", "Content not found");

      const wallet = await awardSilverForLectureSeconds(profile.id, body.watched_sec, {
        sourceId: id,
        meta: { title: content.title },
      });

      await logStudyActivity(supabase, {
        userId: profile.id,
        subjectId: body.subject_id,
        activityType: "lecture",
        label: `Lectures (${content.title})`,
        durationSec: body.watched_sec,
        meta: { content_id: id },
      }).catch(() => null);

      return json({
        ok: true,
        watched_sec: body.watched_sec,
        wallet: {
          silver_coins: wallet?.silver_coins,
          gold_coins: wallet?.gold_coins,
          lecture_seconds_banked: wallet?.lecture_seconds_banked,
        },
      });
    }

    await assertFeature(supabase, profile.id, "pyq");
    const body = relatedSchema.parse(raw);
    const limit = body.limit ?? PYQ_CAP[body.exam];

    const { data: content, error } = await supabase
      .from("contents")
      .select("id, chapter_id, title")
      .eq("id", id)
      .single();
    if (error || !content?.chapter_id) {
      throw new ApiError(404, "not_found", "Content/chapter not found");
    }

    const questionIds = await pickQuestions({
      chapterId: content.chapter_id,
      exam: body.exam,
      limit,
    });

    const { data: questions } = questionIds.length
      ? await supabase
          .from("questions")
          .select("id, stem, options, difficulty, year, exam, type, format")
          .in("id", questionIds)
      : { data: [] as { id: string }[] };

    const { data: existing } = await supabase
      .from("progress")
      .select("*")
      .eq("user_id", profile.id)
      .eq("chapter_id", content.chapter_id)
      .maybeSingle();
    if (existing) {
      await supabase
        .from("progress")
        .update({
          lectures_done: existing.lectures_done + 1,
          last_activity_at: new Date().toISOString(),
        })
        .eq("id", existing.id);
    } else {
      await supabase.from("progress").insert({
        user_id: profile.id,
        chapter_id: content.chapter_id,
        lectures_done: 1,
      });
    }

    const { data: chapterRow } = await supabase
      .from("chapters")
      .select("subject_id")
      .eq("id", content.chapter_id)
      .maybeSingle();

    let attempt = null;
    let test = null;
    if (body.start && questionIds.length) {
      const examLabel =
        body.exam === "jee_main" ? "JEE Mains" : body.exam === "neet" ? "NEET" : "JEE Advanced";
      test = await createEphemeralTest({
        title: `Lecture PYQ · ${examLabel}`,
        type: "pyq",
        chapterId: content.chapter_id,
        subjectId: chapterRow?.subject_id,
        questionIds,
      });
      const deadline = new Date(Date.now() + test.duration_sec * 1000);
      const { data: created, error: aErr } = await supabase
        .from("attempts")
        .insert({
          test_id: test.id,
          user_id: profile.id,
          status: "in_progress",
          server_deadline: deadline.toISOString(),
        })
        .select("*")
        .single();
      if (aErr) throw aErr;
      attempt = created;
    }

    return json({
      lecture_id: id,
      exam: body.exam,
      questions: questions ?? [],
      attempt,
      test,
      prompt:
        "Test your understanding by solving Top PYQs related strictly to the topics covered in this lecture",
    });
  } catch (err) {
    return handleError(err);
  }
}
