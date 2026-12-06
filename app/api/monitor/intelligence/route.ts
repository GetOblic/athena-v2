import {
  monitorResponse,
  monitorServiceForRequest,
  readIntelligenceCatalog,
} from "@/services/monitor/monitorCustomerApi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const service = await monitorServiceForRequest();
  return monitorResponse(() => readIntelligenceCatalog(service));
}
