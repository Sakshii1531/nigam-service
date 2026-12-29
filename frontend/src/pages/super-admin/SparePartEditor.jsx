import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Check, Loader2, Save, Search, X } from 'lucide-react';
import Sidebar from '../../components/super-admin/Sidebar';
import Topbar from '../../components/super-admin/Topbar';
import { apiRequest } from '../../lib/apiClient';
import { Field, inputClass, Toggle, ErrorNote, PrimaryButton, SecondaryButton } from '../../components/super-admin/catalogue/ui';
import { Section, ImageGalleryInput, ListInput, KeyValueEditor } from '../../components/super-admin/store/formParts';
import { cleanRows, rupees } from '../../components/super-admin/store/storeFormat';

// Super Admin → Inventory → Add / Edit spare part (docs/master-catalogue
// Phase 21): identity, pictures, what it fits, pricing (cost + markup → the
// price a partner charges), stock controls, supplier and storage.
// Stock after creation changes from the part's page (restock / issue /
// adjust) so every change lands in its stock history.

const UNITS = ['piece', 'set', 'pair', 'metre', 'litre', 'kg', 'roll'];
const INCENTIVE_SLABS = [10, 15, 20, 25, 30];

const BLANK = {
  name: '',
  brand: '',
  sku: '',
  code: '',
  category: '',
  subcategory: '',
  compatibleCategories: [],
  compatibleBrands: [],
  compatibleModels: [],
  description: '',
  images: [],
  specifications: [],
  unit: 'piece',
  warrantyMonths: 0,
  costPrice: '',
  markupPercent: 0,
  partnerSupplyPrice: '',
  customerPrice: '',
  gstPercent: 18,
  gstInclusive: false,
  incentivePercent: 10,
  hsnCode: '',
  stock: '',
  reorderThreshold: 5,
  supplier: '',
  leadTimeDays: '',
  storageLocation: '',
  isActive: true,
};

const toForm = (p) => ({
  ...BLANK,
  ...Object.fromEntries(Object.entries(p).filter(([k]) => k in BLANK && p[k] != null)),
  specifications: (p.specifications || []).map((r) => ({ ...r })),
});

