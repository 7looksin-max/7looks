export class Unauthorized extends Error { constructor(m = "unauthorized") { super(m); this.name = "Unauthorized"; } }
export class BadRequest extends Error { constructor(m = "bad request") { super(m); this.name = "BadRequest"; } }
export class ValidationError extends Error { constructor(m = "invalid") { super(m); this.name = "ValidationError"; } }
