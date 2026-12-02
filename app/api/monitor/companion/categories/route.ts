import {
  listCompanionCategoriesForOperator,
  monitorResponse,
  monitorServiceForRequest,
  readJson,
  saveCompanionCategoriesForCredential,
} from "@/services/monitor/monitorCustomerApi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const service = await monitorServiceForRequest();
  const sourceId = new URL(request.url).searchParams.get("sourceId") ?? "";
  return monitorResponse(() => listCompanionCategoriesForOperator(service, sourceId));
}

export async function POST(request: Request) {
  const service = await monitorServiceForRequest();
  const body = await readJson(request);
  return monitorResponse(() => saveCompanionCategoriesForCredential(service, request, body));
}
