import { ValidationError } from "./errors";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function reqObj(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new ValidationError("body must be a JSON object");
  return v as Record<string, unknown>;
}
export function reqStr(o: Record<string, unknown>, k: string, max = 200): string {
  const v = o[k];
  if (typeof v !== "string" || !v.trim() || v.length > max) throw new ValidationError(`${k} is required (max ${max} chars)`);
  return v.trim();
}
export function reqCode(o: Record<string, unknown>, k: string, len: number): string {
  const v = reqStr(o, k, len);
  if (!new RegExp(`^[A-Z]{${len}}$`).test(v)) throw new ValidationError(`${k} must be ${len} uppercase letters`);
  return v;
}
export function reqTz(o: Record<string, unknown>, k: string): string {
  const v = reqStr(o, k, 64);
  try { new Intl.DateTimeFormat("en", { timeZone: v }); } catch { throw new ValidationError(`${k} is not a valid time zone`); }
  return v;
}
export function reqEmail(o: Record<string, unknown>, k: string): string {
  const v = reqStr(o, k, 254);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new ValidationError(`${k} is not a valid email`);
  return v;
}
export function reqUuid(v: unknown, name: string): string {
  if (typeof v !== "string" || !UUID_RE.test(v)) throw new ValidationError(`${name} must be a UUID`);
  return v;
}
