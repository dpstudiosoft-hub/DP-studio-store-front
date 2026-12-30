import { Flower2, Layers, Package, Shirt, Sparkles, Sun } from 'lucide-react';
import type { Category } from '../lib/commerce';

export type CategoryIconKind = 'festive' | 'lawn' | 'cotton' | 'embroidered' | 'collection' | 'default';

export function getCategoryIconKind(
  category?: Pick<Category, 'id' | 'slug' | 'nameEn' | 'nameBn'> | null
): CategoryIconKind {
  if (!category) return 'default';
  const haystack = `${category.id || ''} ${category.slug || ''} ${category.nameEn || ''} ${category.nameBn || ''}`.toLowerCase();
  if (haystack.includes('georgette') || haystack.includes('festive') || haystack.includes('zari') || haystack.includes('sequin') || haystack.includes('জর্জেট')) {
    return 'festive';
  }
  if (haystack.includes('lawn') || haystack.includes('print') || haystack.includes('লন')) {
    return 'lawn';
  }
  if (haystack.includes('cotton') || haystack.includes('chikankari') || haystack.includes('কটন') || haystack.includes('চিকনকারি')) {
    return 'cotton';
  }
  if (haystack.includes('embroider') || haystack.includes('এমব্রয়ডারি')) {
    return 'embroidered';
  }
  if (haystack.includes('three-piece') || haystack.includes('collection') || haystack.includes('থ্রি-পিস')) {
    return 'collection';
  }
  return 'default';
}

export function CategoryIcon({
  category,
  className = 'w-4 h-4',
}: {
  category?: Pick<Category, 'id' | 'slug' | 'nameEn' | 'nameBn'> | null;
  className?: string;
}) {
  const kind = getCategoryIconKind(category);
  if (kind === 'festive') return <Sparkles className={className} aria-hidden="true" />;
  if (kind === 'lawn') return <Sun className={className} aria-hidden="true" />;
  if (kind === 'cotton') return <Flower2 className={className} aria-hidden="true" />;
  if (kind === 'embroidered') return <Shirt className={className} aria-hidden="true" />;
  if (kind === 'collection') return <Layers className={className} aria-hidden="true" />;
  return <Package className={className} aria-hidden="true" />;
}
