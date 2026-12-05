# ADR-0005 Sessions and HTTP API
Status: PROPOSED (needs owner approval; refines ADR-0001/0002, does not change the stack).
- NestJS + Fastify, base /v1, problem+json errors, correlation id on every response.
- Session = opaque 256-bit token, only SHA-256 stored. app_user has no sessions table access; SECURITY DEFINER functions only.
- Sessions are issued by trusted server code after identity is proven (OIDC later). No password/login route exists.
- Tenant selected by X-Org-Id, trusted only after verified active membership on every request (revocation is immediate). Errors never reveal whether an org exists.
- Open: create_session is executable by app_user; move to a separate auth role when OIDC lands.
