export {
  DEMO_ENTRY_LIMIT,
  DEMO_SESSION_TTL_SECONDS,
  DEMO_UNKNOWN_CLIENT_LIMIT,
  type DemoAccessDeps,
  DemoAccessService,
  type DemoEntryError,
  type DemoEntryStats,
  type DemoSessionPort,
  isDemoEmail,
  isDemoSessionExpired,
  normalizeDemoEmail,
  UNKNOWN_CLIENT_KEY,
} from "./demo-access-service.ts";
