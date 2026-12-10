import {
  monitorResponse,
  monitorServiceForRequest,
  readCommercialObservations,
} from "@/services/monitor/monitorCustomerApi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const service = await monitorServiceForRequest();
  const url = new URL(request.url);
  const fixtures = process.env.NODE_ENV !== "production" && url.searchParams.get("fixtures") === "1";
  const executionJobId = url.searchParams.get("execution");
  return monitorResponse(() => readCommercialObservations(service, id, { fixtures, executionJobId }));
}
