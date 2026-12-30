import {
  monitorResponse,
  monitorServiceForRequest,
  readJson,
} from "@/services/monitor/monitorCustomerApi";
import {
  createSupabaseMonitorFeedbackPersistence,
  readAuthorizedMonitorAnalysisFeedback,
  writeAuthorizedMonitorAnalysisFeedback,
} from "@/services/monitor/monitorAnalysisFeedback";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ jobId: string }> },
) {
  const { jobId } = await context.params;
  const service = await monitorServiceForRequest();
  const persistence = await createSupabaseMonitorFeedbackPersistence();
  return monitorResponse(() =>
    readAuthorizedMonitorAnalysisFeedback({
      jobId,
      authorize: () => service.authorizeOperator(),
      jobs: service,
      persistence,
    }),
  );
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ jobId: string }> },
) {
  const { jobId } = await context.params;
  const service = await monitorServiceForRequest();
  const persistence = await createSupabaseMonitorFeedbackPersistence();
  const body = await readJson(request);
  return monitorResponse(() =>
    writeAuthorizedMonitorAnalysisFeedback({
      jobId,
      body,
      authorize: () => service.authorizeOperator(),
      jobs: service,
      persistence,
    }),
  );
}
