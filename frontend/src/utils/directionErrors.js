export function directionFailure({ status, detail, error }) {
  // The previous backend revision returned a plain string during rollout.
  if (detail?.code === "directions_configuration" ||
      (status === 503 && error === "Directions are not configured.")) {
    return {
      message: "Directions are unavailable. Please contact your administrator.",
      retryable: false,
    };
  }
  if (status === 0) {
    return { message: "Check your internet connection and try again.", retryable: true };
  }
  if (status === 429) {
    return { message: "The routing limit has been reached. Please try again later.", retryable: true };
  }
  return {
    message: typeof error === "string" ? error : "Directions are temporarily unavailable.",
    retryable: status == null || status === 408 || status >= 500,
  };
}
