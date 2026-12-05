// R04 catalogue slice: R04-01 names, R04-05 SKU unique per tenant, R04-06 barcodes (unambiguous),
// R04-09 variants, R04-11 status, R04-12 type. Products are archived, never deleted.
import { NotFound, need } from "../core/tenancy";
import type { Ctx } from "../core/tenancy";
import { Conflict, Invalid } from "./errors";
import { auditEvent, decimal } from "./util";

export type ProductType = "physical" | "digital" | "service";
export type ProductStatus = "draft" | "active" | "archived";
const isUnique = (e: unknown) => (e as any)?.code === "23505";

export async function createProduct(ctx: Ctx, i: { name: string; description?: string; type: ProductType }): Promise<string> {
  need(ctx, "catalogue.manage");
  if (!i.name?.trim()) throw new Invalid("name is required");
  if (!["physical", "digital", "service"].includes(i.type)) throw new Invalid("type must be physical, digital or service");
  const id = (await ctx.db.query("INSERT INTO products(organization_id,name,description,type) VALUES($1,$2,$3,$4) RETURNING id",
    [ctx.orgId, i.name.trim(), i.description ?? null, i.type])).rows[0].id as string;
  await auditEvent(ctx, "product.created", id);
  return id;
}

export async function setProductStatus(ctx: Ctx, productId: string, status: ProductStatus): Promise<void> {
  need(ctx, "catalogue.manage");
  if (!["draft", "active", "archived"].includes(status)) throw new Invalid("invalid status");
  const r = await ctx.db.query("UPDATE products SET status=$2 WHERE id=$1 RETURNING id", [productId, status]);
  if (r.rowCount !== 1) throw new NotFound("product");
  await auditEvent(ctx, `product.${status}`, productId);
}

export async function addVariant(ctx: Ctx, i: { productId: string; sku: string; name: string; price: string; currency: string }): Promise<string> {
  need(ctx, "catalogue.manage");
  const price = decimal(i.price, "price");
  if (!/^[A-Z]{3}$/.test(i.currency)) throw new Invalid("currency must be 3 uppercase letters");
  if (!i.sku?.trim() || !i.name?.trim()) throw new Invalid("sku and name are required");
  if ((await ctx.db.query("SELECT 1 FROM products WHERE id=$1", [i.productId])).rowCount !== 1) throw new NotFound("product");
  try {
    const id = (await ctx.db.query("INSERT INTO variants(organization_id,product_id,sku,name,price,currency) VALUES($1,$2,$3,$4,$5,$6) RETURNING id",
      [ctx.orgId, i.productId, i.sku.trim(), i.name.trim(), price, i.currency])).rows[0].id as string;
    await auditEvent(ctx, "variant.added", id);
    return id;
  } catch (e) { if (isUnique(e)) throw new Conflict("sku already exists"); throw e; }
}

export async function addBarcode(ctx: Ctx, i: { variantId: string; code: string }): Promise<void> {
  need(ctx, "catalogue.manage");
  if (!/^[\x21-\x7E]{1,64}$/.test(i.code)) throw new Invalid("barcode must be 1-64 printable characters without spaces");
  if ((await ctx.db.query("SELECT 1 FROM variants WHERE id=$1", [i.variantId])).rowCount !== 1) throw new NotFound("variant");
  try {
    await ctx.db.query("INSERT INTO barcodes(organization_id,code,variant_id) VALUES($1,$2,$3)", [ctx.orgId, i.code, i.variantId]);
  } catch (e) { if (isUnique(e)) throw new Conflict("barcode already assigned"); throw e; }
  await auditEvent(ctx, "barcode.added", i.variantId);
}

// Scan: only ACTIVE products are sellable. Draft/archived return null.
export async function findByBarcode(ctx: Ctx, code: string) {
  need(ctx, "catalogue.read");
  const r = await ctx.db.query(
    `SELECT v.id AS variant_id, v.sku, v.name, v.price, v.currency, p.id AS product_id, p.name AS product_name, p.type
     FROM barcodes b JOIN variants v ON v.organization_id=b.organization_id AND v.id=b.variant_id
     JOIN products p ON p.organization_id=v.organization_id AND p.id=v.product_id
     WHERE b.code=$1 AND p.status='active'`, [code]);
  return (r.rows[0] as { variant_id: string; sku: string; name: string; price: string; currency: string; product_id: string; product_name: string; type: ProductType } | undefined) ?? null;
}

export async function listVariants(ctx: Ctx): Promise<{ id: string; sku: string; name: string; price: string }[]> {
  need(ctx, "catalogue.read");
  return (await ctx.db.query("SELECT id,sku,name,price FROM variants ORDER BY sku")).rows;
}
