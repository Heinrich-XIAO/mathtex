import "server-only";

export const MAX_AUDIO_BYTES = 4 * 1024 * 1024;

/** Interim guard while there is no sign-in: only accept calls from the app's own pages. */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  return !!origin && !!host && new URL(origin).host === host;
}
