export function normalizePhoneNumber(input: string): string {
  const value = input.trim().replace(/[()\s.-]/g, "");
  if (!/^\+?[0-9]{7,15}$/.test(value)) {
    throw new Error("Enter a valid international phone number, including country code where needed");
  }
  return value;
}
export function normalizeHttpUrl(input: string): string {
  let parsed: URL;
  try { parsed = new URL(input.trim()); }
  catch { throw new Error("Enter a valid web address"); }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Only HTTP and HTTPS links can be opened");
  }
  if (!parsed.hostname || parsed.username || parsed.password) {
    throw new Error("The web address is not allowed");
  }
  return parsed.toString();
}
export function normalizeReminderSeconds(input: unknown): number {
  const value = typeof input === "number" ? input : Number(input);
  if (!Number.isFinite(value)) throw new Error("Reminder delay must be a number of seconds");
  const seconds = Math.floor(value);
  if (seconds < 5 || seconds > 60 * 60 * 24 * 30) {
    throw new Error("Reminder delay must be between 5 seconds and 30 days");
  }
  return seconds;
}
