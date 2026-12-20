/** Throw an Error the API error handler turns into a JSON response. */
export function fail(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

export function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
