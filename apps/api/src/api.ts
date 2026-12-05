import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { Body, Catch, Controller, Get, HttpCode, HttpException, Inject, Injectable, Module, Post, Req, Res } from "@nestjs/common";
import type { ArgumentsHost, CanActivate, DynamicModule, ExceptionFilter, ExecutionContext } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import type { Pool } from "pg";
import { Forbidden, NotFound, acceptInvite, addLocation, createOrganization, inviteStaff, listLocations, revokeMembership, withTenant } from "../../../modules/core/tenancy";
import type { Ctx } from "../../../modules/core/tenancy";
import { BadRequest, Unauthorized, ValidationError } from "./errors";
import { lookupSession, revokeSession } from "./sessions";
import { reqCode, reqEmail, reqObj, reqStr, reqTz, reqUuid } from "./validate";

export const PG_POOL = "PG_POOL";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type R = { userId: string; token: string; correlationId: string; headers: Record<string, unknown>; params: Record<string, unknown> };

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const http = ctx.switchToHttp();
    const req = http.getRequest();
    const reply = http.getResponse();
    const given = req.headers["x-correlation-id"];
    req.correlationId = typeof given === "string" && UUID_RE.test(given) ? given : randomUUID();
    reply.header("x-correlation-id", req.correlationId);
    const auth = req.headers["authorization"];
    const m = typeof auth === "string" ? /^Bearer ([A-Za-z0-9_-]{20,100})$/.exec(auth) : null;
    if (!m) throw new Unauthorized();
    const userId = await lookupSession(this.pool, m[1]);
    if (!userId) throw new Unauthorized();
    req.userId = userId; req.token = m[1];
    return true;
  }
}

@Catch()
export class ProblemFilter implements ExceptionFilter {
  catch(e: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const reply = http.getResponse();
    const req = http.getRequest();
    let status = 500, title = "Internal Server Error", detail = "unexpected error";
    if (e instanceof Unauthorized) { status = 401; title = "Unauthorized"; detail = "authentication required"; }
    else if (e instanceof Forbidden) { status = 403; title = "Forbidden"; detail = "not allowed"; } // never leak why
    else if (e instanceof NotFound) { status = 404; title = "Not Found"; detail = "not found"; }
    else if (e instanceof BadRequest) { status = 400; title = "Bad Request"; detail = e.message; }
    else if (e instanceof ValidationError) { status = 422; title = "Unprocessable Entity"; detail = e.message; }
    else if (e instanceof HttpException) { status = e.getStatus(); title = e.message; detail = e.message; }
    else if (typeof (e as any)?.statusCode === "number" && (e as any).statusCode >= 400 && (e as any).statusCode < 500) {
      status = (e as any).statusCode; title = "Bad Request"; detail = "invalid request";
    } else console.error("unhandled", e);
    reply.status(status).header("content-type", "application/problem+json")
      .send({ type: "about:blank", title, status, detail, correlationId: req.correlationId ?? randomUUID() });
  }
}

@Controller("v1")
export class ApiController {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  // Tenant is chosen with X-Org-Id but ONLY trusted after withTenant verifies an active membership.
  private tenant<T>(req: R, fn: (c: Ctx) => Promise<T>): Promise<T> {
    const org = req.headers["x-org-id"];
    if (typeof org !== "string") throw new BadRequest("X-Org-Id header is required");
    return withTenant(this.pool, { userId: req.userId, orgId: org, correlationId: req.correlationId }, fn);
  }

  @Get("me")
  me(@Req() req: R) { return { userId: req.userId }; }

  @Post("sessions/current/revoke") @HttpCode(204)
  async logout(@Req() req: R) { await revokeSession(this.pool, req.token); }

  @Post("organizations") @HttpCode(201)
  async createOrg(@Req() req: R, @Body() body: unknown) {
    const b = reqObj(body);
    const id = await createOrganization(this.pool, req.userId, {
      name: reqStr(b, "name", 120), country: reqCode(b, "country", 2), currency: reqCode(b, "currency", 3), timezone: reqTz(b, "timezone") });
    return { id };
  }

  @Get("locations")
  async locations(@Req() req: R) { return { items: await this.tenant(req, (c) => listLocations(c)) }; }

  @Post("locations") @HttpCode(201)
  async newLocation(@Req() req: R, @Body() body: unknown) {
    const name = reqStr(reqObj(body), "name", 120);
    return { id: await this.tenant(req, (c) => addLocation(c, name)) };
  }

  @Post("invites")
  async invite(@Req() req: R, @Body() body: unknown, @Res() reply: any) {
    const b = reqObj(body);
    const email = reqEmail(b, "email"); const roleName = reqStr(b, "roleName", 100);
    const r = await this.tenant(req, (c) => inviteStaff(c, { email, roleName }));
    reply.status(r.created ? 201 : 200).send({ id: r.inviteId, created: r.created });
  }

  @Post("organizations/:orgId/invites/:inviteId/accept") @HttpCode(200)
  async accept(@Req() req: R) {
    const orgId = reqUuid(req.params.orgId, "orgId"); const inviteId = reqUuid(req.params.inviteId, "inviteId");
    return { membershipId: await acceptInvite(this.pool, req.userId, orgId, inviteId) };
  }

  @Post("memberships/:id/revoke") @HttpCode(204)
  async revoke(@Req() req: R) {
    const id = reqUuid(req.params.id, "id");
    await this.tenant(req, (c) => revokeMembership(c, id));
  }
}

@Module({})
export class AppModule {
  static forRoot(pool: Pool): DynamicModule {
    return { module: AppModule, controllers: [ApiController],
      providers: [{ provide: PG_POOL, useValue: pool }, { provide: APP_GUARD, useClass: AuthGuard }] };
  }
}