export default function SparePartEditor() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const [form, setForm] = useState(BLANK);
  const [loading, setLoading] = useState(Boolean(id));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [appliances, setAppliances] = useState([]);
  const [fitQuery, setFitQuery] = useState('');
  const [fitOpen, setFitOpen] = useState(false);
  const [subcategories, setSubcategories] = useState([]);
  const [brands, setBrands] = useState([]);

  useEffect(() => {
    let alive = true;
    apiRequest('/catalog/categories', { silentError: true })
      .then((list) => alive && setAppliances((list || []).map((c) => ({ key: c.key, name: c.name }))))
      .catch(() => {});
    apiRequest('/super-admin/spare-parts/subcategories', { auth: true, silentError: true })
      .then((list) => alive && setSubcategories(Array.isArray(list) ? list : []))
      .catch(() => {});
    apiRequest('/catalog/brands', { silentError: true })
      .then((list) => alive && setBrands((list || []).map((b) => b.name)))
      .catch(() => {});
    if (id) {
      apiRequest(`/super-admin/spare-parts/${id}`, { auth: true })
        .then((p) => alive && setForm(toForm(p)))
        .catch((err) => alive && setError(err.message || 'Could not load the part.'))
        .finally(() => alive && setLoading(false));
    }
    return () => {
      alive = false;
    };
  }, [id]);

  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e?.target ? e.target.value : e }));
  const filteredSubcategories = useMemo(
    () => subcategories.filter((s) => s.isActive !== false && (!form.category || s.category === form.category)),
    [subcategories, form.category],
  );
  const pricing = useMemo(() => {
    const cost = Number(form.costPrice) || 0;
    const rate = Math.max(0, Number(form.gstPercent) || 0);
    const hasExplicitCustomerPrice = form.customerPrice !== '' && Number(form.customerPrice) > 0;
    const rawCustomer = hasExplicitCustomerPrice
      ? Number(form.customerPrice)
      : cost + (cost * (Number(form.markupPercent) || 0)) / 100;
    const exGst = form.gstInclusive ? rawCustomer / (1 + rate / 100) : rawCustomer;
    const withGst = form.gstInclusive ? rawCustomer : rawCustomer * (1 + rate / 100);
    const gstAmt = withGst - exGst;
    const incentiveAmt = (exGst * (Number(form.incentivePercent) || 0)) / 100;
    return { exGst, withGst, gstAmt, incentiveAmt, margin: exGst - cost };
  }, [form.costPrice, form.markupPercent, form.customerPrice, form.gstPercent, form.gstInclusive, form.incentivePercent]);

  const toggleCompatible = (key) =>
    setForm((f) => ({
      ...f,
      compatibleCategories: f.compatibleCategories.includes(key) ? f.compatibleCategories.filter((k) => k !== key) : [...f.compatibleCategories, key],
    }));

  const save = async (e) => {
    e.preventDefault();
    setError('');
    const parsedIncentive = form.incentivePercent === '' ? 0 : Number(form.incentivePercent);
    if (!Number.isFinite(parsedIncentive) || parsedIncentive < 0 || parsedIncentive > 100) {
      setError('Partner incentive must be between 0% and 100%.');
      return;
    }
    const body = {
      name: form.name.trim(),
      brand: form.brand.trim(),
      code: form.code.trim(),
      category: form.category,
      subcategory: form.subcategory.trim(),
      compatibleCategories: form.compatibleCategories.filter((k) => k !== form.category),
      compatibleBrands: form.compatibleBrands,
      compatibleModels: form.compatibleModels,
      description: form.description.trim(),
      images: form.images,
      specifications: cleanRows(form.specifications),
      unit: form.unit,
      warrantyMonths: Number(form.warrantyMonths) || 0,
      costPrice: Number(form.costPrice) || 0,
      markupPercent: Number(form.markupPercent) || 0,
      partnerSupplyPrice: Number(form.partnerSupplyPrice) || 0,
      customerPrice: form.customerPrice === '' ? null : Number(form.customerPrice),
      gstPercent: Number(form.gstPercent ?? 18),
      gstInclusive: Boolean(form.gstInclusive),
      incentivePercent: parsedIncentive,
      hsnCode: form.hsnCode.trim(),
      reorderThreshold: Number(form.reorderThreshold) || 0,
      supplier: form.supplier.trim(),
      ...(form.leadTimeDays !== '' ? { leadTimeDays: Number(form.leadTimeDays) } : {}),
      storageLocation: form.storageLocation.trim(),
      isActive: form.isActive,
      ...(id ? {} : { stock: Number(form.stock) || 0 }),
    };
    setSaving(true);
    try {
      const saved = id
        ? await apiRequest(`/super-admin/spare-parts/${id}`, { method: 'PUT', auth: true, body })
        : await apiRequest('/super-admin/spare-parts', { method: 'POST', auth: true, body });
      navigate(`/super-admin/inventory/${saved.id}`, { state: { toast: id ? 'Part updated.' : 'Part added.' } });
    } catch (err) {
      setError(err.message || 'Could not save the part.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex text-slate-800">
      <Sidebar />
      <div className="flex-1 ml-64 min-h-screen flex flex-col min-w-0">
        <Topbar title={id ? `Edit ${form.name || 'part'}` : 'Add spare part'} subtitle="Central inventory — what partners can use on a job" />
        {loading ? (
          <div className="p-10 text-center text-slate-400">
            <Loader2 className="animate-spin mx-auto" />
          </div>
        ) : (
          <form onSubmit={save} className="p-4 sm:p-6 space-y-5 w-full">
            <Link to={id ? `/super-admin/inventory/${id}` : '/super-admin/inventory'} className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-[#0D47A1]">
              <ArrowLeft size={14} /> Back
            </Link>

            <Section title="Part details">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Field label="Part name *" className="md:col-span-2">
                  <input required className={inputClass} value={form.name} onChange={set('name')} placeholder="e.g. RO Membrane 80 GPD" />
                </Field>
                <Field label="Brand" hint="Maker of the part">
                  <input className={inputClass} list="part-brands" value={form.brand} onChange={set('brand')} placeholder="e.g. Kent" />
                  <datalist id="part-brands">
                    {brands.map((b) => (
                      <option key={b} value={b} />
                    ))}
                  </datalist>
                </Field>
                <Field
                  label="Unique SKU"
                  hint={
                    isEdit
                      ? 'Auto-generated SKU (locked — separate from HSN code & part number)'
                      : 'Automatically generated on save (no manual entry needed)'
                  }
                >
                  <div className={`${inputClass} bg-slate-50 text-slate-600 font-mono flex items-center justify-between gap-2 select-all`}>
                    <span>
                      {isEdit
                        ? form.sku || 'Auto-assigned on save'
                        : form.category
                          ? `Auto: NCC-${String(form.category).toUpperCase().replace(/[^A-Z0-9\s]/g, ' ').trim().split(/\s+/)[0].slice(0, 6) || 'PART'}-XXX`
                          : 'Auto-generated on save'}
                    </span>
                    <span className="text-[10px] font-sans font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-blue-50 text-[#0D47A1] shrink-0">
                      Auto
                    </span>
                  </div>
                </Field>
                <Field label="Part number" hint="Manufacturer part code (optional)">
                  <input className={`${inputClass} font-mono`} value={form.code} onChange={set('code')} placeholder="e.g. KNT-MEM-80" />
                </Field>
                <Field label="Main category *" hint="A partner's job on this appliance lists the part">
                  <select required className={inputClass} value={form.category} onChange={set('category')}>
                    <option value="">Choose…</option>
                    {appliances.map((a) => (
                      <option key={a.key} value={a.key}>{a.name}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Subcategory" hint="e.g. Split AC, Window AC (manage in Categories tab)">
                  <input list="part-subcategories" className={inputClass} value={form.subcategory} onChange={set('subcategory')} placeholder="e.g. Split AC" />
                  <datalist id="part-subcategories">
                    {filteredSubcategories.map((s) => (
                      <option key={s.id || s._id} value={s.name} />
                    ))}
                  </datalist>
                </Field>
                <Field label="Unit">
                  <select className={inputClass} value={form.unit} onChange={set('unit')}>
                    {UNITS.map((u) => (
                      <option key={u}>{u}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Description" className="md:col-span-2">
                  <textarea rows={4} className={inputClass} value={form.description} onChange={set('description')} placeholder="What it is, where it goes, fitting notes…" />
                </Field>
              </div>
            </Section>

            <Section title="Pictures">
              <ImageGalleryInput value={form.images} onChange={set('images')} label="part pictures" />
            </Section>

            <Section title="Fits" hint="Other appliances, brands and models this part works with — partners see it on those jobs too.">
              <Field label="Also fits these appliances" group>
                <div className="space-y-2.5">
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={fitQuery}
                      onFocus={() => setFitOpen(true)}
                      onBlur={() => setTimeout(() => setFitOpen(false), 150)}
                      onChange={(e) => {
                        setFitQuery(e.target.value);
                        setFitOpen(true);
                      }}
                      placeholder="Search & select compatible appliances/categories…"
                      className={`${inputClass} pl-9 pr-8`}
                    />
                    {fitQuery && (
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => setFitQuery('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                        aria-label="Clear search"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {fitOpen && (() => {
                      const q = fitQuery.trim().toLowerCase();
                      const options = appliances
                        .filter((a) => a.key !== form.category)
                        .filter((a) => !q || a.name.toLowerCase().includes(q) || a.key.toLowerCase().includes(q));
                      return (
                        <div className="absolute left-0 right-0 top-full mt-1.5 z-30 max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg py-1">
                          {options.length === 0 ? (
                            <p className="px-3 py-3 text-xs text-slate-400 text-center">No matching categories found.</p>
                          ) : (
                            options.map((a) => {
                              const on = form.compatibleCategories.includes(a.key);
                              return (
                                <button
                                  key={a.key}
                                  type="button"
                                  onMouseDown={(e) => e.preventDefault()}
                                  onClick={() => toggleCompatible(a.key)}
                                  className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                                    on ? 'bg-blue-50 text-[#0D47A1] font-bold' : 'text-slate-700 hover:bg-slate-50 font-medium'
                                  }`}
                                >
                                  <span className="truncate">{a.name}</span>
                                  {on && <Check className="w-3.5 h-3.5 text-[#0D47A1] shrink-0" />}
                                </button>
                              );
                            })
                          )}
                        </div>
                      );
                    })()}
                  </div>

                  {form.compatibleCategories.filter((k) => k !== form.category).length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {form.compatibleCategories
                        .filter((k) => k !== form.category)
                        .map((key) => {
                          const label = appliances.find((a) => a.key === key)?.name || key;
                          return (
                            <span
                              key={key}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-[#0D47A1] text-white"
                            >
                              <span>{label}</span>
                              <button
                                type="button"
                                onClick={() => toggleCompatible(key)}
                                className="hover:bg-white/20 rounded p-0.5 cursor-pointer"
                                aria-label={`Remove ${label}`}
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </span>
                          );
                        })}
                    </div>
                  )}
                </div>
              </Field>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Field label="Compatible brands" group>
                  <ListInput value={form.compatibleBrands} onChange={set('compatibleBrands')} label="compatible brand" placeholder="e.g. Aquaguard — press Enter" />
                </Field>
                <Field label="Compatible models" group>
                  <ListInput value={form.compatibleModels} onChange={set('compatibleModels')} max={100} label="compatible model" placeholder="e.g. Kent Grand — press Enter" />
                </Field>
              </div>
            </Section>

            <Section title="Specifications">
              <KeyValueEditor value={form.specifications} onChange={set('specifications')} labelPlaceholder="e.g. Flow rate" valuePlaceholder="e.g. 80 GPD" />
            </Section>

            <Section title="Pricing, GST & Partner Incentive" hint="Partner Supply Price drives Stock Limit. Customer Price / MRP are the same. Incentive is strictly calculated on Ex-GST price.">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Field label="Purchase Cost (₹) *" hint="Internal NCC cost only">
                  <input required type="number" min={0} step="0.01" className={inputClass} value={form.costPrice} onChange={set('costPrice')} />
                </Field>
                <Field label="Partner Supply Price (₹)" hint="Used for Partner Stock Limit">
                  <input type="number" min={0} step="0.01" className={inputClass} value={form.partnerSupplyPrice} onChange={set('partnerSupplyPrice')} placeholder="e.g. 900" />
                </Field>
                <Field label="Customer Price / MRP (₹)" hint={form.gstInclusive ? 'Entered incl. GST' : 'Entered excl. GST'}>
                  <input type="number" min={0} step="0.01" className={inputClass} value={form.customerPrice} onChange={set('customerPrice')} placeholder="e.g. 1000" />
                </Field>
                <Field label="HSN Code" hint="Separate from SKU">
                  <input className={`${inputClass} font-mono`} value={form.hsnCode} onChange={set('hsnCode')} placeholder="e.g. 8421" />
                </Field>
                <Field label="GST Rate (%)">
                  <input type="number" min={0} max={28} step="0.5" className={inputClass} value={form.gstPercent} onChange={set('gstPercent')} />
                </Field>
                <Field label="GST Mode" group>
                  <div className="inline-flex w-full rounded-xl border border-slate-200 bg-slate-50 p-1">
                    {[
                      { value: false, label: 'Excl. GST' },
                      { value: true, label: 'Incl. GST' },
                    ].map((opt) => (
                      <button
                        key={String(opt.value)}
                        type="button"
                        onClick={() => setForm((f) => ({ ...f, gstInclusive: opt.value }))}
                        className={`flex-1 rounded-lg py-1.5 text-[11px] font-bold transition-colors cursor-pointer ${
                          form.gstInclusive === opt.value ? 'bg-[#0D47A1] text-white' : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </Field>
                <Field label="Partner Incentive (%)" group className="sm:col-span-2 lg:col-span-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {INCENTIVE_SLABS.map((slab) => {
                      const active = form.incentivePercent !== '' && Number(form.incentivePercent) === slab;
                      return (
                        <button
                          key={slab}
                          type="button"
                          onClick={() => setForm((f) => ({ ...f, incentivePercent: slab }))}
                          className={`px-3 py-1.5 rounded-lg text-xs font-black border cursor-pointer transition-colors ${
                            active ? 'bg-[#0D47A1] text-white border-[#0D47A1]' : 'bg-white text-slate-600 border-slate-200 hover:border-[#0D47A1]'
                          }`}
                        >
                          {slab}%
                        </button>
                      );
                    })}
                    <div className="relative flex items-center ml-1">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step="any"
                        aria-label="Custom incentive percentage"
                        value={form.incentivePercent}
                        onChange={(e) => setForm((f) => ({ ...f, incentivePercent: e.target.value }))}
                        placeholder="Custom"
                        className="w-24 rounded-lg border border-slate-200 bg-slate-50 pl-2.5 pr-6 py-1.5 text-xs font-bold text-slate-900 outline-none focus:bg-white focus:border-[#0D47A1]"
                      />
                      <span className="pointer-events-none absolute right-2.5 text-xs font-bold text-slate-400">%</span>
                    </div>
                  </div>
                  {form.incentivePercent !== '' && (Number(form.incentivePercent) < 0 || Number(form.incentivePercent) > 100) && (
                    <p className="mt-1 text-[11px] font-bold text-rose-600">Incentive must be between 0% and 100%.</p>
                  )}
                </Field>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-center">
                {[
                  ['Customer Ex-GST', rupees(pricing.exGst)],
                  [`GST (${form.gstPercent ?? 18}%)`, rupees(pricing.gstAmt)],
                  ['Customer Payable', rupees(pricing.withGst)],
                  [`Incentive (${form.incentivePercent || 0}%)`, rupees(pricing.incentiveAmt)],
                  ['NCC Margin', rupees(pricing.margin)],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-xl bg-slate-50 border border-slate-200/70 py-2.5">
                    <p className="text-[10px] font-bold text-slate-400 uppercase">{label}</p>
                    <p className="text-sm font-black text-slate-900">{value}</p>
                  </div>
                ))}
              </div>
            </Section>

            <Section title="Stock, supplier & warranty">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {!id && (
                  <Field label="Opening stock">
                    <input type="number" min={0} className={inputClass} value={form.stock} onChange={set('stock')} />
                  </Field>
                )}
                <Field label="Re-order at">
                  <input type="number" min={0} className={inputClass} value={form.reorderThreshold} onChange={set('reorderThreshold')} />
                </Field>
                <Field label="Storage bin">
                  <input className={inputClass} value={form.storageLocation} onChange={set('storageLocation')} placeholder="e.g. Rack B-3" />
                </Field>
                <Field label="Warranty (months)">
                  <input type="number" min={0} className={inputClass} value={form.warrantyMonths} onChange={set('warrantyMonths')} />
                </Field>
                <Field label="Supplier" className="sm:col-span-2">
                  <input className={inputClass} value={form.supplier} onChange={set('supplier')} placeholder="e.g. Nigam Spares Ltd" />
                </Field>
                <Field label="Lead time (days)">
                  <input type="number" min={0} className={inputClass} value={form.leadTimeDays} onChange={set('leadTimeDays')} />
                </Field>
              </div>
              {id && <p className="text-[11px] text-slate-400">To change the stock, use Restock / Issue / Adjust on the part&apos;s page — it keeps a history.</p>}
            </Section>

            <div className="sticky bottom-0 bg-[#F8FAFC]/95 backdrop-blur py-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200">
              <Toggle checked={form.isActive} onChange={set('isActive')} label={form.isActive ? 'Available to partners' : 'Hidden from partners'} />
              <div className="flex flex-wrap items-center gap-2">
                <ErrorNote message={error} />
                <SecondaryButton type="button" onClick={() => navigate(-1)}>
                  Cancel
                </SecondaryButton>
                <PrimaryButton type="submit" disabled={saving}>
                  {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} {id ? 'Save changes' : 'Add part'}
                </PrimaryButton>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
