/** Only the lifetime SKU grants Pro on the API. A misconfigured offering
 * must never replace it with a recurring plan or another one-time item. */
export const LIFETIME_SKU = "wohnly_pro_lifetime";

interface Product {
  identifier: string;
  priceString: string;
  price: number;
  productCategory: string | null;
  subscriptionPeriod: string | null;
}

export function isLifetimeProduct(product: Product | null | undefined): boolean {
  return product?.identifier === LIFETIME_SKU &&
    product.productCategory === "NON_SUBSCRIPTION" &&
    product.subscriptionPeriod == null &&
    Number.isFinite(product.price) && product.price > 0 &&
    !!product.priceString?.trim();
}
