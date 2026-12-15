import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { DEFAULT_PLACEHOLDER_SETTINGS } from '../../lib/menuData';
import { supabase } from '../../lib/supabase';
import type { RestaurantSettings } from '../../types/domain';

export function SettingsPanel() {
  const { profile } = useAuth();
  const [form, setForm] = useState<RestaurantSettings>(DEFAULT_PLACEHOLDER_SETTINGS);
  const [taxRatePct, setTaxRatePct] = useState('0');
  const [servicePct, setServicePct] = useState('0');
  const [feedback, setFeedback] = useState<string | null>(null);

  const updateTaxConfiguration = (updates: Partial<RestaurantSettings>) => {
    setForm((current) => ({
      ...current,
      ...updates,
      tax_verified: false,
      tax_verification_reference: '',
    }));
  };

  useEffect(() => {
    if (!supabase) return;
    supabase
      .from('restaurant_settings')
      .select('*')
      .limit(1)
      .maybeSingle()
      .then(({ data }) => {
        if (data) {
          const s = data as RestaurantSettings;
          setForm(s);
          setTaxRatePct((s.tax_rate_bps / 100).toFixed(2));
          setServicePct((s.service_charge_bps / 100).toFixed(2));
        }
      });
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || profile?.role_code !== 'owner') {
      setFeedback('Only the restaurant owner can update system and tax settings.');
      return;
    }

    const taxRateBps = Math.round(Number.parseFloat(taxRatePct || '0') * 100);
    const serviceBps = Math.round(Number.parseFloat(servicePct || '0') * 100);
    if (
      form.tax_enabled &&
      (!form.tax_verified || !form.tax_verification_reference.trim() || taxRateBps <= 0)
    ) {
      setFeedback('Tax can only be enabled after a tax professional has verified a positive rate and treatment. Enter the verification reference and confirm it below.');
      return;
    }

    const { error } = await supabase
      .from('restaurant_settings')
      .update({
        brand_name: form.brand_name.trim(),
        is_placeholder_brand: form.is_placeholder_brand,
        tagline: form.tagline.trim(),
        address: form.address.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
        tax_registration_label: form.tax_registration_label.trim(),
        tax_registration_number: form.tax_registration_number.trim(),
        currency_code: form.currency_code.trim().toUpperCase(),
        currency_symbol: form.currency_symbol.trim(),
        tax_enabled: form.tax_enabled,
        tax_name: form.tax_name.trim() || 'Tax',
        tax_rate_bps: taxRateBps,
        tax_inclusive: form.tax_inclusive,
        tax_treatment: form.tax_treatment,
        tax_discount_reduces_taxable_value: form.tax_discount_reduces_taxable_value,
        tax_verified: form.tax_verified,
        tax_verification_reference: form.tax_verification_reference.trim(),
        service_charge_bps: serviceBps,
        invoice_prefix: form.invoice_prefix.trim() || 'INV',
        invoice_footer: form.invoice_footer.trim(),
        razorpay_enabled: form.razorpay_enabled,
        ai_enabled: form.ai_enabled,
      })
      .eq('id', form.id);

    if (error) {
      setFeedback(error.message);
      return;
    }

    const { error: auditError } = await supabase.from('audit_logs').insert({
      actor_id: profile.id,
      actor_role: profile.role_code,
      action: 'settings.updated',
      entity_type: 'restaurant_settings',
      entity_id: form.id,
      after_state: {
        brand_name: form.brand_name,
        tax_enabled: form.tax_enabled,
        tax_rate_bps: taxRateBps,
        tax_treatment: form.tax_treatment,
        tax_discount_reduces_taxable_value: form.tax_discount_reduces_taxable_value,
        tax_verified: form.tax_verified,
        tax_verification_reference: form.tax_verification_reference.trim(),
      },
    });
    if (auditError) {
      setFeedback(`Settings were saved, but the audit record failed: ${auditError.message}`);
      return;
    }

    setFeedback('Restaurant, tax, and receipt configuration saved.');
  };

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-semibold">Restaurant Identity, Tax & Integrations</h2>
        <p className="text-xs text-[#656058]">
          No tax rate or treatment is assumed. Keep tax disabled until a qualified tax professional verifies this restaurant's rate, price treatment and place-of-supply handling.
        </p>
      </div>

      {feedback ? (
        <div role="status" className="rounded-xl border border-[#C9A45C] bg-[#F2ECE1] px-4 py-3 text-xs font-semibold">
          {feedback}
        </div>
      ) : null}

      <section className="grid gap-4 rounded-2xl border border-[#E4DCCD] bg-white p-5 text-xs sm:grid-cols-2">
        <div>
          <label className="mb-1 block font-semibold">Restaurant Brand Name</label>
          <input value={form.brand_name} onChange={(e) => setForm({ ...form, brand_name: e.target.value })} className="min-h-10 w-full rounded-xl border border-[#E4DCCD] px-3" />
        </div>
        <div>
          <label className="mb-1 block font-semibold">Tagline</label>
          <input value={form.tagline} onChange={(e) => setForm({ ...form, tagline: e.target.value })} className="min-h-10 w-full rounded-xl border border-[#E4DCCD] px-3" />
        </div>
        <div className="sm:col-span-2">
          <label className="mb-1 block font-semibold">Restaurant Address (shown on digital invoices)</label>
          <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Leave blank until owner provides official address" className="min-h-10 w-full rounded-xl border border-[#E4DCCD] px-3" />
        </div>
        <div>
          <label className="mb-1 block font-semibold">Official Phone</label>
          <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="min-h-10 w-full rounded-xl border border-[#E4DCCD] px-3" />
        </div>
        <div>
          <label className="mb-1 block font-semibold">Official Email</label>
          <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="min-h-10 w-full rounded-xl border border-[#E4DCCD] px-3" />
        </div>
      </section>

      <section className="grid gap-4 rounded-2xl border border-[#E4DCCD] bg-white p-5 text-xs sm:grid-cols-3">
        <div className="sm:col-span-3">
          <h3 className="text-sm font-bold">Tax & Currency Configuration</h3>
        </div>
        <label className="flex items-center gap-2 font-semibold sm:col-span-3">
          <input type="checkbox" checked={form.tax_enabled} onChange={(e) => setForm({ ...form, tax_enabled: e.target.checked })} />
          Enable professionally verified tax calculation on new invoices
        </label>
        <div>
          <label className="mb-1 block font-semibold">Tax label</label>
          <input value={form.tax_name} onChange={(e) => updateTaxConfiguration({ tax_name: e.target.value })} placeholder="GST" className="min-h-10 w-full rounded-xl border border-[#E4DCCD] px-3" />
        </div>
        <div>
          <label className="mb-1 block font-semibold">Verified total tax rate (%)</label>
          <input type="number" step="0.01" min="0" max="50" value={taxRatePct} onChange={(e) => {
            setTaxRatePct(e.target.value);
            updateTaxConfiguration({});
          }} className="min-h-10 w-full rounded-xl border border-[#E4DCCD] px-3" />
        </div>
        <div>
          <label className="mb-1 block font-semibold">GST treatment / supply type</label>
          <select
            value={form.tax_treatment}
            onChange={(e) => updateTaxConfiguration({ tax_treatment: e.target.value as RestaurantSettings['tax_treatment'] })}
            className="min-h-10 w-full rounded-xl border border-[#E4DCCD] px-3"
          >
            <option value="single">Single GST component (e.g. verified IGST)</option>
            <option value="cgst_sgst">Intra-state CGST + SGST split</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block font-semibold">Service Charge (%)</label>
          <input type="number" step="0.01" min="0" max="30" value={servicePct} onChange={(e) => setServicePct(e.target.value)} className="min-h-10 w-full rounded-xl border border-[#E4DCCD] px-3" />
        </div>
        <div>
          <label className="mb-1 block font-semibold">Tax Registration Label</label>
          <input value={form.tax_registration_label} onChange={(e) => setForm({ ...form, tax_registration_label: e.target.value })} placeholder="e.g. GSTIN" className="min-h-10 w-full rounded-xl border border-[#E4DCCD] px-3" />
        </div>
        <div>
          <label className="mb-1 block font-semibold">Tax Registration Number</label>
          <input value={form.tax_registration_number} onChange={(e) => setForm({ ...form, tax_registration_number: e.target.value })} placeholder="Owner/accountant verified ID" className="min-h-10 w-full rounded-xl border border-[#E4DCCD] px-3" />
        </div>
        <label className="flex items-center gap-2 font-semibold sm:col-span-3">
          <input type="checkbox" checked={form.tax_inclusive} onChange={(e) => updateTaxConfiguration({ tax_inclusive: e.target.checked })} />
          Menu prices are GST-inclusive (only if confirmed by the tax professional)
        </label>
        <div className="sm:col-span-3">
          <label className="mb-1 block font-semibold">Tax professional verification reference</label>
          <input
            value={form.tax_verification_reference}
            onChange={(e) => setForm({ ...form, tax_verification_reference: e.target.value })}
            placeholder="Verification date and advisor/reference"
            className="min-h-10 w-full rounded-xl border border-[#E4DCCD] px-3"
          />
        </div>
        <label className="flex items-start gap-2 font-semibold sm:col-span-3">
          <input
            type="checkbox"
            checked={form.tax_verified}
            onChange={(e) => setForm({ ...form, tax_verified: e.target.checked })}
          />
          <span>I confirm the tax professional verified this rate, GST component treatment, price inclusion setting, and loyalty-discount taxable-value treatment for RK RESTAURANT.</span>
        </label>
        <div className="sm:col-span-3">
          <label className="mb-1 block font-semibold">Tax professional's treatment of the loyalty discount</label>
          <select
            value={form.tax_discount_reduces_taxable_value ? 'reduces' : 'does_not_reduce'}
            onChange={(e) => updateTaxConfiguration({
              tax_discount_reduces_taxable_value: e.target.value === 'reduces',
            })}
            className="min-h-10 w-full rounded-xl border border-[#E4DCCD] px-3"
          >
            <option value="reduces">Discount reduces the taxable value before GST</option>
            <option value="does_not_reduce">Discount does not reduce the taxable value (tax remains on pre-loyalty amount)</option>
          </select>
        </div>
        <div className="sm:col-span-3">
          <label className="mb-1 block font-semibold">Invoice Footer</label>
          <input value={form.invoice_footer} onChange={(e) => setForm({ ...form, invoice_footer: e.target.value })} className="min-h-10 w-full rounded-xl border border-[#E4DCCD] px-3" />
        </div>
      </section>

      <section className="grid gap-3 rounded-2xl border border-[#E4DCCD] bg-white p-5 text-xs sm:grid-cols-3">
        <label className="flex items-center gap-2 font-semibold">
          <input type="checkbox" checked={form.razorpay_enabled} onChange={(e) => setForm({ ...form, razorpay_enabled: e.target.checked })} />
          Razorpay Online Gateway Enabled
        </label>
        <label className="flex items-center gap-2 font-semibold">
          <input type="checkbox" checked={form.ai_enabled} onChange={(e) => setForm({ ...form, ai_enabled: e.target.checked })} />
          Optional AI Culinary Assistant Enabled
        </label>
      </section>

      <button type="submit" className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-[#141416] px-6 text-xs font-semibold text-[#E6C98B]">
        <Save className="h-4 w-4" aria-hidden="true" />
        Save Configuration
      </button>
    </form>
  );
}
