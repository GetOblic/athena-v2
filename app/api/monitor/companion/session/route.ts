import {
  monitorResponse,
  monitorServiceForRequest,
  readCompanionSession,
} from "@/services/monitor/monitorCustomerApi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const service = await monitorServiceForRequest();
  return monitorResponse(() => readCompanionSession(service, request));
}
