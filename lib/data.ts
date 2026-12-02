import type { SupabaseClient } from "@supabase/supabase-js";
import { AppError } from "./http";
import type { InterviewRow, Settings } from "./types";

export function dbError(e: { code?: string }, operation: string) {
  const code = e.code ?? "unknown";
  console.error("Supabase query failed:", {
    operation,
    code,
    ...(code === "PGRST205" ? { cause: "relation_not_in_postgrest_schema_cache" } : {}),
  });
  if (code === "23505" && operation === "interviews.insert")
    return new AppError(409, "That research ID is already in use.");
  if (code === "PGRST205")
    return new AppError(503, "A required database table is unavailable. Verify the Supabase schema and refresh its cache.");
  return new AppError(500, "Database error. Please try again.");
}

export const DEFAULT_SETTINGS: Settings = { brand: "Man Matters", target_interviews: 5, final_problem_id: null, final_statement: null };

export async function loadSettings(sb: SupabaseClient): Promise<Settings> {
  const { data, error } = await sb.from("research_settings")
    .select("brand, target_interviews, final_problem_id, final_statement").maybeSingle();
  if (error) throw dbError(error, "research_settings.read");
  return { ...DEFAULT_SETTINGS, ...(data ?? {}) };
}

/** Eligible = completed AND participant consented to share feedback. */
export async function loadEligible(sb: SupabaseClient): Promise<InterviewRow[]> {
  const { data, error } = await sb.from("interviews").select("*")
    .eq("status", "completed").eq("consent_feedback", true).order("interview_date").order("created_at");
  if (error) throw dbError(error, "interviews.load_eligible");
  return (data ?? []) as InterviewRow[];
}

export async function loadPeople(sb: SupabaseClient, ids: string[]) {
  const map = new Map<string, { name: string; phone: string }>();
  if (!ids.length) return map;
  const { data, error } = await sb.from("participants").select("interview_id, name, phone").in("interview_id", ids);
  if (error) throw dbError(error, "participants.load_people");
  (data ?? []).forEach((p: any) => map.set(p.interview_id, { name: p.name, phone: p.phone }));
  return map;
}
