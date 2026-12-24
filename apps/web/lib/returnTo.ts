/** Only same-app relative paths are allowed as post-sign-in destinations. */
export function safeReturnTo(value: string | undefined): string {
  return value?.startsWith("/") && !value.startsWith("//") && !value.includes("\\") ? value : "/documents";
}
