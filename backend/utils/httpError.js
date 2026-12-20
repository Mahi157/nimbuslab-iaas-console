/**
 * Operational error that routes turn into an HTTP JSON response.
 * `message` is returned to the client verbatim (placement text must stay exact).
 */
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

/** Wrap an async route so HttpError becomes { error } and other errors hit the 500 handler. */
export function asyncRoute(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch((err) => {
      if (err instanceof HttpError) {
        return res.status(err.status).json({ error: err.message });
      }
      return next(err);
    });
  };
}
