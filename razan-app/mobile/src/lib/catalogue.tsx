import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import bundled from '@/data/catalogue.json';
import { api, connected } from './api';
import type { Localised } from './i18n';
import type { Key } from './strings';

export type Block = { type: string; text: string };
export type Variant = { id: number; values: number[]; price: number; was?: number; unit: string; photo: boolean; available: boolean };
export type Product = {
  id: number; slug: string; name: Localised; category: number | null; description: { en: Block[]; ar: Block[] };
  attributes: { id: number; name: Localised; values: { id: number; name: Localised }[] }[]; variants: Variant[]; gallery: number[];
};
export type Catalogue = { syncedAt: string; currency: string; baseUrl: string; products: Product[] };

export const categories: { id: number; label: Key; cover: number }[] = [
  { id: 1, label: 'profiles', cover: 2284 },
  { id: 5, label: 'hardware', cover: 2319 },
  { id: 10, label: 'accessories', cover: 3684 },
  { id: 12, label: 'display', cover: 3666 },
];

function build(data: Catalogue) {
  const product = new Map(data.products.map((p) => [p.id, p]));
  const variant = new Map(data.products.flatMap((p) => p.variants.map((v) => [v.id, { product: p, variant: v }] as const)));
  return {
    products: data.products,
    product: (id: number) => product.get(id),
    variant: (id: number) => variant.get(id),
    /** The chosen variant's picture, or the closest one this product has. */
    image: (p: Product, size: 256 | 512 | 1024, chosen: Variant = p.variants[0]) => {
      const v = chosen.photo ? chosen : p.variants.find((x) => x.photo);
      return v || !p.gallery.length
        ? `${data.baseUrl}/web/image/product.product/${(v ?? chosen).id}/image_${size}`
        : `${data.baseUrl}/web/image/product.image/${p.gallery[0]}/image_${size}`;
    },
    galleryImage: (id: number, size: 256 | 1024) => `${data.baseUrl}/web/image/product.image/${id}/image_${size}`,
  };
}

const Context = createContext(build(bundled as Catalogue));

/** Starts from the copy inside the app, so the shop opens instantly and offline. */
export function CatalogueProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState(bundled as Catalogue);
  useEffect(() => {
    if (connected) api.catalogue().then((c) => c.products?.length && setData(c), () => {});
  }, []);
  return <Context.Provider value={useMemo(() => build(data), [data])}>{children}</Context.Provider>;
}

export const useCatalogue = () => useContext(Context);

export const variantLabel = (p: Product, v: Variant, pick: (l: Localised) => string) =>
  p.attributes.map((a) => a.values.find((x) => v.values.includes(x.id))).filter((x) => x !== undefined).map((x) => pick(x.name)).join(', ');

const fold = (s: string) => s.toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/[×*]/g, 'x');
export function searchProducts(products: Product[], query: string, category: number | null) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return products.filter((p) => (category === null || p.category === category) && words.every((w) => fold(`${p.name.en} ${p.name.ar}`).includes(w)));
}
