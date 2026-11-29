'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { usePlanFeatures } from '@/lib/plan-features';
import { Camera, ImageIcon, Search, Sparkles, X } from 'lucide-react';
import MenuImportModal from '@/components/menu/MenuImportModal';
import { OfferFields, compareAtPriceError } from '@/components/menu/OfferFields';
import { DEFAULT_LOW_STOCK_THRESHOLD, StockFormFields, StockQuickControls, stockFormError, type StockFields } from '@/components/menu/StockControls';
import { STOCK_ALERT_EVENT } from '@/components/chats/ChatAttentionNotifier';
import {
  DISH_IMAGE_TYPES,
  DishImageField,
  EMPTY_DISH_IMAGE,
  MAX_DISH_IMAGE_BYTES,
  dishImageFrom,
  isExternalImageUrl,
  validateDishImage,
  type DishImageValue,
} from '@/components/menu/DishImageField';

interface MenuItem {
  id: string;
  name: string;
  description?: string;
  price: number;
  /** Precio anterior (oferta tachada en la carta) */
  compareAtPrice?: number | null;
  /** El asistente de WhatsApp puede sugerirlo */
  isRecommended?: boolean;
  /** Stock diario por unidades */
  trackStock?: boolean;
  stockQuantity?: number | null;
  lowStockThreshold?: number;
  imageUrl?: string;
  isAvailable?: boolean;
  categoryId: string;
  restaurantId?: string;
}

interface Category {
  id: string;
  name: string;
  order: number;
  restaurantId: string;
  items?: MenuItem[];
}

const API_URL = typeof window !== "undefined" ? "/api" : "http://koval_backend:4000";

type StatusFilter = 'ALL' | 'AVAILABLE' | 'OUT_OF_STOCK';

const STATUS_FILTERS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'ALL', label: 'Todos' },
  { value: 'AVAILABLE', label: 'Disponibles' },
  { value: 'OUT_OF_STOCK', label: 'Agotados' },
];

/** Búsqueda sin mayúsculas ni tildes: "jamon" encuentra "Jamón" */
const normalizeSearch = (text: string) =>
  text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();


