import {
  issueCredentialForOperator,
  listCredentialsForOperator,
  monitorResponse,
  monitorServiceForRequest,
} from "@/services/monitor/monitorCustomerApi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const service = await monitorServiceForRequest();
  return monitorResponse(() => listCredentialsForOperator(service));
}

export async function POST() {
  const service = await monitorServiceForRequest();
  return monitorResponse(() => issueCredentialForOperator(service));
}
