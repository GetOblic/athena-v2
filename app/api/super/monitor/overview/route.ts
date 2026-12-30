import {
  superAdminMonitorResponse,
  superAdminMonitorStore,
} from "@/services/superAdmin/superAdminMonitorApi";
import { readSuperAdminMonitorOverview } from "@/services/superAdmin/superAdminMonitorIntelligence";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  return superAdminMonitorResponse(async (userId) =>
    readSuperAdminMonitorOverview({
      actorUserId: userId,
      params,
      store: await superAdminMonitorStore(),
    }),
  );
}
