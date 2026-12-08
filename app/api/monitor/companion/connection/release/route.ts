import {
  monitorResponse,
  monitorServiceForRequest,
  releaseCurrentCompanionForOperator,
} from "@/services/monitor/monitorCustomerApi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const service = await monitorServiceForRequest();
  return monitorResponse(() => releaseCurrentCompanionForOperator(service, request));
}
