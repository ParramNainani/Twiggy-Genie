/** An error the caller can act on. Anything else is a bug and surfaces as a 500. */
export class TwiggyError extends Error {
  constructor(
    public code: string,
    message: string,
    public details: Record<string, unknown> = {},
    public status = 400,
  ) {
    super(message);
  }
}