/** Categorías del restaurante con sus platos (sin tocar estado: lo aplica quien llama) */
async function requestCategories(restaurantId: string): Promise<Category[]> {
  const res = await fetch(`${API_URL}/categories?restaurantId=${restaurantId}`, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Error en el servidor: ${res.status} ${res.statusText}`);
  }
  return res.json();
}

const loadErrorMessage = (err: unknown) =>
  err instanceof Error ? err.message : 'No se pudo conectar con el servidor NestJS';

export default function MenuManagementPage() {
  const router = useRouter();
  const { restaurantId, token } = useAuth();
  // Stock diario: solo si el plan del local lo incluye
  const plan = usePlanFeatures();
  const stockEnabled = plan.ready && plan.has('stockTracking');
  const [importOpen, setImportOpen] = useState(false);

  // Estados principales
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Estados para formulario de Categoría
  const [categoryName, setCategoryName] = useState('');
  const [categoryOrder, setCategoryOrder] = useState<number | ''>(0);
  const [isSubmittingCategory, setIsSubmittingCategory] = useState(false);
  const [categoryMsg, setCategoryMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Estados para formulario de Plato
  const [dishName, setDishName] = useState('');
  const [dishDescription, setDishDescription] = useState('');
  const [dishPrice, setDishPrice] = useState<number | ''>('');
  const [dishCompareAt, setDishCompareAt] = useState<number | ''>('');
  const [dishRecommended, setDishRecommended] = useState(false);
  const [dishTrackStock, setDishTrackStock] = useState(false);
  const [dishStock, setDishStock] = useState<number | ''>('');
  const [dishThreshold, setDishThreshold] = useState<number | ''>(DEFAULT_LOW_STOCK_THRESHOLD);
  const [dishCategoryId, setDishCategoryId] = useState('');
  const [dishImage, setDishImage] = useState<DishImageValue>(EMPTY_DISH_IMAGE);
  const [isSubmittingDish, setIsSubmittingDish] = useState(false);
  const [dishMsg, setDishMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Estados para Modal de Edición de Plato
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editPrice, setEditPrice] = useState<number | ''>('');
  const [editCompareAt, setEditCompareAt] = useState<number | ''>('');
  const [editRecommended, setEditRecommended] = useState(false);
  const [editTrackStock, setEditTrackStock] = useState(false);
  const [editStock, setEditStock] = useState<number | ''>('');
  const [editThreshold, setEditThreshold] = useState<number | ''>(DEFAULT_LOW_STOCK_THRESHOLD);
  const [editCategoryId, setEditCategoryId] = useState('');
  const [editIsAvailable, setEditIsAvailable] = useState<boolean>(true);
  const [editImage, setEditImage] = useState<DishImageValue>(EMPTY_DISH_IMAGE);
  const [isSubmittingEdit, setIsSubmittingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Estados de carga individual
  const [togglingItemId, setTogglingItemId] = useState<string | null>(null);
  const [deletingItemId, setDeletingItemId] = useState<string | null>(null);
  const [deletingCatId, setDeletingCatId] = useState<string | null>(null);

  // Foto del plato: un único input oculto; se recuerda a qué plato va la imagen elegida
  const imageInputRef = useRef<HTMLInputElement>(null);
  const imageTargetRef = useRef<MenuItem | null>(null);
  const [uploadingImageId, setUploadingImageId] = useState<string | null>(null);

  // Aplica las categorías recibidas; preselecciona la primera en "Nuevo plato" si no hay ninguna elegida.
  // (Updater funcional: así fetchCategories no depende de dishCategoryId y no se recarga el menú
  // cada vez que el usuario cambia ese selector.)
  const applyCategories = useCallback((data: Category[]) => {
    setCategories(data);
    if (data.length > 0) setDishCategoryId((current) => current || data[0].id);
  }, []);

  // Recarga manual o tras crear/editar/borrar
  const fetchCategories = useCallback(
    async (showLoader = false) => {
      if (!restaurantId) return;
      if (showLoader) setLoading(true);
      setError(null);
      try {
        applyCategories(await requestCategories(restaurantId));
      } catch (err: unknown) {
        setError(loadErrorMessage(err));
      } finally {
        setLoading(false);
      }
    },
    [restaurantId, applyCategories],
  );

  // Carga inicial (y al cambiar de restaurante en Modo Dios): setState solo en callbacks de la promesa
  useEffect(() => {
    if (!restaurantId) return;
    let cancelled = false;
    requestCategories(restaurantId)
      .then((data) => {
        if (!cancelled) {
          applyCategories(data);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(loadErrorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [restaurantId, applyCategories]);

  // Manejador: Crear Categoría
  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!categoryName.trim()) {
      setCategoryMsg({ type: 'error', text: 'El nombre de la categoría es obligatorio.' });
      return;
    }

    setIsSubmittingCategory(true);
    setCategoryMsg(null);

    try {
      const payload = {
        name: categoryName.trim(),
        order: categoryOrder === '' ? 0 : Number(categoryOrder),
        restaurantId,
      };

      const currentToken = token || (typeof window !== 'undefined' ? localStorage.getItem('koval_token') : null);
      const res = await fetch(`${API_URL}/categories`, {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + currentToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.message || `Error al crear categoría (${res.status})`);
      }

      setCategoryMsg({ type: 'success', text: `¡Categoría "${categoryName}" creada exitosamente!` });
      setCategoryName('');
      setCategoryOrder(0);

      await fetchCategories(false);
      router.refresh();

      setTimeout(() => setCategoryMsg(null), 4000);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Error al crear la categoría';
      setCategoryMsg({ type: 'error', text: message });
    } finally {
      setIsSubmittingCategory(false);
    }
  };

  // Manejador: Crear Plato
  const handleCreateDish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dishName.trim()) {
      setDishMsg({ type: 'error', text: 'El nombre del plato es obligatorio.' });
      return;
    }
    if (dishPrice === '' || isNaN(Number(dishPrice)) || Number(dishPrice) < 0) {
      setDishMsg({ type: 'error', text: 'Ingresa un precio válido (mayor o igual a 0).' });
      return;
    }
    if (!dishCategoryId) {
      setDishMsg({ type: 'error', text: 'Debes seleccionar una categoría.' });
      return;
    }
    const dishOfferError = compareAtPriceError(dishPrice, dishCompareAt);
    if (dishOfferError) {
      setDishMsg({ type: 'error', text: dishOfferError });
      return;
    }
    const dishStockError = stockFormError(dishTrackStock, dishStock, dishThreshold);
    if (dishStockError) {
      setDishMsg({ type: 'error', text: dishStockError });
      return;
    }
    const dishImageError = validateDishImage(dishImage);
    if (dishImageError) {
      setDishMsg({ type: 'error', text: dishImageError });
      return;
    }

    setIsSubmittingDish(true);
    setDishMsg(null);

    try {
      const currentToken = token || (typeof window !== 'undefined' ? localStorage.getItem('koval_token') : null);
      if (!currentToken || currentToken === 'undefined' || currentToken === 'null') {
        setDishMsg({ type: 'error', text: 'No se encontró un token de sesión válido. Inicia sesión nuevamente.' });
        setIsSubmittingDish(false);
        return;
      }

      const payload = {
        name: dishName.trim(),
        description: dishDescription.trim() || undefined,
        price: Number(dishPrice),
        ...(dishCompareAt !== '' ? { compareAtPrice: Number(dishCompareAt) } : {}),
        isRecommended: dishRecommended,
        ...(dishTrackStock
          ? {
              trackStock: true,
              stockQuantity: Number(dishStock),
              lowStockThreshold: dishThreshold === '' ? DEFAULT_LOW_STOCK_THRESHOLD : Number(dishThreshold),
            }
          : {}),
        categoryId: dishCategoryId,
        restaurantId,
        // "Pegar Enlace": la URL se guarda tal cual, sin pasar por /uploads
        ...(dishImage.mode === 'url' && dishImage.url.trim() ? { imageUrl: dishImage.url.trim() } : {}),
      };

      const res = await fetch(`${API_URL}/menu-items`, {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + currentToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.message || `Error al crear plato (${res.status})`);
      }

      // "Subir Foto": el archivo se sube al plato recién creado
      const created: MenuItem = await res.json();
      let photoError: string | null = null;
      if (dishImage.mode === 'upload' && dishImage.file) {
        photoError = await uploadDishImage(created.id, dishImage.file, currentToken)
          .then(() => null)
          .catch((err: unknown) => (err instanceof Error ? err.message : 'No se pudo subir la foto'));
      }

      setDishMsg(
        photoError
          ? { type: 'error', text: `Plato "${dishName}" creado, pero la foto no se pudo subir: ${photoError}` }
          : { type: 'success', text: `¡Plato "${dishName}" creado exitosamente!` },
      );
      setDishName('');
      setDishDescription('');
      setDishPrice('');
      setDishCompareAt('');
      setDishRecommended(false);
      setDishTrackStock(false);
      setDishStock('');
      setDishThreshold(DEFAULT_LOW_STOCK_THRESHOLD);
      setDishImage(EMPTY_DISH_IMAGE);

      await fetchCategories(false);
      router.refresh();

      setTimeout(() => setDishMsg(null), 4000);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Error al crear el plato';
      setDishMsg({ type: 'error', text: message });
    } finally {
      setIsSubmittingDish(false);
    }
  };

  // Manejador: Toggle Disponibilidad (isAvailable)
  const handleToggleAvailability = async (item: MenuItem) => {
    const nextAvailability = !(item.isAvailable ?? true);
    setTogglingItemId(item.id);

    try {
      const currentToken = token || (typeof window !== 'undefined' ? localStorage.getItem('koval_token') : null);
      const res = await fetch(`${API_URL}/menu-items/${item.id}/toggle-availability`, {
        method: 'PATCH',
        headers: {
          'Authorization': 'Bearer ' + currentToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ isAvailable: nextAvailability }),
      });

      if (!res.ok) {
        throw new Error('No se pudo actualizar la disponibilidad');
      }

      setCategories((prevCategories) =>
        prevCategories.map((cat) => ({
          ...cat,
          items: (cat.items || []).map((i) =>
            i.id === item.id ? { ...i, isAvailable: nextAvailability } : i
          ),
        }))
      );
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Error al cambiar disponibilidad');
    } finally {
      setTogglingItemId(null);
    }
  };

  // Manejador: Subir foto del plato (se sube apenas se elige el archivo)
  const openImagePicker = (item: MenuItem) => {
    imageTargetRef.current = item;
    imageInputRef.current?.click();
  };

  /** POST /restaurants/:id/menu-items/:itemId/image (multipart "image") -> plato con su nueva imageUrl */
  const uploadDishImage = async (itemId: string, file: File, sessionToken: string | null): Promise<MenuItem> => {
    const formData = new FormData();
    formData.append('image', file);
    const res = await fetch(`${API_URL}/restaurants/${restaurantId}/menu-items/${itemId}/image`, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + sessionToken },
      body: formData,
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      const message = Array.isArray(data.message) ? data.message.join('. ') : data.message;
      throw new Error(res.status === 413 ? 'La imagen no puede superar 5 MB.' : message || 'No se pudo subir la imagen');
    }
    return res.json();
  };

  const handleImageSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // permite volver a elegir el mismo archivo
    const item = imageTargetRef.current;
    if (!file || !item) return;

    if (!DISH_IMAGE_TYPES.includes(file.type)) {
      alert('Formato no válido: sube una imagen JPG, PNG o WebP.');
      return;
    }
    if (file.size > MAX_DISH_IMAGE_BYTES) {
      alert('La imagen no puede superar 5 MB.');
      return;
    }

    setUploadingImageId(item.id);
    try {
      const currentToken = token || (typeof window !== 'undefined' ? localStorage.getItem('koval_token') : null);
      const updated = await uploadDishImage(item.id, file, currentToken);
      setCategories((prevCategories) =>
        prevCategories.map((cat) => ({
          ...cat,
          items: (cat.items || []).map((i) => (i.id === item.id ? { ...i, imageUrl: updated.imageUrl } : i)),
        }))
      );
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Error al subir la imagen');
    } finally {
      setUploadingImageId(null);
      imageTargetRef.current = null;
    }
  };

  /** Refleja en la lista el stock que devolvió PATCH /menu-items/:id/stock */
  const applyStockUpdate = (updated: StockFields) =>
    setCategories((prev) =>
      prev.map((cat) => ({
        ...cat,
        items: (cat.items ?? []).map((i) =>
          i.id === updated.id
            ? { ...i, trackStock: updated.trackStock, stockQuantity: updated.stockQuantity, lowStockThreshold: updated.lowStockThreshold }
            : i,
        ),
      })),
    );

  // Un pedido dejó un producto con pocas unidades o agotado: la lista se pone al día
  useEffect(() => {
    const onStockAlert = () => void fetchCategories(false);
    window.addEventListener(STOCK_ALERT_EVENT, onStockAlert);
    return () => window.removeEventListener(STOCK_ALERT_EVENT, onStockAlert);
  }, [fetchCategories]);

  // Manejador: Abrir Modal de Edición
  const openEditModal = (item: MenuItem) => {
    setEditingItem(item);
    setEditName(item.name);
    setEditDescription(item.description || '');
    setEditPrice(item.price);
    setEditCompareAt(typeof item.compareAtPrice === 'number' ? item.compareAtPrice : '');
    setEditRecommended(Boolean(item.isRecommended));
    setEditTrackStock(Boolean(item.trackStock));
    setEditStock(typeof item.stockQuantity === 'number' ? item.stockQuantity : '');
    setEditThreshold(item.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD);
    setEditCategoryId(item.categoryId);
    setEditIsAvailable(item.isAvailable ?? true);
    setEditImage(dishImageFrom(item.imageUrl));
    setEditError(null);
  };

  // Manejador: Guardar Edición de Plato
  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem) return;

    if (!editName.trim()) {
      setEditError('El nombre del plato es obligatorio.');
      return;
    }
    if (editPrice === '' || isNaN(Number(editPrice)) || Number(editPrice) < 0) {
      setEditError('Ingresa un precio válido.');
      return;
    }
    const editOfferError = compareAtPriceError(editPrice, editCompareAt);
    if (editOfferError) {
      setEditError(editOfferError);
      return;
    }
    const editStockError = stockFormError(editTrackStock, editStock, editThreshold);
    if (editStockError) {
      setEditError(editStockError);
      return;
    }
    const editImageError = validateDishImage(editImage);
    if (editImageError) {
      setEditError(editImageError);
      return;
    }

    setIsSubmittingEdit(true);
    setEditError(null);

    try {
      const payload = {
        name: editName.trim(),
        description: editDescription.trim() || undefined,
        price: Number(editPrice),
        // Vacío quita la oferta
        compareAtPrice: editCompareAt === '' ? null : Number(editCompareAt),
        isRecommended: editRecommended,
        trackStock: editTrackStock,
        ...(editTrackStock
          ? {
              stockQuantity: Number(editStock),
              lowStockThreshold: editThreshold === '' ? DEFAULT_LOW_STOCK_THRESHOLD : Number(editThreshold),
            }
          : {}),
        categoryId: editCategoryId,
        isAvailable: editIsAvailable,
      };
      // "Pegar Enlace": se envía solo si cambió. Vacío quita un enlace externo, pero no borra una foto subida
      if (editImage.mode === 'url') {
        const nextUrl = editImage.url.trim();
        const currentUrl = isExternalImageUrl(editingItem.imageUrl) ? editingItem.imageUrl : '';
        if (nextUrl !== currentUrl && (nextUrl || currentUrl)) Object.assign(payload, { imageUrl: nextUrl });
      }

      const currentToken = token || (typeof window !== 'undefined' ? localStorage.getItem('koval_token') : null);
      const res = await fetch(`${API_URL}/menu-items/${editingItem.id}`, {
        method: 'PATCH',
        headers: {
          'Authorization': 'Bearer ' + currentToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.message || 'Error al guardar cambios');
      }
      // "Subir Foto": reemplaza la foto con el archivo elegido
      if (editImage.mode === 'upload' && editImage.file) {
        await uploadDishImage(editingItem.id, editImage.file, currentToken);
      }

      await fetchCategories(false);
      setEditingItem(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Error al actualizar plato');
    } finally {
      setIsSubmittingEdit(false);
    }
  };

  // Manejador: Eliminar Plato
  const handleDeleteItem = async (item: MenuItem) => {
    const confirmDelete = window.confirm(`¿Estás seguro de eliminar el plato "${item.name}"?`);
    if (!confirmDelete) return;

    setDeletingItemId(item.id);

    try {
      const currentToken = token || (typeof window !== 'undefined' ? localStorage.getItem('koval_token') : null);
      const res = await fetch(`${API_URL}/menu-items/${item.id}`, {
        method: 'DELETE',
        headers: {
          'Authorization': 'Bearer ' + currentToken,
        },
      });

      if (!res.ok) {
        throw new Error('No se pudo eliminar el plato');
      }

      setCategories((prevCategories) =>
        prevCategories.map((cat) => ({
          ...cat,
          items: (cat.items || []).filter((i) => i.id !== item.id),
        }))
      );
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Error al eliminar plato');
    } finally {
      setDeletingItemId(null);
    }
  };

  // Manejador: Eliminar Categoría
  const handleDeleteCategory = async (category: Category) => {
    const itemsCount = category.items?.length || 0;
    const confirmDelete = window.confirm(
      `¿Estás seguro de eliminar la categoría "${category.name}"? ${
        itemsCount > 0 ? `Se eliminarán también sus ${itemsCount} platos asociados.` : ''
      }`
    );
    if (!confirmDelete) return;

    setDeletingCatId(category.id);

    try {
      const currentToken = token || (typeof window !== 'undefined' ? localStorage.getItem('koval_token') : null);
      const res = await fetch(`${API_URL}/categories/${category.id}`, {
        method: 'DELETE',
        headers: {
          'Authorization': 'Bearer ' + currentToken,
        },
      });

      if (!res.ok) {
        throw new Error('No se pudo eliminar la categoría');
      }

      setCategories((prevCategories) =>
        prevCategories.filter((cat) => cat.id !== category.id)
      );
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Error al eliminar categoría');
    } finally {
      setDeletingCatId(null);
    }
  };

  const totalDishes = categories.reduce((acc, cat) => acc + (cat.items?.length || 0), 0);

  // Filtros de "Estructura del Menú": solo cambian la vista, nunca los datos
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [onlyRecommended, setOnlyRecommended] = useState(false);

  // Si se elimina la categoría seleccionada, el filtro vuelve a "Todas"
  const categoryFilter = categories.some((cat) => cat.id === selectedCategoryFilter) ? selectedCategoryFilter : 'ALL';
  const query = normalizeSearch(searchQuery);
  const isFiltering = Boolean(query) || statusFilter !== 'ALL' || categoryFilter !== 'ALL' || onlyRecommended;

  const filteredMenu = useMemo(() => {
    const matches = (item: MenuItem) => {
      const available = item.isAvailable !== false;
      if (statusFilter === 'AVAILABLE' && !available) return false;
      if (statusFilter === 'OUT_OF_STOCK' && available) return false;
      if (onlyRecommended && !item.isRecommended) return false;
      return !query || normalizeSearch(`${item.name} ${item.description ?? ''}`).includes(query);
    };
    return (
      categories
        .filter((cat) => categoryFilter === 'ALL' || cat.id === categoryFilter)
        .map((cat) => ({ ...cat, items: (cat.items ?? []).filter(matches), totalItems: cat.items?.length ?? 0, source: cat }))
        // Con búsqueda o estado activos se ocultan las categorías sin coincidencias; sin ellos,
        // las categorías vacías siguen visibles para poder gestionarlas
        .filter((cat) => (!query && statusFilter === 'ALL' && !onlyRecommended) || cat.items.length > 0)
    );
  }, [categories, categoryFilter, query, statusFilter, onlyRecommended]);
  const recommendedCount = categories.reduce((acc, cat) => acc + (cat.items ?? []).filter((item) => item.isRecommended).length, 0);

  const visibleDishes = filteredMenu.reduce((acc, cat) => acc + cat.items.length, 0);
  const outOfStockCount = categories.reduce(
    (acc, cat) => acc + (cat.items ?? []).filter((item) => item.isAvailable === false).length,
    0,
  );
  const statusCounts: Record<StatusFilter, number> = {
    ALL: totalDishes,
    AVAILABLE: totalDishes - outOfStockCount,
    OUT_OF_STOCK: outOfStockCount,
  };

  const clearFilters = () => {
    setSearchQuery('');
    setSelectedCategoryFilter('ALL');
    setStatusFilter('ALL');
    setOnlyRecommended(false);
  };

  return (
    <div className="space-y-6">
      {/* Selector de foto de plato (lo abre el botón de cámara de cada plato) */}
      <input
        ref={imageInputRef}
        type="file"
        accept={DISH_IMAGE_TYPES.join(',')}
        className="hidden"
        onChange={handleImageSelected}
      />
      {importOpen && (
        <MenuImportModal
          open={importOpen}
          onClose={() => setImportOpen(false)}
          onImported={() => fetchCategories(false)}
        />
      )}

      {/* Barra de herramientas (el título lo muestra el TopBar) */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <p className="text-sm text-slate-400">
          Categorías, platos, precios y disponibilidad en tiempo real.
        </p>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 hover:bg-emerald-500/20 text-emerald-400 text-xs font-semibold transition"
          >
            <Sparkles className="h-4 w-4" />
            <span>Importar con IA</span>
          </button>
          <button
            onClick={() => fetchCategories(true)}
            disabled={loading}
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-700 text-slate-300 hover:text-white text-xs font-medium transition disabled:opacity-50"
            title="Recargar datos"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className={`h-4 w-4 ${loading ? 'animate-spin text-emerald-400' : 'text-slate-400'}`}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
              <path d="M3 3v5h5" />
              <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
              <path d="M16 21h5v-5" />
            </svg>
            <span>{loading ? 'Actualizando...' : 'Refrescar'}</span>
          </button>
        </div>
      </div>

      {/* Tarjetas de Métricas Rápidas */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-slate-900/60 border border-slate-800/80 rounded-2xl p-4 flex items-center gap-4">
          <div className="h-12 w-12 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="h-6 w-6"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect width="7" height="7" x="3" y="3" rx="1" />
              <rect width="7" height="7" x="14" y="3" rx="1" />
              <rect width="7" height="7" x="14" y="14" rx="1" />
              <rect width="7" height="7" x="3" y="14" rx="1" />
            </svg>
          </div>
          <div>
            <p className="text-xs text-slate-400 font-medium">Categorías Activas</p>
            <p className="text-2xl font-bold text-white tracking-tight">{categories.length}</p>
          </div>
        </div>

        <div className="bg-slate-900/60 border border-slate-800/80 rounded-2xl p-4 flex items-center gap-4">
          <div className="h-12 w-12 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="h-6 w-6"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M18 8h1a4 4 0 0 1 0 8h-1" />
              <path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z" />
              <line x1="6" y1="1" x2="6" y2="4" />
              <line x1="10" y1="1" x2="10" y2="4" />
              <line x1="14" y1="1" x2="14" y2="4" />
            </svg>
          </div>
          <div>
            <p className="text-xs text-slate-400 font-medium">Platos Registrados</p>
            <p className="text-2xl font-bold text-white tracking-tight">{totalDishes}</p>
          </div>
        </div>

        <div className="bg-slate-900/60 border border-slate-800/80 rounded-2xl p-4 flex items-center gap-4">
          <div className="h-12 w-12 rounded-xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center text-purple-400">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="h-6 w-6"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M20 6 9 17l-5-5" />
            </svg>
          </div>
          <div>
            <p className="text-xs text-slate-400 font-medium">ID Restaurante</p>
            <p className="text-xs font-mono font-semibold text-slate-300 truncate max-w-[170px]" title={restaurantId}>
              {restaurantId.substring(0, 13)}...
            </p>
          </div>
        </div>
      </div>

      {/* Alerta de Error de Conexión */}
      {error && (
        <div className="bg-red-500/10 border border-red-500/30 rounded-2xl p-4 flex items-start gap-3 text-red-300">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="h-5 w-5 text-red-400 shrink-0 mt-0.5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
          <div className="flex-1">
            <p className="text-sm font-semibold text-red-200">Error al cargar datos del restaurante</p>
            <p className="text-xs text-red-400/90 mt-0.5">{error}</p>
          </div>
          <button
            onClick={() => fetchCategories(true)}
            className="px-3 py-1 bg-red-500/20 hover:bg-red-500/30 text-red-300 rounded-lg text-xs font-medium transition"
          >
            Reintentar
          </button>
        </div>
      )}

      {/* Sección Principal de 2 Columnas */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Columna Izquierda: Formularios */}
        <div className="lg:col-span-5 space-y-6">
          {/* Formulario 1: Crear Categoría */}
          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 shadow-xl relative backdrop-blur-sm">
            <div className="flex items-center gap-3 mb-5">
              <div className="h-8 w-8 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  className="h-4 w-4"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 5v14" />
                  <path d="M5 12h14" />
                </svg>
              </div>
              <div>
                <h2 className="text-base font-bold text-white">Nueva Categoría</h2>
                <p className="text-xs text-slate-400">Agrupa tus platos en el menú</p>
              </div>
            </div>

            {categoryMsg && (
              <div
                className={`mb-4 p-3 rounded-xl text-xs font-medium flex items-center gap-2 ${
                  categoryMsg.type === 'success'
                    ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                    : 'bg-red-500/10 text-red-400 border border-red-500/20'
                }`}
              >
                <span>{categoryMsg.text}</span>
              </div>
            )}

            <form onSubmit={handleCreateCategory} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Nombre de la Categoría <span className="text-emerald-400">*</span>
                </label>
                <input
                  type="text"
                  value={categoryName}
                  onChange={(e) => setCategoryName(e.target.value)}
                  placeholder="Ej. Entradas, Bebidas, Fuertes..."
                  required
                  className="w-full bg-slate-950 border border-slate-800 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none transition"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Orden de Visualización
                </label>
                <input
                  type="number"
                  value={categoryOrder}
                  onChange={(e) => setCategoryOrder(e.target.value === '' ? '' : Number(e.target.value))}
                  placeholder="0"
                  min="0"
                  className="w-full bg-slate-950 border border-slate-800 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none transition"
                />
                <span className="text-[11px] text-slate-500 mt-1 block">
                  Número menor aparece primero en el menú digital.
                </span>
              </div>

              <button
                type="submit"
                disabled={isSubmittingCategory}
                className="w-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-semibold py-2.5 px-4 rounded-xl transition flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20 active:scale-[0.98]"
              >
                {isSubmittingCategory ? (
                  <>
                    <svg className="animate-spin h-4 w-4 text-white" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                    </svg>
                    <span>Guardando categoría...</span>
                  </>
                ) : (
                  <>
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M5 12h14" />
                      <path d="M12 5v14" />
                    </svg>
                    <span>Crear Categoría</span>
                  </>
                )}
              </button>
            </form>
          </div>

          {/* Formulario 2: Crear Plato */}
          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 shadow-xl relative backdrop-blur-sm">
            <div className="flex items-center gap-3 mb-5">
              <div className="h-8 w-8 rounded-lg bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  className="h-4 w-4"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 5v14" />
                  <path d="M5 12h14" />
                </svg>
              </div>
              <div>
                <h2 className="text-base font-bold text-white">Nuevo Plato</h2>
                <p className="text-xs text-slate-400">Añade un plato o bebida a tu menú</p>
              </div>
            </div>

            {dishMsg && (
              <div
                className={`mb-4 p-3 rounded-xl text-xs font-medium flex items-center gap-2 ${
                  dishMsg.type === 'success'
                    ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                    : 'bg-red-500/10 text-red-400 border border-red-500/20'
                }`}
              >
                <span>{dishMsg.text}</span>
              </div>
            )}

            {categories.length === 0 ? (
              <div className="bg-slate-950/60 border border-dashed border-slate-800 rounded-xl p-4 text-center">
                <p className="text-xs text-slate-400">
                  Primero debes crear al menos una <strong className="text-emerald-400">categoría</strong> para poder registrar platos.
                </p>
              </div>
            ) : (
              <form onSubmit={handleCreateDish} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Categoría Destino <span className="text-emerald-400">*</span>
                  </label>
                  <select
                    value={dishCategoryId}
                    onChange={(e) => setDishCategoryId(e.target.value)}
                    required
                    className="w-full bg-slate-950 border border-slate-800 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none transition"
                  >
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id} className="bg-slate-900 text-white">
                        {cat.name} (Orden: #{cat.order})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Nombre del Plato <span className="text-emerald-400">*</span>
                  </label>
                  <input
                    type="text"
                    value={dishName}
                    onChange={(e) => setDishName(e.target.value)}
                    placeholder="Ej. Hamburguesa Doble Queso"
                    required
                    className="w-full bg-slate-950 border border-slate-800 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none transition"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Precio (COP) <span className="text-emerald-400">*</span>
                  </label>
                  <div className="relative">
                    <span className="absolute left-3.5 top-2.5 text-slate-500 text-sm font-semibold">$</span>
                    <input
                      type="number"
                      value={dishPrice}
                      onChange={(e) => setDishPrice(e.target.value === '' ? '' : Number(e.target.value))}
                      placeholder="25000"
                      min="0"
                      step="100"
                      required
                      className="w-full bg-slate-950 border border-slate-800 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 rounded-xl pl-8 pr-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none transition"
                    />
                  </div>
                </div>

                <OfferFields
                  price={dishPrice}
                  compareAt={dishCompareAt}
                  onCompareAtChange={setDishCompareAt}
                  recommended={dishRecommended}
                  onRecommendedChange={setDishRecommended}
                  disabled={isSubmittingDish}
                />

                {stockEnabled && <StockFormFields
                  trackStock={dishTrackStock}
                  onTrackStockChange={setDishTrackStock}
                  quantity={dishStock}
                  onQuantityChange={setDishStock}
                  threshold={dishThreshold}
                  onThresholdChange={setDishThreshold}
                  disabled={isSubmittingDish}
                />}

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Descripción (Opcional)
                  </label>
                  <textarea
                    value={dishDescription}
                    onChange={(e) => setDishDescription(e.target.value)}
                    placeholder="Detalla los ingredientes o características especiales..."
                    rows={2}
                    className="w-full bg-slate-950 border border-slate-800 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none transition resize-none"
                  />
                </div>

                <DishImageField value={dishImage} onChange={setDishImage} disabled={isSubmittingDish} />

                <button
                  type="submit"
                  disabled={isSubmittingDish}
                  className="w-full bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-semibold py-2.5 px-4 rounded-xl transition flex items-center justify-center gap-2 shadow-lg shadow-blue-600/20 active:scale-[0.98]"
                >
                  {isSubmittingDish ? (
                    <>
                      <svg className="animate-spin h-4 w-4 text-white" viewBox="0 0 24 24" fill="none">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                      </svg>
                      <span>Guardando plato...</span>
                    </>
                  ) : (
                    <>
                      <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M5 12h14" />
                        <path d="M12 5v14" />
                      </svg>
                      <span>Crear Plato</span>
                    </>
                  )}
                </button>
              </form>
            )}
          </div>
        </div>

        {/* Columna Derecha: Vista del Menú y Categorías */}
        <div className="lg:col-span-7 space-y-6">
          {/* Toolbar: buscador, categoría y disponibilidad (filtran en tiempo real) */}
          {categories.length > 0 && (
            <div className="flex flex-wrap items-center gap-4 mb-6" role="search" aria-label="Filtrar platos del menú">
              <div className="relative min-w-[220px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Escape' && setSearchQuery('')}
                  placeholder="Buscar platos o descripciones..."
                  aria-label="Buscar platos o descripciones"
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 py-2.5 pl-9 pr-9 text-sm text-white placeholder-slate-500 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 [&::-webkit-search-cancel-button]:hidden"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Borrar búsqueda"
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-500 transition hover:bg-slate-800 hover:text-slate-200"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <select
                value={categoryFilter}
                onChange={(e) => setSelectedCategoryFilter(e.target.value)}
                aria-label="Filtrar por categoría"
                className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-sm text-white outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
              >
                <option value="ALL">Todas las categorías</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-1.5" role="group" aria-label="Filtrar por disponibilidad">
                {STATUS_FILTERS.map(({ value, label }) => {
                  const active = statusFilter === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setStatusFilter(value)}
                      aria-pressed={active}
                      className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                        active
                          ? value === 'OUT_OF_STOCK'
                            ? 'border-rose-500/40 bg-rose-500/15 text-rose-400'
                            : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400'
                          : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                      }`}
                    >
                      {label}
                      <span className="ml-1.5 font-mono opacity-70">{statusCounts[value]}</span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setOnlyRecommended((v) => !v)}
                  aria-pressed={onlyRecommended}
                  title="Ver solo los productos que el asistente puede sugerir"
                  className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                    onlyRecommended
                      ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                      : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                  }`}
                >
                  ⭐ Recomendados
                  <span className="ml-1.5 font-mono opacity-70">{recommendedCount}</span>
                </button>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <span>Estructura del Menú</span>
              <span className="text-xs px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 font-mono">
                {categories.length} {categories.length === 1 ? 'categoría' : 'categorías'}
              </span>
            </h2>
            {isFiltering && (
              <p className="text-xs text-slate-400" aria-live="polite">
                {visibleDishes} de {totalDishes} {totalDishes === 1 ? 'plato' : 'platos'}
              </p>
            )}
          </div>

          {loading && categories.length === 0 ? (
            <div className="space-y-4">
              {[1, 2].map((i) => (
                <div key={i} className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5 animate-pulse space-y-4">
                  <div className="h-5 bg-slate-800 rounded w-1/3" />
                  <div className="space-y-2">
                    <div className="h-16 bg-slate-800/60 rounded-xl" />
                    <div className="h-16 bg-slate-800/60 rounded-xl" />
                  </div>
                </div>
              ))}
            </div>
          ) : categories.length === 0 ? (
            <div className="bg-slate-900/40 border-2 border-dashed border-slate-800 rounded-3xl p-12 text-center space-y-4">
              <div className="h-16 w-16 mx-auto rounded-2xl bg-slate-800/80 border border-slate-700 flex items-center justify-center text-slate-400">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  className="h-8 w-8"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2" />
                  <path d="M7 2v20" />
                  <path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7" />
                </svg>
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-200">No hay categorías en el menú</h3>
                <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                  Comienza creando tu primera categoría en el formulario de la izquierda (ej. &quot;Entradas&quot; o &quot;Bebidas&quot;).
                </p>
              </div>
            </div>
          ) : filteredMenu.length === 0 ? (
            <div className="bg-slate-900/40 border-2 border-dashed border-slate-800 rounded-3xl p-10 text-center space-y-3">
              <div className="h-12 w-12 mx-auto rounded-2xl bg-slate-800/80 border border-slate-700 flex items-center justify-center text-slate-400">
                <Search className="h-5 w-5" aria-hidden />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-200">Ningún plato coincide con los filtros</h3>
                <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                  {query ? <>No encontramos &quot;{searchQuery.trim()}&quot; con los filtros actuales.</> : 'Prueba con otra categoría o disponibilidad.'}
                </p>
              </div>
              <button
                type="button"
                onClick={clearFilters}
                className="px-4 py-2 rounded-xl text-xs font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 hover:bg-emerald-500/20 transition"
              >
                Limpiar filtros
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              {filteredMenu.map((category) => (
                <section
                  key={category.id}
                  className="bg-slate-900/80 border border-slate-800/90 rounded-2xl p-5 shadow-lg backdrop-blur-sm space-y-4 transition hover:border-slate-700"
                >
                  {/* Encabezado de la Categoría */}
                  <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                    <div className="flex items-center gap-3">
                      <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                        #{category.order}
                      </span>
                      <h3 className="font-bold text-white text-base md:text-lg">
                        {category.name}
                      </h3>
                      <span className="text-xs text-slate-400 font-medium">
                        ({isFiltering ? `${category.items.length} de ` : ''}{category.totalItems} {category.totalItems === 1 ? 'plato' : 'platos'})
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={deletingCatId === category.id}
                      // La categoría original: el aviso debe contar todos sus platos, no solo los filtrados
                      onClick={() => handleDeleteCategory(category.source)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition disabled:opacity-50"
                      title="Eliminar categoría"
                    >
                      {deletingCatId === category.id ? (
                        <svg className="animate-spin h-4 w-4 text-rose-400" viewBox="0 0 24 24" fill="none">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                        </svg>
                      ) : (
                        <svg
                          xmlns="http://www.w3.org/2000/svg"
                          className="h-4 w-4"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M3 6h18" />
                          <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                          <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                        </svg>
                      )}
                    </button>
                  </div>

                  {/* Listado de Platos */}
                  {category.items.length === 0 ? (
                    <div className="p-4 rounded-xl bg-slate-950/40 border border-dashed border-slate-800 text-center">
                      <p className="text-xs text-slate-500 italic">
                        Esta categoría aún no contiene platos. Puedes crear uno usando el formulario.
                      </p>
                    </div>
                  ) : (
                    <div className="grid gap-2.5">
                      {category.items.map((item) => {
                        const isAvailable = item.isAvailable !== false;
                        // Agotado por stock del día: solo se ve ese indicador (no "Disponible" a la vez)
                        const soldOutByStock = Boolean(item.trackStock) && (item.stockQuantity ?? 0) <= 0;
                        const isToggling = togglingItemId === item.id;
                        const isDeleting = deletingItemId === item.id;
                        const isUploadingImage = uploadingImageId === item.id;

                        return (
                          <article
                            key={item.id}
                            className={`bg-slate-950/80 border rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition ${
                              isAvailable
                                ? 'border-slate-800/80 hover:border-slate-700'
                                : 'border-rose-950/50 bg-slate-950/40 opacity-70'
                            }`}
                          >
                            <div className="flex flex-1 min-w-0 items-start gap-3">
                            <button
                              type="button"
                              onClick={() => openImagePicker(item)}
                              disabled={isUploadingImage}
                              className="group relative h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-slate-800 bg-slate-900 disabled:cursor-wait"
                              title={item.imageUrl ? 'Cambiar foto' : 'Subir foto'}
                              aria-label={item.imageUrl ? `Cambiar foto de ${item.name}` : `Subir foto de ${item.name}`}
                            >
                              {item.imageUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element -- fotos locales (/uploads) o URLs externas importadas
                                <img src={item.imageUrl} alt="" className="h-full w-full object-cover" />
                              ) : (
                                <span className="flex h-full w-full items-center justify-center text-slate-600">
                                  <ImageIcon className="h-5 w-5" />
                                </span>
                              )}
                              <span
                                className={`absolute inset-0 flex items-center justify-center bg-slate-950/60 text-white transition ${
                                  isUploadingImage ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                                }`}
                              >
                                {isUploadingImage ? (
                                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                                ) : (
                                  <Camera className="h-4 w-4" />
                                )}
                              </span>
                            </button>

                            <div className="space-y-1 flex-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h4 className="font-semibold text-slate-100 text-sm">{item.name}</h4>

                                {!soldOutByStock && (
                                <button
                                  type="button"
                                  disabled={isToggling}
                                  onClick={() => handleToggleAvailability(item)}
                                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold transition active:scale-95 disabled:opacity-50 ${
                                    isAvailable
                                      ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 hover:bg-emerald-500/20'
                                      : 'bg-rose-500/10 text-rose-400 border border-rose-500/20 hover:bg-rose-500/20'
                                  }`}
                                  title="Haz clic para cambiar disponibilidad"
                                >
                                  {isToggling ? (
                                    <span className="animate-spin h-2 w-2 rounded-full border border-current border-t-transparent" />
                                  ) : (
                                    <span
                                      className={`h-1.5 w-1.5 rounded-full ${
                                        isAvailable ? 'bg-emerald-400' : 'bg-rose-400'
                                      }`}
                                    />
                                  )}
                                  <span>{isAvailable ? 'Disponible' : 'Agotado'}</span>
                                </button>
                                )}
                                {item.isRecommended && (
                                  <span
                                    className="inline-flex items-center rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-300"
                                    title="El asistente puede sugerirlo"
                                  >
                                    ⭐ Recomendado
                                  </span>
                                )}
                              </div>

                              {/* Stock del día en un toque (sin abrir el formulario) */}
                              {stockEnabled && <StockQuickControls item={item} token={token} onUpdated={applyStockUpdate} />}

                              {item.description && (
                                <p className="text-xs text-slate-400 leading-relaxed max-w-md">
                                  {item.description}
                                </p>
                              )}
                            </div>
                            </div>

                            <div className="flex items-center justify-between sm:justify-end gap-3 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-800">
                              <span className="flex flex-col items-end">
                                {typeof item.compareAtPrice === 'number' && item.compareAtPrice > item.price && (
                                  <span className="text-[11px] font-mono text-slate-500 line-through">
                                    ${item.compareAtPrice.toLocaleString('es-CO')}
                                  </span>
                                )}
                                <span className="text-sm font-extrabold text-emerald-400 font-mono">
                                  ${item.price.toLocaleString('es-CO')} COP
                                </span>
                              </span>

                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openImagePicker(item)}
                                  disabled={isUploadingImage}
                                  className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-800 transition disabled:opacity-50"
                                  title={item.imageUrl ? 'Cambiar foto' : 'Subir foto'}
                                >
                                  {isUploadingImage ? (
                                    <span className="block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                                  ) : (
                                    <Camera className="h-3.5 w-3.5" />
                                  )}
                                </button>

                                <button
                                  type="button"
                                  onClick={() => openEditModal(item)}
                                  className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-800 transition"
                                  title="Editar plato"
                                >
                                  <svg
                                    xmlns="http://www.w3.org/2000/svg"
                                    className="h-3.5 w-3.5"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  >
                                    <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                                    <path d="m15 5 4 4" />
                                  </svg>
                                </button>

                                <button
                                  type="button"
                                  disabled={isDeleting}
                                  onClick={() => handleDeleteItem(item)}
                                  className="p-1.5 rounded-lg bg-slate-900 hover:bg-rose-500/10 text-slate-400 hover:text-rose-400 border border-slate-800 transition disabled:opacity-50"
                                  title="Eliminar plato"
                                >
                                  {isDeleting ? (
                                    <svg className="animate-spin h-3.5 w-3.5 text-rose-400" viewBox="0 0 24 24" fill="none">
                                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                                    </svg>
                                  ) : (
                                    <svg
                                      xmlns="http://www.w3.org/2000/svg"
                                      className="h-3.5 w-3.5"
                                      viewBox="0 0 24 24"
                                      fill="none"
                                      stroke="currentColor"
                                      strokeWidth="2"
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                    >
                                      <path d="M3 6h18" />
                                      <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                                      <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                                    </svg>
                                  )}
                                </button>
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Modal de Edición de Plato */}
      {editingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm transition-opacity"
            onClick={() => setEditingItem(null)}
          />

          <div className="relative w-full max-w-lg bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl overflow-hidden z-10 animate-in fade-in zoom-in-95 duration-200">
            <div className="p-5 border-b border-slate-800 flex items-center justify-between bg-slate-900/90">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-lg bg-blue-500/10 text-blue-400 flex items-center justify-center font-bold text-xs border border-blue-500/20">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="h-4 w-4"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                    <path d="m15 5 4 4" />
                  </svg>
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">Editar Plato</h3>
                  <p className="text-xs text-slate-400">Modifica los datos del plato</p>
                </div>
              </div>

              <button
                onClick={() => setEditingItem(null)}
                className="h-8 w-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center text-sm transition"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="p-6 space-y-4">
              {editError && (
                <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-xs font-medium">
                  {editError}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Nombre del Plato <span className="text-emerald-400">*</span>
                </label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  required
                  className="w-full bg-slate-950 border border-slate-800 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 rounded-xl px-3.5 py-2 text-sm text-white outline-none transition"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Precio (COP) <span className="text-emerald-400">*</span>
                  </label>
                  <input
                    type="number"
                    value={editPrice}
                    onChange={(e) => setEditPrice(e.target.value === '' ? '' : Number(e.target.value))}
                    required
                    min="0"
                    step="100"
                    className="w-full bg-slate-950 border border-slate-800 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 rounded-xl px-3.5 py-2 text-sm text-white outline-none transition"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Categoría <span className="text-emerald-400">*</span>
                  </label>
                  <select
                    value={editCategoryId}
                    onChange={(e) => setEditCategoryId(e.target.value)}
                    required
                    className="w-full bg-slate-950 border border-slate-800 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 rounded-xl px-3.5 py-2 text-sm text-white outline-none transition"
                  >
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id} className="bg-slate-900 text-white">
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <OfferFields
                price={editPrice}
                compareAt={editCompareAt}
                onCompareAtChange={setEditCompareAt}
                recommended={editRecommended}
                onRecommendedChange={setEditRecommended}
                disabled={isSubmittingEdit}
              />

              {stockEnabled && <StockFormFields
                trackStock={editTrackStock}
                onTrackStockChange={setEditTrackStock}
                quantity={editStock}
                onQuantityChange={setEditStock}
                threshold={editThreshold}
                onThresholdChange={setEditThreshold}
                disabled={isSubmittingEdit}
              />}

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Descripción
                </label>
                <textarea
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  rows={2}
                  className="w-full bg-slate-950 border border-slate-800 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 rounded-xl px-3.5 py-2 text-sm text-white outline-none transition resize-none"
                />
              </div>

              <DishImageField
                value={editImage}
                onChange={setEditImage}
                currentImageUrl={editingItem.imageUrl}
                disabled={isSubmittingEdit}
              />

              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-950/60 border border-slate-800">
                <div>
                  <p className="text-xs font-semibold text-white">Disponibilidad en el Menú</p>
                  <p className="text-[11px] text-slate-400">
                    {editIsAvailable ? 'Visible y disponible para ordenar' : 'Marcado como agotado'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditIsAvailable(!editIsAvailable)}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
                    editIsAvailable
                      ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                      : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                  }`}
                >
                  {editIsAvailable ? '✓ Disponible' : '✕ Agotado'}
                </button>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingItem(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white bg-slate-800 transition"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingEdit}
                  className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 transition shadow-lg shadow-blue-600/20 flex items-center gap-2"
                >
                  {isSubmittingEdit ? (
                    <>
                      <svg className="animate-spin h-3.5 w-3.5 text-white" viewBox="0 0 24 24" fill="none">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                      </svg>
                      <span>Guardando...</span>
                    </>
                  ) : (
                    <span>Guardar Cambios</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
