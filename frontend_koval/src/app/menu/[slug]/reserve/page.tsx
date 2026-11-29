import type { Metadata } from 'next';
import type { RestaurantData } from '../templates/types';
import { ReserveForm, type ReservableProduct } from './ReserveForm';

const API_URL = typeof window !== 'undefined' ? '/api' : 'http://koval_backend:4000';

async function getRestaurant(slug: string): Promise<RestaurantData | null> {
  try {
    const res = await fetch(`${API_URL}/restaurants/slug/${encodeURIComponent(slug)}`, { cache: 'no-store' });
    return res.ok ? res.json() : null;
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const restaurant = await getRestaurant((await params).slug);
  return { title: restaurant ? `Reservar mesa · ${restaurant.name} | KobePOS` : 'Reservar mesa | KobePOS' };
}

/** /menu/<slug>/reserve: reserva de mesa con platos por persona o para compartir (opcional) */
export default async function ReservePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const restaurant = await getRestaurant(slug);
  if (!restaurant) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 p-4 text-slate-900">
        <p className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm">Restaurante no encontrado. Verifica el enlace.</p>
      </main>
    );
  }
  const products: ReservableProduct[] = (restaurant.categories ?? []).flatMap((category) =>
    (category.items ?? [])
      .filter((item) => item.isAvailable)
      .map((item) => ({ id: item.id, name: item.name, price: item.price, category: category.name })),
  );
  return (
    <ReserveForm
      slug={restaurant.slug}
      restaurantName={restaurant.name}
      logoUrl={restaurant.logoUrl ?? null}
      reservationsEnabled={restaurant.reservationsEnabled === true}
      products={products}
    />
  );
}
