import {
  DEEP_SCRAPE_GENERIC_FAILURE_MESSAGE,
  TENANT_SAFE_DEEP_SCRAPE_ERROR_CODE,
} from "@/services/websiteLearning/deepScrape/deepScrapeJobTypes";

export function visibleDeepScrapeError(input: {
  errorCode?: string | null;
  errorMessage?: string | null;
  genericError: string;
}): string {
  const message = input.errorMessage?.trim() ?? "";
  if (
    !message ||
    input.errorCode === TENANT_SAFE_DEEP_SCRAPE_ERROR_CODE ||
    message === DEEP_SCRAPE_GENERIC_FAILURE_MESSAGE
  ) {
    return input.genericError;
  }
  return message;
}
