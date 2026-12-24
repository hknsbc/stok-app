import * as Sentry from "@sentry/nextjs";
import { sentryOptions } from "@/lib/sentry-options";

export function register() {
  Sentry.init(sentryOptions);
}

// Sunucu tarafı (route handler, server component, proxy) hataları Sentry'ye gider
export const onRequestError = Sentry.captureRequestError;
