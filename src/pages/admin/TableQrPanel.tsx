import { useCallback, useEffect, useState } from 'react';
import { Copy, Download, Package, QrCode, RefreshCw } from 'lucide-react';
import JSZip from 'jszip';
import { BrandLogo } from '../../components/brand/BrandLogo';
import { buildTableMenuUrl, generateQrDataUrl, generateQrSvgString } from '../../lib/qr';
import { invokeEdgeFunction, supabase } from '../../lib/supabase';
import type { DiningTable } from '../../types/domain';

interface GeneratedQrCard {
  table: DiningTable;
  rawToken: string;
  menuUrl: string;
  qrDataUrl: string;
}

export function TableQrPanel() {
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [tableCode, setTableCode] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [section, setSection] = useState('Main Salon');
  const [capacity, setCapacity] = useState(4);
  const [generatedCard, setGeneratedCard] = useState<GeneratedQrCard | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadTables = useCallback(async () => {
    if (!supabase) return;
    const { data } = await supabase.from('dining_tables').select('*').order('table_code');
    if (data) setTables(data as DiningTable[]);
  }, []);

  useEffect(() => {
    loadTables();
  }, [loadTables]);

  const handleCreateTable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !tableCode.trim() || !displayName.trim()) return;
    const { error } = await supabase.from('dining_tables').insert({
      table_code: tableCode.trim().toUpperCase(),
      display_name: displayName.trim(),
      section: section.trim() || 'Main Salon',
      capacity,
      is_active: true,
    });
    if (error) {
      setFeedback(error.message);
      return;
    }
    setTableCode('');
    setDisplayName('');
    setFeedback('Table created. Generate its secure opaque QR token below.');
    await loadTables();
  };

  const handleToggleTable = async (t: DiningTable) => {
    if (!supabase) return;
    await supabase.from('dining_tables').update({ is_active: !t.is_active }).eq('id', t.id);
    await loadTables();
  };

  const handleRotateQr = async (table: DiningTable) => {
    setFeedback(null);
    const res = await invokeEdgeFunction<{ raw_token: string }>('validate-qr', {
      action: 'rotate_qr',
      table_id: table.id,
    });
    if (res.error || !res.data) {
      setFeedback(res.error ?? 'Failed to rotate QR token.');
      return;
    }
    const menuUrl = buildTableMenuUrl(res.data.raw_token);
    const qrDataUrl = await generateQrDataUrl(menuUrl);
    setGeneratedCard({ table, rawToken: res.data.raw_token, menuUrl, qrDataUrl });
    setFeedback(`New opaque QR token issued for ${table.table_code}; previous token revoked.`);
  };

  const handleCopyUrl = async () => {
    if (!generatedCard) return;
    await navigator.clipboard.writeText(generatedCard.menuUrl);
    setFeedback('Customer QR menu URL copied.');
  };

  const downloadSvg = async () => {
    if (!generatedCard) return;
    const svg = await generateQrSvgString(generatedCard.menuUrl);
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `QR-${generatedCard.table.table_code}.svg`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const downloadAllQrCodes = async () => {
    if (!supabase || tables.length === 0) return;
    const zip = new JSZip();
    for (const table of tables.filter((item) => item.is_active)) {
      const res = await invokeEdgeFunction<{ raw_token: string }>('validate-qr', {
        action: 'rotate_qr',
        table_id: table.id,
      });
      if (res.error || !res.data) continue;
      const menuUrl = buildTableMenuUrl(res.data.raw_token);
      zip.file(`${table.table_code}-menu-url.txt`, menuUrl);
      zip.file(`${table.table_code}.svg`, await generateQrSvgString(menuUrl));
      zip.file(`${table.table_code}.png`, await (await fetch(await generateQrDataUrl(menuUrl))).arrayBuffer());
    }
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'RK-RESTAURANT-table-QR-codes.zip';
    link.click();
    URL.revokeObjectURL(url);
    setFeedback('All active table QR codes downloaded as a ZIP archive.');
  };

  return (
    <div className="space-y-6">
      <div className="no-print space-y-6">
        <div>
          <h2 className="font-display text-2xl font-semibold">Tables & Secure QR Table Cards</h2>
          <p className="text-xs text-[#656058]">
            QR codes carry high-entropy opaque tokens validated server-side via SHA-256 hash — internal table IDs are never exposed.
          </p>
        </div>

        {feedback ? (
          <div role="status" className="rounded-xl border border-[#C9A45C] bg-[#F2ECE1] px-4 py-3 text-xs font-semibold">
            {feedback}
          </div>
        ) : null}

        <button
          type="button"
          onClick={downloadAllQrCodes}
          disabled={tables.filter((table) => table.is_active).length === 0}
          className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[#141416] bg-white px-4 text-xs font-semibold disabled:opacity-50"
        >
          <Package className="h-4 w-4" aria-hidden="true" />
          Download All Active QR Codes as ZIP
        </button>

        <form onSubmit={handleCreateTable} className="grid gap-3 rounded-2xl border border-[#E4DCCD] bg-white p-4 sm:grid-cols-5">
          <input
            required
            placeholder="Code (e.g. T-06)"
            value={tableCode}
            onChange={(e) => setTableCode(e.target.value)}
            className="min-h-10 rounded-xl border border-[#E4DCCD] px-3 text-xs"
          />
          <input
            required
            placeholder="Display Name"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="min-h-10 rounded-xl border border-[#E4DCCD] px-3 text-xs"
          />
          <input
            placeholder="Section"
            value={section}
            onChange={(e) => setSection(e.target.value)}
            className="min-h-10 rounded-xl border border-[#E4DCCD] px-3 text-xs"
          />
          <input
            type="number"
            min={1}
            max={30}
            value={capacity}
            onChange={(e) => setCapacity(Number(e.target.value))}
            className="min-h-10 rounded-xl border border-[#E4DCCD] px-3 text-xs"
          />
          <button type="submit" className="min-h-10 rounded-xl bg-[#141416] text-xs font-semibold text-[#E6C98B]">
            Create Table
          </button>
        </form>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {tables.map((table) => (
            <article key={table.id} className="rounded-2xl border border-[#E4DCCD] bg-white p-4 shadow-sm">
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="font-bold">{table.display_name}</h3>
                  <p className="text-xs text-[#656058]">
                    {table.table_code} · {table.section} · {table.capacity} guests
                  </p>
                </div>
                <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-semibold uppercase">
                  {table.occupancy_status}
                </span>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleRotateQr(table)}
                  className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#C9A45C] px-3 text-xs font-semibold text-[#141416]"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Generate / Rotate QR
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleTable(table)}
                  className="min-h-9 rounded-xl border border-[#E4DCCD] px-3 text-xs font-semibold"
                >
                  {table.is_active ? 'Deactivate' : 'Activate'}
                </button>
              </div>
            </article>
          ))}
        </div>
      </div>

      {/* Printable Luxury QR Table Card */}
      {generatedCard ? (
        <section className="mx-auto max-w-sm rounded-3xl border-2 border-[#C9A45C] bg-[#141416] p-8 text-center text-[#FAF7F2] shadow-2xl">
          <div className="flex justify-center">
            <BrandLogo theme="dark" />
          </div>
          <p className="mt-5 text-xs tracking-[0.25em] text-[#C9A45C] uppercase">Scan For Digital Menu</p>
          <h3 className="font-display mt-1 text-3xl font-semibold">{generatedCard.table.display_name}</h3>
          <p className="text-xs text-[#D7D0C4]">{generatedCard.table.table_code} · {generatedCard.table.section}</p>

          <div className="mx-auto mt-5 inline-block rounded-2xl bg-[#FAF7F2] p-3">
            <img
              src={generatedCard.qrDataUrl}
              alt={`QR code for ${generatedCard.table.table_code}`}
              width={220}
              height={220}
              className="h-52 w-52"
            />
          </div>

          <p className="mt-4 text-[11px] text-[#D7D0C4]">
            English · తెలుగు · हिन्दी · Live Ordering & Digital Bill
          </p>

          <div className="no-print mt-5 flex justify-center gap-2">
            <a
              href={generatedCard.qrDataUrl}
              download={`QR-${generatedCard.table.table_code}.png`}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-[#C9A45C] px-4 text-xs font-semibold text-[#141416]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Download PNG
            </a>
            <button type="button" onClick={downloadSvg} className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-[#C9A45C]/50 px-4 text-xs font-semibold text-[#E6C98B]">
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Download SVG
            </button>
            <button type="button" onClick={handleCopyUrl} className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-[#C9A45C]/50 px-4 text-xs font-semibold text-[#E6C98B]">
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              Copy URL
            </button>
          </div>
          <p className="no-print mt-3 inline-flex items-center gap-1 break-all text-[10px] text-[#8E887E]">
            <QrCode className="h-3 w-3 shrink-0" aria-hidden="true" />
            {generatedCard.menuUrl}
          </p>
        </section>
      ) : null}
    </div>
  );
}
