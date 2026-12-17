export class AppError extends Error {
  constructor(code, message, { details = {}, cause } = {}) {
    super(message, { cause });
    this.name = "AppError";
    this.code = code;
    this.details = details;
  }
}

export function conflictError(code, message, details = {}) {
  return new AppError(code, message, { details });
}
