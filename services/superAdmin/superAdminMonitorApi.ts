import { NextResponse } from "next/server";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  SuperAdminAccessError,
  SuperAdminAuthorityLookupError,
  requireGetOblicSuperAdmin,
} from "@/services/superAdmin/superAdminIdentity";
import {
  SuperAdminMonitorQueryError,
  createSupabaseSuperAdminMonitorStore,
} from "@/services/superAdmin/superAdminMonitorIntelligence";

export function superAdminMonitorJson(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export function superAdminMonitorError(status: number, code: string, message: string) {
  return superAdminMonitorJson({ ok: false, error: { code, message } }, status);
}

export async function authenticatedSuperAdminUserId(): Promise<
  { ok: true; userId: string } | { ok: false; response: NextResponse }
> {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user?.id) {
    return {
      ok: false,
      response: superAdminMonitorError(401, "UNAUTHORIZED", "Authentication required."),
    };
  }
  return { ok: true, userId: user.id };
}

export async function superAdminMonitorResponse(work: (userId: string) => Promise<unknown>) {
  const auth = await authenticatedSuperAdminUserId();
  if (!auth.ok) return auth.response;
  try {
    await requireGetOblicSuperAdmin(auth.userId);
    const data = await work(auth.userId);
    return superAdminMonitorJson({ ok: true, ...(data as Record<string, unknown>) });
  } catch (error) {
    if (error instanceof SuperAdminAccessError) {
      return superAdminMonitorError(403, "NOT_SUPER_ADMIN", error.message);
    }
    if (error instanceof SuperAdminAuthorityLookupError) {
      return superAdminMonitorError(503, "AUTHORITY_UNAVAILABLE", error.message);
    }
    if (error instanceof SuperAdminMonitorQueryError) {
      const status = error.code === "NOT_FOUND" ? 404 : 400;
      return superAdminMonitorError(status, error.code, error.message);
    }
    console.error("[SUPER_ADMIN] monitor_intelligence_failed", error);
    return superAdminMonitorError(
      500,
      "REQUEST_FAILED",
      "Athena could not complete that request.",
    );
  }
}

export async function superAdminMonitorStore() {
  return createSupabaseSuperAdminMonitorStore();
}
