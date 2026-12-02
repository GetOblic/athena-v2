import {
  ingestCompanionForCredential,
  monitorResponse,
  monitorServiceForRequest,
  readBoundedJson,
} from "@/services/monitor/monitorCustomerApi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const service = await monitorServiceForRequest();
  const body = await readBoundedJson(request, 200_000);
  return monitorResponse(() => ingestCompanionForCredential(service, request, body));
}
