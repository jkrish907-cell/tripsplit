import { DB_ERRORS } from "@/lib/db/types";

/** Turn any Supabase / network / app error into a sentence a user can act on. */
export function friendlyError(e: unknown): string {
  if (!e) return "Something went wrong. Please try again.";
  const err = e as { message?: string; code?: string };
  const message = err.message ?? String(e);

  if (/Failed to fetch|NetworkError|network request failed/i.test(message)) {
    return "You seem to be offline. Check your connection and try again.";
  }
  switch (err.code) {
    case DB_ERRORS.CONFLICT:
      return message || "Someone else changed this while you were editing. Reload to see their version.";
    case DB_ERRORS.UNIQUE:
      return "Someone made the same change at the same moment. Please try again.";
    case "23503":
      return "This is still used elsewhere (for example in expenses), so it can't be deleted.";
    case "23514":
      return "Some of those values aren't valid. Check the dates and amounts.";
    case DB_ERRORS.FORBIDDEN:
      return "You don't have permission to do that.";
  }
  return message || "Something went wrong. Please try again.";
}

/** Thrown by versioned updates when 0 rows matched: someone else saved first. */
export class ConflictError extends Error {
  code = DB_ERRORS.CONFLICT;
  constructor() {
    super("Someone else changed this while you were editing. Reload to see their version.");
  }
}
