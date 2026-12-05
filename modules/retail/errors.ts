export class Conflict extends Error { constructor(m = "conflict") { super(m); this.name = "Conflict"; } }
export class InsufficientStock extends Error { constructor(m = "insufficient stock") { super(m); this.name = "InsufficientStock"; } }
export class Invalid extends Error { constructor(m = "invalid") { super(m); this.name = "Invalid"; } }
