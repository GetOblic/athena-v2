import {
  superAdminMonitorResponse,
  superAdminMonitorStore,
} from "@/services/superAdmin/superAdminMonitorApi";
import { readSuperAdminMonitorAnalysis } from "@/services/superAdmin/superAdminMonitorIntelligence";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ jobId: string }> },
) {
  const { jobId } = await context.params;
  return superAdminMonitorResponse(async (userId) =>
    readSuperAdminMonitorAnalysis({
      actorUserId: userId,
      jobId,
      store: await superAdminMonitorStore(),
    }),
  );
}
