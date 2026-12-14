import { useCallback, useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Download, Eye, Plus, Search, Sparkles, Trash2, Upload } from 'lucide-react';
import { DietaryBadge } from '../../components/ui/DietaryBadge';
import { ModalDialog } from '../../components/ui/ModalDialog';
import { useAuth } from '../../context/AuthContext';
import { fetchPublishedMenu } from '../../lib/menuData';
import { formatPaise, rupeesToPaise } from '../../lib/money';
import { invokeEdgeFunction, supabase } from '../../lib/supabase';
import type { Category, DietaryType, KitchenStation, Language, MenuItem, MenuTranslationRecord } from '../../types/domain';

export function MenuManagerPanel() {
  const { profile } = useAuth();
  const [categories, setCategories] = useState<Category[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [stations, setStations] = useState<KitchenStation[]>([]);
  const [pendingTranslations, setPendingTranslations] = useState<MenuTranslationRecord[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [menuSearch, setMenuSearch] = useState('');
  const [menuFilter, setMenuFilter] = useState<'all' | 'available' | 'disabled' | 'archived'>('all');

  // New Category form
  const [catSlug, setCatSlug] = useState('');
  const [catNameEn, setCatNameEn] = useState('');
  const [catNameTe, setCatNameTe] = useState('');
  const [catNameHi, setCatNameHi] = useState('');

  // Dish modal form
  const [dishModalOpen, setDishModalOpen] = useState(false);
  const [editingDish, setEditingDish] = useState<MenuItem | null>(null);
  const [sku, setSku] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [stationId, setStationId] = useState('');
  const [priceRupees, setPriceRupees] = useState('');
  const [dietType, setDietType] = useState<DietaryType>('veg');
  const [allergensCsv, setAllergensCsv] = useState('');
  const [ingredientsCsv, setIngredientsCsv] = useState('');
  const [titleEn, setTitleEn] = useState('');
  const [titleTe, setTitleTe] = useState('');
  const [titleHi, setTitleHi] = useState('');
  const [descEn, setDescEn] = useState('');
  const [descTe, setDescTe] = useState('');
  const [descHi, setDescHi] = useState('');
  const [isPopular, setIsPopular] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  const loadAll = useCallback(async () => {
    const bundle = await fetchPublishedMenu(true);
    setCategories(bundle.categories);
    setItems(bundle.items);
    if (!supabase) return;
    const [stRes, pendRes] = await Promise.all([
      supabase.from('kitchen_stations').select('*').order('sort_order'),
      supabase.from('menu_translations').select('*').eq('translation_status', 'pending_approval'),
    ]);
    if (stRes.data) setStations(stRes.data as KitchenStation[]);
    if (pendRes.data) setPendingTranslations(pendRes.data as MenuTranslationRecord[]);
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !catSlug.trim() || !catNameEn.trim()) return;
    const { data: cat, error } = await supabase
      .from('categories')
      .insert({ slug: catSlug.trim().toLowerCase(), sort_order: categories.length + 1, is_active: true })
      .select()
      .single();

    if (error || !cat) {
      setFeedback(error?.message ?? 'Failed to create category.');
      return;
    }

    const rows = [
      { entity_type: 'category', entity_id: cat.id, language_code: 'en', title: catNameEn.trim(), description: '', translation_status: 'approved' },
      ...(catNameTe.trim() ? [{ entity_type: 'category', entity_id: cat.id, language_code: 'te', title: catNameTe.trim(), description: '', translation_status: 'approved' }] : []),
      ...(catNameHi.trim() ? [{ entity_type: 'category', entity_id: cat.id, language_code: 'hi', title: catNameHi.trim(), description: '', translation_status: 'approved' }] : []),
    ];
    await supabase.from('menu_translations').upsert(rows, { onConflict: 'entity_type,entity_id,language_code' });

    setCatSlug('');
    setCatNameEn('');
    setCatNameTe('');
    setCatNameHi('');
    setFeedback('Category created and published.');
    await loadAll();
  };

  const openNewDish = () => {
    setEditingDish(null);
    setSku(`DISH-${items.length + 101}`);
    setCategoryId(categories[0]?.id ?? '');
    setStationId(stations[0]?.id ?? '');
    setPriceRupees('');
    setDietType('veg');
    setAllergensCsv('');
    setIngredientsCsv('');
    setTitleEn('');
    setTitleTe('');
    setTitleHi('');
    setDescEn('');
    setDescTe('');
    setDescHi('');
    setIsPopular(false);
    setDishModalOpen(true);
  };

  const openEditDish = (dish: MenuItem) => {
    setEditingDish(dish);
    setSku(dish.sku);
    setCategoryId(dish.category_id);
    setStationId(dish.kitchen_station_id ?? '');
    setPriceRupees((dish.price_paise / 100).toFixed(2));
    setDietType(dish.dietary_type);
    setAllergensCsv(dish.allergens.join(', '));
    setIngredientsCsv(dish.ingredients.join(', '));
    setTitleEn(dish.titles.en ?? '');
    setTitleTe(dish.titles.te ?? '');
    setTitleHi(dish.titles.hi ?? '');
    setDescEn(dish.descriptions.en ?? '');
    setDescTe(dish.descriptions.te ?? '');
    setDescHi(dish.descriptions.hi ?? '');
    setIsPopular(dish.is_popular);
    setDishModalOpen(true);
  };

  const handleSaveDish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !categoryId || !titleEn.trim()) return;
    const pricePaise = rupeesToPaise(priceRupees);
    const allergens = allergensCsv.split(',').map((s) => s.trim()).filter(Boolean);
    const ingredients = ingredientsCsv.split(',').map((s) => s.trim()).filter(Boolean);

    let dishId = editingDish?.id;
    if (editingDish) {
      const { error } = await supabase
        .from('menu_items')
        .update({
          category_id: categoryId,
          kitchen_station_id: stationId || null,
          sku: sku.trim(),
          price_paise: pricePaise,
          dietary_type: dietType,
          allergens,
          ingredients,
          is_popular: isPopular,
        })
        .eq('id', editingDish.id);
      if (error) {
        setFeedback(error.message);
        return;
      }
    } else {
      const { data: created, error } = await supabase
        .from('menu_items')
        .insert({
          category_id: categoryId,
          kitchen_station_id: stationId || null,
          sku: sku.trim(),
          price_paise: pricePaise,
          dietary_type: dietType,
          allergens,
          ingredients,
          is_popular: isPopular,
          is_available: true,
          sort_order: items.length + 1,
        })
        .select()
        .single();
      if (error || !created) {
        setFeedback(error?.message ?? 'Dish creation failed');
        return;
      }
      dishId = created.id;
    }

    if (dishId) {
      const transRows = [
        { entity_type: 'menu_item', entity_id: dishId, language_code: 'en', title: titleEn.trim(), description: descEn.trim(), translation_status: 'approved' },
        ...(titleTe.trim() ? [{ entity_type: 'menu_item', entity_id: dishId, language_code: 'te', title: titleTe.trim(), description: descTe.trim(), translation_status: 'approved' }] : []),
        ...(titleHi.trim() ? [{ entity_type: 'menu_item', entity_id: dishId, language_code: 'hi', title: titleHi.trim(), description: descHi.trim(), translation_status: 'approved' }] : []),
      ];
      await supabase.from('menu_translations').upsert(transRows, { onConflict: 'entity_type,entity_id,language_code' });
    }

    setDishModalOpen(false);
    setFeedback('Menu item saved and live on customer QR menu.');
    await loadAll();
  };

  const handleToggleAvailability = async (dish: MenuItem) => {
    if (!supabase) return;
    await supabase.from('menu_items').update({ is_available: !dish.is_available }).eq('id', dish.id);
    await loadAll();
  };

  const handleArchiveDish = async (dish: MenuItem) => {
    if (!supabase) return;
    await supabase.from('menu_items').update({ is_archived: !dish.is_archived }).eq('id', dish.id);
    await loadAll();
  };

  const handleUploadDishImage = async (dishId: string, file: File) => {
    if (!supabase) return;
    setUploadingImage(true);
    const ext = file.name.split('.').pop() ?? 'jpg';
    const path = `dishes/${dishId}/${Date.now()}.${ext}`;
    const { error: upErr } = await supabase.storage.from('menu-media').upload(path, file, { upsert: true });
    if (upErr) {
      setFeedback(upErr.message);
      setUploadingImage(false);
      return;
    }
    const { data: pub } = supabase.storage.from('menu-media').getPublicUrl(path);
    await supabase.from('menu_item_images').insert({
      menu_item_id: dishId,
      storage_path: path,
      public_url: pub.publicUrl,
      alt_text: editingDish?.titles.en ?? 'Dish photo',
      is_primary: true,
    });
    setUploadingImage(false);
    setFeedback('Food photo uploaded to Supabase Storage.');
    await loadAll();
  };

  const handleRequestAiTranslation = async (dish: MenuItem, targetLang: Language) => {
    const res = await invokeEdgeFunction<{ message?: string; status?: string }>('ai-assistant', {
      action: 'translate_menu',
      entity_type: 'menu_item',
      entity_id: dish.id,
      title_en: dish.titles.en,
      description_en: dish.descriptions.en ?? '',
      target_language: targetLang,
    });
    setFeedback(res.error ?? 'AI translation saved as pending owner approval.');
    await loadAll();
  };

  const handleApproveTranslation = async (tr: MenuTranslationRecord, approved: boolean) => {
    if (!supabase || !profile) return;
    await supabase
      .from('menu_translations')
      .update({
        translation_status: approved ? 'approved' : 'rejected',
        approved_by: profile.id,
        approved_at: new Date().toISOString(),
      })
      .eq('id', tr.id);
    await loadAll();
  };

  const handleCategoryMove = async (category: Category, direction: -1 | 1) => {
    if (!supabase) return;
    const ordered = [...categories].sort((a, b) => a.sort_order - b.sort_order);
    const index = ordered.findIndex((item) => item.id === category.id);
    const swapIndex = index + direction;
    if (swapIndex < 0 || swapIndex >= ordered.length) return;
    await supabase.from('categories').update({ sort_order: ordered[swapIndex].sort_order }).eq('id', category.id);
    await supabase.from('categories').update({ sort_order: category.sort_order }).eq('id', ordered[swapIndex].id);
    await loadAll();
  };

  const handleDeleteCategory = async (category: Category) => {
    if (!supabase) return;
    if (items.some((item) => item.category_id === category.id)) {
      setFeedback('Move or archive all dishes in this category before deleting it.');
      return;
    }
    if (!window.confirm(`Delete category "${category.titles.en}"?`)) return;
    const { error } = await supabase.from('categories').delete().eq('id', category.id);
    setFeedback(error?.message ?? 'Category deleted.');
    await loadAll();
  };

  const handleEditCategory = async (category: Category) => {
    if (!supabase) return;
    const nextName = window.prompt('Category name (English)', category.titles.en ?? '');
    if (!nextName?.trim()) return;
    const { error: transError } = await supabase
      .from('menu_translations')
      .upsert({
        entity_type: 'category',
        entity_id: category.id,
        language_code: 'en',
        title: nextName.trim(),
        description: '',
        translation_status: 'approved',
      }, { onConflict: 'entity_type,entity_id,language_code' });
    setFeedback(transError?.message ?? 'Category updated.');
    await loadAll();
  };

  const handleMoveDish = async (dish: MenuItem, direction: -1 | 1) => {
    if (!supabase) return;
    const ordered = items
      .filter((item) => item.category_id === dish.category_id)
      .sort((a, b) => a.sort_order - b.sort_order);
    const index = ordered.findIndex((item) => item.id === dish.id);
    const swapIndex = index + direction;
    if (swapIndex < 0 || swapIndex >= ordered.length) return;
    await supabase.from('menu_items').update({ sort_order: ordered[swapIndex].sort_order }).eq('id', dish.id);
    await supabase.from('menu_items').update({ sort_order: dish.sort_order }).eq('id', ordered[swapIndex].id);
    await loadAll();
  };

  const parseCsv = (text: string): string[][] => {
    const rows: string[][] = [];
    let row: string[] = [];
    let value = '';
    let quoted = false;
    for (let index = 0; index < text.length; index += 1) {
      const char = text[index];
      if (char === '"') {
        if (quoted && text[index + 1] === '"') {
          value += '"';
          index += 1;
        } else {
          quoted = !quoted;
        }
      } else if (char === ',' && !quoted) {
        row.push(value.trim());
        value = '';
      } else if ((char === '\n' || char === '\r') && !quoted) {
        if (char === '\r' && text[index + 1] === '\n') index += 1;
        row.push(value.trim());
        if (row.some((cell) => cell.length > 0)) rows.push(row);
        row = [];
        value = '';
      } else {
        value += char;
      }
    }
    row.push(value.trim());
    if (row.some((cell) => cell.length > 0)) rows.push(row);
    return rows;
  };

  const handleCsvImport = async (file: File) => {
    if (!supabase) return;
    const text = await file.text();
    const rows = parseCsv(text);
    if (rows.length < 2) {
      setFeedback('The CSV is empty or missing menu rows.');
      return;
    }
    const headers = rows[0].map((header) => header.toLowerCase().replace(/\s+/g, '_'));
    const required = ['category', 'item_name', 'price', 'food_type', 'is_available'];
    if (!required.every((header) => headers.includes(header))) {
      setFeedback('CSV headers do not match the download template.');
      return;
    }
    let imported = 0;
    let skipped = 0;
    for (const row of rows.slice(1)) {
      const record = Object.fromEntries(headers.map((header, index) => [header, row[index] ?? '']));
      const categoryName = record.category?.trim();
      const itemName = record.item_name?.trim();
      const priceRupees = Number.parseFloat(record.price ?? '');
      if (!categoryName || !itemName || !Number.isFinite(priceRupees) || priceRupees < 0) {
        skipped += 1;
        continue;
      }
      const slug = categoryName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || `category-${categories.length + imported + 1}`;
      let category = categories.find((item) => item.slug === slug);
      if (!category) {
        const { data: created, error } = await supabase
          .from('categories')
          .insert({ slug, sort_order: categories.length + 1, is_active: true })
          .select()
          .single();
        if (error || !created) {
          skipped += 1;
          continue;
        }
        await supabase.from('menu_translations').insert({
          entity_type: 'category',
          entity_id: created.id,
          language_code: 'en',
          title: categoryName,
          description: '',
          translation_status: 'approved',
        });
        category = { id: created.id, slug, sort_order: categories.length + 1, is_active: true, titles: { en: categoryName }, descriptions: { en: '' } };
      }
      const foodType = ['veg', 'non_veg', 'vegan', 'egg'].includes(record.food_type)
        ? record.food_type
        : 'veg';
      const isAvailable = !['false', '0', 'no', 'disabled'].includes(record.is_available?.toLowerCase());
      const sku = `RK-${String(items.length + imported + 1).padStart(4, '0')}`;
      const { data: createdItem, error } = await supabase
        .from('menu_items')
        .insert({
          category_id: category.id,
          sku,
          price_paise: rupeesToPaise(priceRupees.toFixed(2)),
          dietary_type: foodType,
          allergens: [],
          ingredients: [],
          is_available: isAvailable,
          is_popular: false,
          sort_order: items.length + imported + 1,
        })
        .select()
        .single();
      if (error || !createdItem) {
        skipped += 1;
        continue;
      }
      await supabase.from('menu_translations').insert({
        entity_type: 'menu_item',
        entity_id: createdItem.id,
        language_code: 'en',
        title: itemName,
        description: record.description?.trim() ?? '',
        translation_status: 'approved',
      });
      if (record.image_path?.trim()) {
        await supabase.from('menu_item_images').insert({
          menu_item_id: createdItem.id,
          storage_path: record.image_path.trim(),
          public_url: record.image_path.trim(),
          alt_text: itemName,
          is_primary: true,
          sort_order: 0,
        });
      }
      imported += 1;
    }
    setFeedback(`CSV import complete: ${imported} item(s) imported, ${skipped} incomplete or invalid row(s) skipped.`);
    await loadAll();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold">Menu, Categories & Multilingual Catalog</h2>
          <p className="text-xs text-[#656058]">Changes publish immediately to all QR table menus; past orders preserve price snapshots.</p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setPreviewOpen(true)}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[#141416] bg-white px-4 text-xs font-semibold"
          >
            <Eye className="h-4 w-4" aria-hidden="true" />
            Preview Published
          </button>
          <button
            type="button"
            onClick={openNewDish}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[#141416] px-4 text-xs font-semibold text-[#E6C98B]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add Dish
          </button>
        </div>
      </div>

      {feedback ? (
        <div role="status" className="rounded-xl border border-[#C9A45C] bg-[#F2ECE1] px-4 py-3 text-xs font-semibold">
          {feedback}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#E4DCCD] bg-white p-3">
        <label className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#656058]" aria-hidden="true" />
          <input
            value={menuSearch}
            onChange={(event) => setMenuSearch(event.target.value)}
            placeholder="Search menu items..."
            className="min-h-10 w-full rounded-xl border border-[#E4DCCD] pl-9 pr-3 text-xs"
          />
        </label>
        <select value={menuFilter} onChange={(event) => setMenuFilter(event.target.value as typeof menuFilter)} className="min-h-10 rounded-xl border border-[#E4DCCD] px-3 text-xs">
          <option value="all">All items</option>
          <option value="available">Available</option>
          <option value="disabled">Disabled</option>
          <option value="archived">Archived</option>
        </select>
        <a href="/menu-import-template.csv" download className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[#141416] px-3 text-xs font-semibold">
          <Download className="h-4 w-4" aria-hidden="true" />
          CSV Template
        </a>
        <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl bg-[#141416] px-3 text-xs font-semibold text-[#E6C98B]">
          <Upload className="h-4 w-4" aria-hidden="true" />
          Import CSV
          <input type="file" accept=".csv,text/csv" className="visually-hidden" onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void handleCsvImport(file);
            event.target.value = '';
          }} />
        </label>
      </div>

      {/* Pending AI Translation Approval Queue */}
      {pendingTranslations.length > 0 ? (
        <section className="rounded-2xl border border-amber-300 bg-amber-50 p-4">
          <h3 className="text-sm font-bold text-amber-950">
            AI Translation Suggestions Awaiting Owner Approval ({pendingTranslations.length})
          </h3>
          <ul className="mt-3 space-y-2">
            {pendingTranslations.map((tr) => (
              <li key={tr.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white p-3 text-xs">
                <div>
                  <span className="rounded bg-amber-100 px-2 py-0.5 font-bold uppercase">{tr.language_code}</span>{' '}
                  <strong>{tr.title}</strong>
                  <p className="text-[#656058]">{tr.description}</p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleApproveTranslation(tr, true)}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 font-semibold text-white"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApproveTranslation(tr, false)}
                    className="rounded-lg border border-rose-300 px-3 py-1.5 font-semibold text-rose-800"
                  >
                    Reject
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* Create Category */}
      <form onSubmit={handleCreateCategory} className="grid gap-3 rounded-2xl border border-[#E4DCCD] bg-white p-4 sm:grid-cols-5">
        <input
          type="text"
          required
          placeholder="Slug (e.g. desserts)"
          value={catSlug}
          onChange={(e) => setCatSlug(e.target.value)}
          className="min-h-10 rounded-xl border border-[#E4DCCD] px-3 text-xs"
        />
        <input
          type="text"
          required
          placeholder="Name (English)"
          value={catNameEn}
          onChange={(e) => setCatNameEn(e.target.value)}
          className="min-h-10 rounded-xl border border-[#E4DCCD] px-3 text-xs"
        />
        <input
          type="text"
          placeholder="పేరు (తెలుగు)"
          value={catNameTe}
          onChange={(e) => setCatNameTe(e.target.value)}
          className="min-h-10 rounded-xl border border-[#E4DCCD] px-3 text-xs"
        />
        <input
          type="text"
          placeholder="नाम (हिन्दी)"
          value={catNameHi}
          onChange={(e) => setCatNameHi(e.target.value)}
          className="min-h-10 rounded-xl border border-[#E4DCCD] px-3 text-xs"
        />
        <button type="submit" className="min-h-10 rounded-xl bg-[#C9A45C] text-xs font-semibold text-[#141416]">
          Add Category
        </button>
      </form>

      {categories.length > 0 ? (
        <section className="rounded-2xl border border-[#E4DCCD] bg-white p-4">
          <h3 className="mb-3 text-sm font-bold">Categories</h3>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {[...categories].sort((a, b) => a.sort_order - b.sort_order).map((category) => (
              <div key={category.id} className="flex items-center justify-between gap-2 rounded-xl border border-[#E4DCCD] p-3 text-xs">
                <span className="font-semibold">{category.titles.en}</span>
                <div className="flex gap-1">
                  <button type="button" title="Edit category" onClick={() => handleEditCategory(category)} className="rounded border border-[#E4DCCD] px-2 py-1">Edit</button>
                  <button type="button" title="Move category up" onClick={() => handleCategoryMove(category, -1)} className="rounded border border-[#E4DCCD] p-1.5"><ArrowUp className="h-3 w-3" /></button>
                  <button type="button" title="Move category down" onClick={() => handleCategoryMove(category, 1)} className="rounded border border-[#E4DCCD] p-1.5"><ArrowDown className="h-3 w-3" /></button>
                  <button type="button" title="Delete category" onClick={() => handleDeleteCategory(category)} className="rounded border border-rose-200 p-1.5 text-rose-700"><Trash2 className="h-3 w-3" /></button>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Dishes Table */}
      <div tabIndex={0} role="region" aria-label="Menu items" className="table-wrapper rounded-2xl border border-[#E4DCCD] bg-white">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="bg-[#141416] text-[#E6C98B]">
            <tr>
              <th scope="col" className="px-4 py-3">Dish</th>
              <th scope="col" className="px-4 py-3">Diet</th>
              <th scope="col" className="px-4 py-3">Price</th>
              <th scope="col" className="px-4 py-3">Languages</th>
              <th scope="col" className="px-4 py-3">Status</th>
              <th scope="col" className="px-4 py-3">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F2ECE1]">
            {items.filter((dish) => {
              const searchable = `${dish.titles.en} ${dish.titles.te ?? ''} ${dish.titles.hi ?? ''} ${dish.sku}`.toLowerCase();
              if (menuSearch && !searchable.includes(menuSearch.toLowerCase())) return false;
              if (menuFilter === 'available') return dish.is_available && !dish.is_archived;
              if (menuFilter === 'disabled') return !dish.is_available && !dish.is_archived;
              if (menuFilter === 'archived') return dish.is_archived;
              return true;
            }).map((dish) => (
              <tr key={dish.id} className={dish.is_archived ? 'opacity-50' : ''}>
                <td className="px-4 py-3 font-semibold">
                  <div>{dish.titles.en}</div>
                  <div className="text-[11px] font-normal text-[#656058]">{dish.sku}</div>
                </td>
                <td className="px-4 py-3">
                  <DietaryBadge type={dish.dietary_type} language="en" />
                </td>
                <td className="px-4 py-3 font-bold">{formatPaise(dish.price_paise)}</td>
                <td className="px-4 py-3">
                  <span className="mr-1 rounded bg-stone-100 px-1.5 py-0.5">EN</span>
                  {dish.titles.te ? <span className="mr-1 rounded bg-emerald-100 px-1.5 py-0.5">TE</span> : null}
                  {dish.titles.hi ? <span className="rounded bg-emerald-100 px-1.5 py-0.5">HI</span> : null}
                </td>
                <td className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => handleToggleAvailability(dish)}
                    className={`rounded-full px-2.5 py-0.5 font-semibold ${
                      dish.is_available ? 'bg-emerald-100 text-emerald-900' : 'bg-rose-100 text-rose-900'
                    }`}
                  >
                    {dish.is_available ? 'Available' : 'Disabled'}
                  </button>
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-1.5">
                    <button type="button" title="Move dish up" onClick={() => handleMoveDish(dish, -1)} className="rounded-lg border border-[#E4DCCD] px-2 py-1"><ArrowUp className="h-3 w-3" /></button>
                    <button type="button" title="Move dish down" onClick={() => handleMoveDish(dish, 1)} className="rounded-lg border border-[#E4DCCD] px-2 py-1"><ArrowDown className="h-3 w-3" /></button>
                    <button
                      type="button"
                      onClick={() => openEditDish(dish)}
                      className="rounded-lg border border-[#E4DCCD] px-2.5 py-1 font-semibold hover:bg-[#FAF7F2]"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRequestAiTranslation(dish, 'te')}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#C9A45C]/40 px-2 py-1 text-[11px]"
                      title="Request AI Telugu suggestion"
                    >
                      <Sparkles className="h-3 w-3" aria-hidden="true" />
                      AI TE
                    </button>
                    <button
                      type="button"
                      onClick={() => handleArchiveDish(dish)}
                      className="rounded-lg border border-stone-300 px-2 py-1 text-[11px]"
                    >
                      {dish.is_archived ? 'Restore' : 'Archive'}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Add/Edit Dish Modal */}
      <ModalDialog open={dishModalOpen} onClose={() => setDishModalOpen(false)} title={editingDish ? 'Edit Dish' : 'Add New Dish'}>
        <form onSubmit={handleSaveDish} className="space-y-3 text-xs">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-semibold">SKU Code</label>
              <input required value={sku} onChange={(e) => setSku(e.target.value)} className="min-h-10 w-full rounded-xl border border-[#E4DCCD] bg-white px-3" />
            </div>
            <div>
              <label className="mb-1 block font-semibold">Price (₹)</label>
              <input type="number" step="0.01" min="0" required value={priceRupees} onChange={(e) => setPriceRupees(e.target.value)} className="min-h-10 w-full rounded-xl border border-[#E4DCCD] bg-white px-3" />
            </div>
            <div>
              <label className="mb-1 block font-semibold">Category</label>
              <select required value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="min-h-10 w-full rounded-xl border border-[#E4DCCD] bg-white px-3">
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.titles.en}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-semibold">Kitchen Station</label>
              <select value={stationId} onChange={(e) => setStationId(e.target.value)} className="min-h-10 w-full rounded-xl border border-[#E4DCCD] bg-white px-3">
                <option value="">Unassigned</option>
                {stations.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-semibold">Dietary Label</label>
              <select value={dietType} onChange={(e) => setDietType(e.target.value as DietaryType)} className="min-h-10 w-full rounded-xl border border-[#E4DCCD] bg-white px-3">
                <option value="veg">Veg</option>
                <option value="non_veg">Non-Veg</option>
                <option value="vegan">Vegan</option>
                <option value="egg">Egg</option>
              </select>
            </div>
            <label className="flex items-center gap-2 pt-5 font-semibold">
              <input type="checkbox" checked={isPopular} onChange={(e) => setIsPopular(e.target.checked)} className="h-4 w-4" />
              Mark as Popular Dish
            </label>
          </div>

          <div className="space-y-2 rounded-xl border border-[#E4DCCD] bg-white p-3">
            <p className="font-bold">English (Required)</p>
            <input required placeholder="Title (EN)" value={titleEn} onChange={(e) => setTitleEn(e.target.value)} className="min-h-10 w-full rounded-lg border border-[#E4DCCD] px-3" />
            <textarea rows={2} placeholder="Description (EN)" value={descEn} onChange={(e) => setDescEn(e.target.value)} className="w-full rounded-lg border border-[#E4DCCD] p-2" />
          </div>

          <div className="space-y-2 rounded-xl border border-[#E4DCCD] bg-white p-3">
            <p className="font-bold">Telugu (తెలుగు)</p>
            <input placeholder="Title (TE)" value={titleTe} onChange={(e) => setTitleTe(e.target.value)} className="min-h-10 w-full rounded-lg border border-[#E4DCCD] px-3" />
            <textarea rows={2} placeholder="Description (TE)" value={descTe} onChange={(e) => setDescTe(e.target.value)} className="w-full rounded-lg border border-[#E4DCCD] p-2" />
          </div>

          <div className="space-y-2 rounded-xl border border-[#E4DCCD] bg-white p-3">
            <p className="font-bold">Hindi (हिन्दी)</p>
            <input placeholder="Title (HI)" value={titleHi} onChange={(e) => setTitleHi(e.target.value)} className="min-h-10 w-full rounded-lg border border-[#E4DCCD] px-3" />
            <textarea rows={2} placeholder="Description (HI)" value={descHi} onChange={(e) => setDescHi(e.target.value)} className="w-full rounded-lg border border-[#E4DCCD] p-2" />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-semibold">Allergens (comma-separated)</label>
              <input value={allergensCsv} onChange={(e) => setAllergensCsv(e.target.value)} className="min-h-10 w-full rounded-xl border border-[#E4DCCD] bg-white px-3" />
            </div>
            <div>
              <label className="mb-1 block font-semibold">Ingredients (comma-separated)</label>
              <input value={ingredientsCsv} onChange={(e) => setIngredientsCsv(e.target.value)} className="min-h-10 w-full rounded-xl border border-[#E4DCCD] bg-white px-3" />
            </div>
          </div>

          {editingDish ? (
            <div className="rounded-xl border border-dashed border-[#C9A45C] bg-white p-3">
              <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-[#9E7B38]">
                <Upload className="h-4 w-4" aria-hidden="true" />
                {uploadingImage ? 'Uploading Photo...' : 'Upload Food Photo'}
                <input
                  type="file"
                  accept="image/*"
                  className="visually-hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleUploadDishImage(editingDish.id, file);
                  }}
                />
              </label>
            </div>
          ) : null}

          <button type="submit" className="min-h-11 w-full rounded-xl bg-[#141416] text-xs font-semibold text-[#E6C98B]">
            Save Dish
          </button>
        </form>
      </ModalDialog>

      <ModalDialog open={previewOpen} onClose={() => setPreviewOpen(false)} title="Published Menu Preview">
        <div className="space-y-3 text-xs">
          {items.filter((i) => !i.is_archived && i.is_available).map((d) => (
            <div key={d.id} className="flex justify-between border-b border-[#E4DCCD] pb-2">
              <div>
                <p className="font-bold">{d.titles.en}</p>
                <p className="text-[#656058]">{d.descriptions.en}</p>
              </div>
              <span className="font-bold">{formatPaise(d.price_paise)}</span>
            </div>
          ))}
        </div>
      </ModalDialog>
    </div>
  );
}
