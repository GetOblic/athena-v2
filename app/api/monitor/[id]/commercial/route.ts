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
  const fixtures =
    process.env.NODE_ENV !== "production" &&
    new URL(request.url).searchParams.get("fixtures") === "1";
  return monitorResponse(() => readCommercialObservations(service, id, { fixtures }));
}
