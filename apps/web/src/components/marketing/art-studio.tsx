'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, Link2, Share2 } from 'lucide-react';
import { Alert, Button, Checkbox, Field, Input, Select, Textarea } from '@/components/ui';
import { api, auth, centsToInput, parseBRL, type Branding, type Menu, type Product, type StoreSummary } from '@/lib/api';
import { ART_SIZE, ART_TEMPLATES, brl, type ArtFormat, type ArtRequest, type ArtTemplate } from '@/lib/art';
import type { CouponType } from '@/lib/coupons';
import { SOURCES, withSource } from '@/lib/order-source';
import { shortCatalogUrl } from '@/lib/catalog-link';
import { QrCardSection } from './qr-card';
import { TableLabelsSection } from './table-labels';

interface CouponLite {
  id: string;
  code: string;
  description: string | null;
  type: CouponType;
  summary: string;
  endsAt: string | null;
  isActive: boolean;
  minOrderCents: number;
}

interface Fields {
  title: string;
  subtitle: string;
  cta: string;
  price: string;
  oldPrice: string;
  code: string;
  validity: string;
  imageUrl: string;
}

const EMPTY: Fields = { title: '', subtitle: '', cta: 'Peça pelo link', price: '', oldPrice: '', code: '', validity: '', imageUrl: '' };

const until = (iso: string | null) => (iso ? `Válido até ${new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}` : '');

/** Textos sugeridos ao escolher o produto ou o cupom (o lojista pode editar tudo). */
function fillFrom(template: ArtTemplate, product: Product | undefined, coupon: CouponLite | undefined): Fields {
  if (template === 'produto' && product) {
    return { ...EMPTY, title: product.name, subtitle: product.description ?? '', price: centsToInput(product.promoPriceCents ?? product.priceCents), imageUrl: product.imageUrl ?? '' };
  }
  if (template === 'promocao' && product) {
    const hasPromo = product.promoPriceCents != null && product.promoPriceCents < product.priceCents;
    return {
      ...EMPTY,
      title: product.name,
      subtitle: 'Por tempo limitado',
      oldPrice: centsToInput(product.priceCents),
      price: hasPromo ? centsToInput(product.promoPriceCents!) : '',
      imageUrl: product.imageUrl ?? '',
    };
  }
  if (template === 'cupom') {
    return {
      ...EMPTY,
      title: coupon?.description || 'Desconto especial pra você',
      subtitle: coupon?.summary ?? '',
      code: coupon?.code ?? '',
      validity: until(coupon?.endsAt ?? null),
    };
  }
  if (template === 'frete') {
    return {
      ...EMPTY,
      title: 'FRETE\nGRÁTIS',
      subtitle: coupon?.minOrderCents ? `Em pedidos acima de ${brl(coupon.minOrderCents)}` : 'Peça agora e receba sem pagar a entrega',
      code: coupon?.code ?? '',
      validity: until(coupon?.endsAt ?? null),
    };
  }
  return EMPTY;
}

/** Legenda pronta para colar no post. */
function caption(template: ArtTemplate, f: Fields, brandName: string, link: string) {
  const lines: string[] = [];
  if (template === 'produto') lines.push(`😋 ${f.title}${f.price ? ` por ${brl(parseBRL(f.price))}` : ''}`, f.subtitle);
  if (template === 'promocao') lines.push(`🔥 PROMOÇÃO: ${f.title}`, f.oldPrice && f.price ? `De ${brl(parseBRL(f.oldPrice))} por ${brl(parseBRL(f.price))}!` : '', f.subtitle);
  if (template === 'cupom') lines.push(`🎟️ ${f.title}`, f.code ? `Use o cupom ${f.code} ao finalizar o pedido.` : '', f.subtitle, f.validity);
  if (template === 'frete') lines.push(`🛵 Frete grátis na ${brandName}!`, f.subtitle, f.code ? `Use o cupom ${f.code}.` : '', f.validity);
  lines.push('', `👉 Peça pelo link: ${link}`);
  return lines.filter((l, i, a) => l !== '' || (i > 0 && a[i - 1] !== '')).join('\n').trim();
}

