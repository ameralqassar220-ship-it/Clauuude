/** An error the app knows how to explain; `code` is translated on the phone. */
export class ApiError extends Error {
  constructor(status, code, detail) {
    super(detail ?? code);
    this.status = status;
    this.code = code;
  }
}
