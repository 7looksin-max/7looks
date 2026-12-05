import type { Ctx } from "../core/tenancy";
import { Invalid } from "./errors";

export async function auditEvent(ctx: Ctx, action: string, target?: string) {
  await ctx.db.query("INSERT INTO audit_events(organization_id,actor_membership_id,action,target,correlation_id) VALUES($1,$2,$3,$4,$5)",
    [ctx.orgId, ctx.membershipId, action, target ?? null, ctx.correlationId]);
}
// Decimal strings only (never JS floats for money/quantity). Up to 4 decimal places.
export function decimal(v: unknown, field: string, o: { signed?: boolean; positive?: boolean; nonZero?: boolean } = {}): string {
  const re = o.signed ? /^-?\d{1,15}(\.\d{1,4})?$/ : /^\d{1,15}(\.\d{1,4})?$/;
  if (typeof v !== "string" || !re.test(v)) throw new Invalid(`${field} must be a decimal string with up to 4 places`);
  const n = Number(v);
  if (o.positive && !(n > 0)) throw new Invalid(`${field} must be greater than zero`);
  if (o.nonZero && n === 0) throw new Invalid(`${field} must not be zero`);
  return v;
}