export function ArtStudio() {
  const [stores, setStores] = useState<StoreSummary[]>([]);
  const [storeId, setStoreId] = useState('');
  const [branding, setBranding] = useState<Branding | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [coupons, setCoupons] = useState<CouponLite[]>([]);
  const [template, setTemplate] = useState<ArtTemplate>('produto');
  const [format, setFormat] = useState<ArtFormat>('feed');
  const [productId, setProductId] = useState('');
  const [couponId, setCouponId] = useState('');
  const [f, setF] = useState<Fields>(EMPTY);
  const [showQr, setShowQr] = useState(true);
  /** onde a arte vai ser postada: o link e o QR saem marcados (?origem=instagram) */
  const [source, setSource] = useState<string>('instagram');
  const [preview, setPreview] = useState<{ url: string; blob: Blob } | null>(null);
  const [loadingArt, setLoadingArt] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const lastUrl = useRef<string | null>(null);

  // dados da loja: marca, lojas, cupons
  useEffect(() => {
    Promise.all([api<StoreSummary[]>('/stores'), api<Branding>('/branding'), api<CouponLite[]>('/coupons').catch(() => [] as CouponLite[])])
      .then(([s, b, c]) => {
        const active = s.filter((x) => x.isActive);
        setStores(active);
        setStoreId((id) => id || active[0]?.id || '');
        setBranding(b);
        setCoupons(c.filter((x) => x.isActive));
      })
      .catch((e) => setError(e.message));
  }, []);

  // cardápio da loja escolhida
  useEffect(() => {
    if (!storeId) return;
    let alive = true;
    api<Menu>(`/stores/${storeId}/menu`)
      .then((m) => alive && setMenu(m))
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [storeId]);

  const products = useMemo(() => (menu?.categories ?? []).flatMap((c) => c.products.filter((p) => p.showInCatalog).map((p) => ({ ...p, category: c.name }))), [menu]);
  const store = stores.find((s) => s.id === storeId);
  // link curto quando o cliente tem endereço próprio (e, com uma loja só, sem o nome da unidade)
  const baseLink = branding?.slug && store && typeof window !== 'undefined' ? shortCatalogUrl(branding, store.slug, stores.length) : '';
  const link = withSource(baseLink, source || undefined);
  const needsProduct = template === 'produto' || template === 'promocao';

  function choose(t: ArtTemplate, pid = productId, cid = couponId) {
    setTemplate(t);
    const product = products.find((p) => p.id === pid);
    const pool = t === 'frete' ? coupons.filter((c) => c.type === 'free_delivery') : coupons;
    const coupon = pool.find((c) => c.id === cid) ?? (t === 'cupom' || t === 'frete' ? pool[0] : undefined);
    if (coupon && coupon.id !== cid) setCouponId(coupon.id);
    setF(fillFrom(t, product, coupon));
  }

  // pedido da arte (o que muda dispara uma nova prévia)
  const request: ArtRequest | null = branding
    ? {
        template,
        format,
        brand: { name: branding.displayName, primary: branding.primaryColor, secondary: branding.secondaryColor, logoUrl: branding.logoUrl },
        title: f.title || (needsProduct ? 'Escolha um produto' : ''),
        subtitle: f.subtitle,
        cta: f.cta,
        imageUrl: f.imageUrl || null,
        priceCents: f.price.trim() ? parseBRL(f.price) : null,
        oldPriceCents: template === 'promocao' && f.oldPrice.trim() ? parseBRL(f.oldPrice) : null,
        code: f.code,
        validity: f.validity,
        link,
        showQr,
      }
    : null;
  const requestKey = request ? JSON.stringify(request) : '';

  useEffect(() => {
    if (!requestKey) return;
    let alive = true;
    const t = setTimeout(async () => {
      setLoadingArt(true);
      try {
        const res = await fetch('/api/arte', {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${auth.token}` },
          body: requestKey,
        });
        if (!res.ok) throw new Error(res.status === 401 ? 'Sessão expirada. Entre de novo.' : 'Não foi possível gerar a arte');
        const blob = await res.blob();
        if (!alive) return;
        const url = URL.createObjectURL(blob);
        if (lastUrl.current) URL.revokeObjectURL(lastUrl.current);
        lastUrl.current = url;
        setPreview({ url, blob });
        setError('');
      } catch (e) {
        if (alive) setError((e as Error).message);
      } finally {
        if (alive) setLoadingArt(false);
      }
    }, 450);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [requestKey]);

  const fileName = `${(branding?.displayName ?? 'arte').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${template}-${format}.png`;
  const text = caption(template, f, branding?.displayName ?? '', link);

  function download() {
    if (!preview) return;
    const a = document.createElement('a');
    a.href = preview.url;
    a.download = fileName;
    a.click();
  }

  async function share() {
    if (!preview) return;
    const file = new File([preview.blob], fileName, { type: 'image/png' });
    try {
      await navigator.clipboard?.writeText(text).catch(() => undefined);
      await navigator.share({ files: [file], text });
    } catch {
      // cancelado pelo usuário
    }
  }

  const canShare = typeof navigator !== 'undefined' && !!navigator.canShare && preview ? navigator.canShare({ files: [new File([preview.blob], fileName, { type: 'image/png' })] }) : false;
  const set = (k: keyof Fields) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const size = ART_SIZE[format];
  const freeCoupons = coupons.filter((c) => c.type === 'free_delivery');

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4">
      <header>
        <h1 className="text-xl font-semibold md:text-2xl">Divulgar</h1>
        <p className="text-sm text-zinc-500">Crie artes com a sua marca para Instagram, Facebook e WhatsApp. Baixe ou compartilhe direto do celular.</p>
      </header>

      {error && <Alert>{error}</Alert>}

      {baseLink && <SourceLinks base={baseLink} />}

      {baseLink && branding && <QrCardSection branding={branding} stores={stores} />}

      {baseLink && branding && <TableLabelsSection branding={branding} stores={stores} />}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
        {/* ------------------------------------------------ controles */}
        <div className="flex flex-col gap-5">
          <section className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {ART_TEMPLATES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => choose(t.id)}
                className={`rounded-xl border p-3 text-left text-sm transition ${template === t.id ? 'border-brand bg-brand/10 ring-2 ring-brand/30' : 'border-zinc-200 bg-white hover:border-zinc-300'}`}
              >
                <span className="block font-semibold">{t.label}</span>
                <span className="text-xs text-zinc-500">{t.hint}</span>
              </button>
            ))}
          </section>

          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Tamanho">
              <Select value={format} onChange={(e) => setFormat(e.target.value as ArtFormat)}>
                {(Object.keys(ART_SIZE) as ArtFormat[]).map((k) => (
                  <option key={k} value={k}>
                    {ART_SIZE[k].label} · {ART_SIZE[k].hint}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Onde vai postar" hint="O link e o QR saem marcados: o pedido chega com a rede de origem">
              <Select value={source} onChange={(e) => setSource(e.target.value)}>
                {SOURCES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
                <option value="">Sem marcação</option>
              </Select>
            </Field>
            {stores.length > 1 && (
              <Field label="Loja (link e cardápio)">
                <Select
                  value={storeId}
                  onChange={(e) => {
                    setStoreId(e.target.value);
                    setProductId('');
                  }}
                >
                  {stores.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </section>

          {needsProduct && (
            <Field label="Produto" hint={template === 'promocao' ? 'Se o produto tiver preço promocional no cardápio, ele já vem preenchido' : undefined}>
              <Select
                value={productId}
                onChange={(e) => {
                  setProductId(e.target.value);
                  choose(template, e.target.value);
                }}
              >
                <option value="">Escolha um produto…</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.category} · {p.name}
                    {p.promoPriceCents != null ? ' (em promoção)' : ''}
                    {p.imageUrl ? '' : ' · sem foto'}
                  </option>
                ))}
              </Select>
            </Field>
          )}

          {(template === 'cupom' || template === 'frete') && (
            <Field
              label={template === 'frete' ? 'Cupom de frete grátis (opcional)' : 'Cupom'}
              hint={(template === 'frete' ? freeCoupons : coupons).length ? undefined : 'Nenhum cupom ativo. Crie em Cupons ou digite o código abaixo.'}
            >
              <Select
                value={couponId}
                onChange={(e) => {
                  setCouponId(e.target.value);
                  choose(template, productId, e.target.value);
                }}
              >
                <option value="">{template === 'frete' ? 'Sem cupom' : 'Escolha um cupom…'}</option>
                {(template === 'frete' ? freeCoupons : coupons).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} · {c.summary}
                  </option>
                ))}
              </Select>
            </Field>
          )}

          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Título" className="sm:col-span-2" hint={template === 'frete' ? 'Use Enter para quebrar a linha' : undefined}>
              {template === 'frete' ? (
                <Textarea value={f.title} onChange={set('title')} maxLength={90} className="min-h-16" />
              ) : (
                <Input value={f.title} onChange={set('title')} maxLength={90} />
              )}
            </Field>
            <Field label="Texto de apoio" className="sm:col-span-2">
              <Input value={f.subtitle} onChange={set('subtitle')} maxLength={160} />
            </Field>
            {needsProduct && (
              <>
                {template === 'promocao' && (
                  <Field label="Preço normal (R$)">
                    <Input inputMode="decimal" value={f.oldPrice} onChange={set('oldPrice')} />
                  </Field>
                )}
                <Field label={template === 'promocao' ? 'Preço da promoção (R$)' : 'Preço (R$)'} hint="Vazio = não mostra preço">
                  <Input inputMode="decimal" value={f.price} onChange={set('price')} />
                </Field>
              </>
            )}
            {(template === 'cupom' || template === 'frete') && (
              <Field label="Código do cupom">
                <Input value={f.code} onChange={(e) => setF((x) => ({ ...x, code: e.target.value.toUpperCase() }))} maxLength={30} className="font-mono uppercase" />
              </Field>
            )}
            {(template === 'cupom' || template === 'frete') && (
              <Field label="Validade (opcional)">
                <Input value={f.validity} onChange={set('validity')} maxLength={60} placeholder="ex.: Só hoje" />
              </Field>
            )}
            <Field label="Chamada">
              <Input value={f.cta} onChange={set('cta')} maxLength={50} />
            </Field>
            <div className="flex items-end pb-2">
              <Checkbox label="QR Code do cardápio" checked={showQr} onChange={(e) => setShowQr(e.target.checked)} />
            </div>
          </section>

          {needsProduct && f.title && !f.imageUrl && (
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
              Este produto não tem foto: a arte usa as cores da marca. Com foto (Cardápio → editar produto), fica bem mais bonita.
            </p>
          )}

          <section className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-zinc-700">Legenda sugerida</span>
              <Button
                variant="ghost"
                className="py-1 text-xs"
                onClick={() => navigator.clipboard.writeText(text).then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                })}
              >
                <Copy aria-hidden className="h-3.5 w-3.5" />
                {copied ? 'Copiada!' : 'Copiar legenda'}
              </Button>
            </div>
            <pre className="whitespace-pre-wrap rounded-lg bg-white p-3 font-sans text-sm text-zinc-700 ring-1 ring-zinc-200">{text}</pre>
          </section>
        </div>

        {/* ------------------------------------------------ prévia */}
        <div className="flex flex-col gap-3 lg:sticky lg:top-6 lg:self-start">
          <div className="relative mx-auto w-full overflow-hidden rounded-2xl bg-zinc-100 ring-1 ring-zinc-200" style={{ maxWidth: format === 'story' ? 300 : 420, aspectRatio: `${size.width} / ${size.height}` }}>
            {preview && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview.url} alt="Prévia da arte" className="h-full w-full object-contain" />
            )}
            {loadingArt && <span className="absolute right-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-xs text-white">Atualizando…</span>}
          </div>
          <p className="text-center text-xs text-zinc-500">
            {size.width} × {size.height} px · {size.hint}
          </p>
          <div className="flex gap-2">
            <Button className="flex-1" onClick={download} disabled={!preview}>
              <Download aria-hidden className="h-4 w-4" />
              Baixar imagem
            </Button>
            {canShare && (
              <Button variant="ghost" className="flex-1" onClick={share}>
                <Share2 aria-hidden className="h-4 w-4" />
                Compartilhar
              </Button>
            )}
          </div>
          {canShare && <p className="text-center text-xs text-zinc-500">Ao compartilhar, a legenda vai copiada: é só colar no post.</p>}
        </div>
      </div>
    </div>
  );
}

/** Links do cardápio marcados por rede: na bio do Instagram, no Facebook, no Google… o relatório mostra quanto cada um vende. */
function SourceLinks({ base }: { base: string }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState('');
  function copy(id: string, url: string) {
    navigator.clipboard.writeText(url).then(() => {
      setCopied(id);
      setTimeout(() => setCopied((c) => (c === id ? '' : c)), 2000);
    });
  }
  return (
    <section className="rounded-2xl bg-white p-4 ring-1 ring-zinc-200">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-3 text-left">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand text-brand-contrast">
          <Link2 aria-hidden className="h-5 w-5" strokeWidth={1.75} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Links do cardápio por rede</span>
          <span className="block text-sm text-zinc-500">Use um link em cada lugar e veja em Relatórios quanto cada rede vende.</span>
        </span>
        <span className="shrink-0 text-sm font-medium text-brand">{open ? 'Fechar' : 'Ver links'}</span>
      </button>
      {open && (
        <ul className="mt-4 divide-y divide-zinc-100 border-t border-zinc-100">
          {SOURCES.map((s) => {
            const url = withSource(base, s.id);
            return (
              <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
                <span className="w-32 shrink-0">
                  <span className="block text-sm font-medium">{s.label}</span>
                  <span className="block text-xs text-zinc-500">{s.hint}</span>
                </span>
                <code className="min-w-0 flex-1 truncate rounded-lg bg-zinc-50 px-2 py-1.5 text-xs text-zinc-700 ring-1 ring-zinc-200">{url}</code>
                <Button variant="ghost" className="shrink-0 py-1 text-xs" onClick={() => copy(s.id, url)}>
                  {copied === s.id ? <Check aria-hidden className="h-3.5 w-3.5" /> : <Copy aria-hidden className="h-3.5 w-3.5" />}
                  {copied === s.id ? 'Copiado!' : 'Copiar'}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
