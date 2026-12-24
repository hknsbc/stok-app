// Sentry ortak ayarları. DSN tanımlı değilse SDK kapalı kalır (yerel geliştirme ve DSN'siz ortamlar etkilenmez).
// KVKK: kullanıcı kimliği/çerez/IP gönderilmez, oturum kaydı ve performans izleme kapalıdır; yalnızca hata verisi gider.
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

export const sentryOptions = {
  dsn,
  enabled: Boolean(dsn),
  environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV,
  sendDefaultPii: false,
  tracesSampleRate: 0,
};
