import { monitorResponse, readJson } from "@/services/monitor/monitorCustomerApi";
import { requireMonitorOperatorContext } from "@/services/monitor/monitorAuthorization";
import {
  persistCoverageWithSupabase,
  resolveCoverageRequestIdentity,
  submitAuthorizedCoverageRequest,
} from "@/services/monitor/intelligenceCoverageRequest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return monitorResponse(async () => {
    const body = await readJson(request);
    return submitAuthorizedCoverageRequest({
      body,
      authorize: () => requireMonitorOperatorContext(),
      resolveIdentity: resolveCoverageRequestIdentity,
      persistence: { submit: persistCoverageWithSupabase },
    });
  });
}
