import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import { ApiError } from "@/lib/types";
import { isSchemaError } from "@/lib/schema";

type Ctx = { params: Promise<{ slug: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  try {
    const { slug } = await ctx.params;
    const { supabase } = await requireProfile();
    const { data: subject, error } = await supabase
      .from("subjects")
      .select("*")
      .eq("slug", slug)
      .single();
    if (error || !subject) throw new ApiError(404, "subject_not_found", "Subject not found");

    const classes = [];
    for (const level of ["11", "12"] as const) {
      const byClass = await supabase
        .from("chapters")
        .select("id", { count: "exact", head: true })
        .eq("subject_id", subject.id)
        .eq("class_level", level);
      const allCh = await supabase
        .from("chapters")
        .select("id", { count: "exact", head: true })
        .eq("subject_id", subject.id);
      const chapters =
        byClass.error && isSchemaError(byClass.error)
          ? level === "11"
            ? allCh.count
            : 0
          : byClass.count;
      const qByClass = await supabase
        .from("questions")
        .select("id", { count: "exact", head: true })
        .eq("subject_id", subject.id)
        .eq("class_level", level);
      const qAll = await supabase
        .from("questions")
        .select("id", { count: "exact", head: true })
        .eq("subject_id", subject.id);
      const questions =
        qByClass.error && isSchemaError(qByClass.error)
          ? level === "11"
            ? qAll.count
            : 0
          : qByClass.count;
      classes.push({
        class_level: level,
        chapters: chapters ?? 0,
        questions: questions ?? 0,
      });
    }

    return json({ subject, classes });
  } catch (err) {
    return handleError(err);
  }
}
