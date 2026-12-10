import { Fragment } from 'react';
import { Document, Page, Text, View, Image, StyleSheet, pdf } from '@react-pdf/renderer';
import type { FlightOption } from '@/hooks/useFlightOptions';
import type { PricingBreakdown } from '@/components/flights/PricingBuilder';
import logoFull from '@/assets/pf-logo-burgundy.png';
import { DEFAULT_QUOTATION_TEMPLATE, fillTemplate, type QuotationTemplate } from '@/lib/quotationTemplate';

// Matches the real PFS letterhead exactly: plain black text on white, thin
// gray table borders, light gray alternating rows. The logo graphic is the
// only splash of color, same as on the actual template.
const COLORS = {
  text: '#1A1A1A',
  muted: '#4A4A4A',
  border: '#333333',
  borderLight: '#999999',
  rowShade: '#EEEEEE',
  white: '#FFFFFF',
  // The one deliberate color accent besides the logo - an operational
  // caveat (e.g. "one fuel stop is required") needs to actually stand out,
  // not read as another muted detail line.
  noteRed: '#B3261E',
  noteRedTint: '#FBEAEA',
};

const styles = StyleSheet.create({
  page: { paddingTop: 34, paddingBottom: 60, paddingHorizontal: 40, fontFamily: 'Helvetica', fontSize: 10, color: COLORS.text, backgroundColor: COLORS.white },

  // ===== Letterhead (every page) =====
  // The logo/brand block is absolutely positioned, centered across the full
  // page width, independent of the contact column next to it - so it's
  // dead-center on the page no matter how long the contact text is, and
  // has the full page width to lay out in (never forced to wrap).
  letterhead: { position: 'relative', minHeight: 66, marginBottom: 22 },
  contactCol: { maxWidth: 260 },
  contactBrand: { fontSize: 9.5, fontFamily: 'Helvetica-Bold', color: COLORS.text, marginBottom: 3 },
  contactLine: { fontSize: 8.5, color: COLORS.text, lineHeight: 1.5 },
  logoCol: { position: 'absolute', top: 0, left: 0, right: 0, alignItems: 'center' },
  // The full wide lockup (mark beside "PRIVATE FLEET", not stacked above it)
  // at its real ~2.86:1 aspect ratio - one image instead of a mark image
  // plus hand-typed "PRIVATE FLEET" / "SERVICES" text underneath it.
  logoImg: { width: 108, height: 38, objectFit: 'contain' },

  // ===== Footer (every page) =====
  footer: { position: 'absolute', bottom: 24, left: 40, right: 40 },
  footerRule: { borderTop: `0.5 solid ${COLORS.borderLight}`, marginBottom: 6 },
  footerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  footerText: { fontSize: 7.5, color: COLORS.muted, lineHeight: 1.5 },
  footerPageNum: { fontSize: 8, color: COLORS.text, fontFamily: 'Helvetica-Bold' },

  // ===== Page 1 — cover letter =====
  quoteTitle: { fontSize: 14, fontFamily: 'Helvetica-Bold', color: COLORS.text, letterSpacing: 0.5, marginBottom: 16 },
  dateLabel: { fontSize: 11, fontFamily: 'Helvetica-Bold', color: COLORS.text, marginBottom: 16 },
  greeting: { fontSize: 10.5, color: COLORS.text, marginBottom: 12 },
  introText: { fontSize: 10, color: COLORS.text, lineHeight: 1.6, marginBottom: 18 },

  table: { border: `1 solid ${COLORS.border}` },
  tableHeadRow: { flexDirection: 'row', backgroundColor: COLORS.rowShade },
  tableHeadCell: { fontSize: 8.5, fontFamily: 'Helvetica-Bold', color: COLORS.text, paddingVertical: 8, paddingHorizontal: 6, textAlign: 'center', borderRight: `0.5 solid ${COLORS.border}` },
  tableBodyRow: { flexDirection: 'row', borderTop: `0.5 solid ${COLORS.border}` },
  tableBodyCell: { fontSize: 9, color: COLORS.text, paddingVertical: 9, paddingHorizontal: 6, textAlign: 'center', borderRight: `0.5 solid ${COLORS.border}` },
  // ArrTime's own text styles, since that cell is a View (to stack the
  // next-day date under the time) and Text doesn't inherit fontSize/color
  // from an ancestor View the way tableBodyCell's Text usage does elsewhere.
  arrivalTimeMain: { fontSize: 9, color: COLORS.text },
  arrivalDateSub: { fontSize: 7, color: COLORS.muted, marginTop: 2 },

  bullets: { marginTop: 20 },
  bulletRow: { flexDirection: 'row', marginBottom: 4 },
  bulletText: { fontSize: 9.5, color: COLORS.text, flex: 1, lineHeight: 1.5 },

  // ===== Aircraft option pages =====
  acTitle: { fontSize: 26, fontFamily: 'Helvetica-Bold', color: COLORS.text, textAlign: 'center', marginTop: 30, marginBottom: 26, letterSpacing: 1 },
  acTable: { border: `1 solid ${COLORS.border}` },
  acRow: { flexDirection: 'row', borderTop: `0.5 solid ${COLORS.border}` },
  acRowFirst: { flexDirection: 'row' },
  acLabelCell: { width: '45%', paddingVertical: 10, paddingHorizontal: 10, fontSize: 9.5, color: COLORS.text, textAlign: 'center', borderRight: `0.5 solid ${COLORS.border}` },
  acValueCell: { flex: 1, paddingVertical: 10, paddingHorizontal: 10, fontSize: 9.5, color: COLORS.text, textAlign: 'center' },
  acPriceLabel: { width: '45%', paddingVertical: 10, paddingHorizontal: 10, fontSize: 9.5, fontFamily: 'Helvetica-Bold', color: COLORS.text, textAlign: 'center', borderRight: `0.5 solid ${COLORS.border}` },
  acPriceValue: { flex: 1, paddingVertical: 10, paddingHorizontal: 10, fontSize: 9.5, fontFamily: 'Helvetica-Bold', color: COLORS.text, textAlign: 'center' },
  acNoteBox: { marginTop: 10, border: `1 solid ${COLORS.noteRed}`, backgroundColor: COLORS.noteRedTint, paddingVertical: 8, paddingHorizontal: 10 },
  acNoteLabel: { fontSize: 8, fontFamily: 'Helvetica-Bold', color: COLORS.noteRed, letterSpacing: 0.5, marginBottom: 3 },
  acNoteText: { fontSize: 9, color: COLORS.noteRed, lineHeight: 1.4 },

  acPicsLabel: { fontSize: 10, color: COLORS.text, textAlign: 'center', marginTop: 60 },
  acGallery: { marginTop: 24, gap: 14 },
  // Height checked against an actual render (not just page-height
  // arithmetic) so one photo still fits under the details table AND a
  // full page always pairs 2, instead of leaving half the page blank.
  // `contain`, not `cover` - the whole photo as uploaded, never cropped,
  // even if that means empty space beside a portrait shot; no border, so
  // nothing frames or darkens the photo itself.
  acImg: { width: '100%', height: 310, objectFit: 'contain', backgroundColor: COLORS.white },
  // For a page that ends up with only one item (photo or floor plan) with
  // truly nothing left to pair it with - sized up so that page isn't mostly
  // blank underneath a small, 310pt-tall image; checked against a real
  // render same as acImg's own height was.
  acImgSolo: { width: '100%', height: 560, objectFit: 'contain', backgroundColor: COLORS.white },

  // ===== Final page — terms & acceptance =====
  sectionHeading: { fontSize: 14, fontFamily: 'Helvetica-Bold', color: COLORS.text, textAlign: 'center', textDecoration: 'underline', marginBottom: 22, marginTop: 10 },
  termRow: { fontSize: 10, color: COLORS.text, lineHeight: 1.6, marginBottom: 8 },
  termRule: { borderTop: `1 solid ${COLORS.text}`, marginTop: 14, marginBottom: 36 },

  acceptanceNote: { fontSize: 9.5, color: COLORS.text, lineHeight: 1.6, marginBottom: 60 },
  fieldsRow: { flexDirection: 'row', justifyContent: 'space-between' },
  fieldCol: { alignItems: 'center' },
  fieldLabel: { fontSize: 10, fontFamily: 'Helvetica-Bold', color: COLORS.text, marginBottom: 30 },
  fieldLine: { fontSize: 12, color: COLORS.text, letterSpacing: 1 },
});

export interface QuotationData {
  quoteNumber: string;
  quoteDate: string;
  preparedBy: string;
  client: { name: string; honorific?: string; company?: string; email?: string; phone?: string };
  flight: {
    type: string;
    legs: Array<{
      from: string; to: string; date: string; departureTime: string;
      arrivalTime?: string;
      /** The calendar date (yyyy-MM-dd, in the arrival airport's own
       * timezone) that arrivalTime falls on - printed under the time
       * whenever it differs from `date`, since arrivalTime is the
       * destination's local clock and often lands a day later. */
      arrivalDate?: string;
      duration?: string; passengers: number;
      /** How "6-8" shows in the Pax column when that's what was typed,
       * instead of collapsing to the plain number. */
      passengersLabel?: string;
    }>;
  };
  options: FlightOption[];
  optionTotals?: Record<string, { commission: number; vat: number; total: number; currency: string }>;
  pricing: PricingBreakdown;
  terms?: string[];
  inclusions?: string[];
  exclusions?: string[];
  /** Admin-editable letter wording (Settings → Quotation Layout). Falls
   * back to the built-in default text when omitted. */
  template?: QuotationTemplate;
  /** Uploaded company logo (data URL) from Admin Settings; the built-in
   * PFS logo is used when omitted. */
  logo?: string | null;
}

const DEFAULT_TERMS = DEFAULT_QUOTATION_TEMPLATE.terms;

const fmt = (n: number, currency: string) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(n);

// Letterhead — cover page only, not repeated on every page like the
// footer is; keeps the logo/address block from cluttering the aircraft,
// photo and terms pages that follow.
const Letterhead = ({ logo }: { logo?: string | null }) => (
  <View style={styles.letterhead}>
    <View style={styles.contactCol}>
      <Text style={styles.contactBrand}>PRIVATE FLEET SERVICES</Text>
      <Text style={styles.contactLine}>KSA, Jeddah , King Abdulaziz Rd.</Text>
      <Text style={styles.contactLine}>CR: 4030284062</Text>
      <Text style={styles.contactLine}>M: +966559952727</Text>
      <Text style={styles.contactLine}>E: info@privatefleetservices.com</Text>
      <Text style={styles.contactLine}>www.privatefleetservices.com</Text>
    </View>
    <View style={styles.logoCol}>
      <Image src={logo || logoFull} style={styles.logoImg} />
    </View>
  </View>
);

// Footer — identical on every page, mirrors the real template exactly.
const Footer = () => (
  <View style={styles.footer} fixed>
    <View style={styles.footerRule} />
    <View style={styles.footerRow}>
      <View>
        <Text style={styles.footerText}>KSA, Jeddah, Al Morjan Dist. King Abdulaziz Rd.</Text>
        <Text style={styles.footerText}>info@privatefleetservices.com  /  www.privatefleetservices.com</Text>
      </View>
      <Text style={styles.footerPageNum} render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
    </View>
  </View>
);

export function QuotationDocument({ data }: { data: QuotationData }) {
  const template = data.template ?? DEFAULT_QUOTATION_TEMPLATE;
  const vars = {
    clientName: `${data.client.honorific ? `${data.client.honorific} ` : ''}${data.client.name || 'Sir'}`,
    company: data.client.company,
    quoteNumber: data.quoteNumber,
  };
  const terms = data.terms?.length ? data.terms : (template.terms.length ? template.terms : DEFAULT_TERMS);

  return (
    <Document>
      {/* ============ PAGE 1 — QUOTATION LETTER ============ */}
      <Page size="A4" style={styles.page}>
        <Letterhead logo={data.logo} />

        <Text style={styles.quoteTitle}>QUOTATION {data.quoteNumber}</Text>
        <Text style={styles.dateLabel}>Date: {data.quoteDate}</Text>

        <Text style={styles.greeting}>{fillTemplate(template.greeting, vars)}</Text>
        <Text style={styles.introText}>{fillTemplate(template.intro, vars)}</Text>

        <View style={styles.table}>
          <View style={styles.tableHeadRow}>
            <Text style={[styles.tableHeadCell, { width: '16%' }]}>Leg Date</Text>
            <Text style={[styles.tableHeadCell, { width: '32%' }]}>Route</Text>
            <Text style={[styles.tableHeadCell, { width: '13%' }]}>DepTime</Text>
            <Text style={[styles.tableHeadCell, { width: '13%' }]}>ArrTime</Text>
            <Text style={[styles.tableHeadCell, { width: '14%' }]}>FltTime</Text>
            <Text style={[styles.tableHeadCell, { width: '12%', borderRight: 'none' }]}>Pax</Text>
          </View>
          {data.flight.legs.map((leg, i) => (
            <View key={i} style={styles.tableBodyRow}>
              <Text style={[styles.tableBodyCell, { width: '16%' }]}>{formatQuoteDate(new Date(leg.date))}</Text>
              <Text style={[styles.tableBodyCell, { width: '32%' }]}>{leg.from} - {leg.to}</Text>
              <Text style={[styles.tableBodyCell, { width: '13%' }]}>{leg.departureTime}</Text>
              <View style={[styles.tableBodyCell, { width: '13%', alignItems: 'center' }]}>
                <Text style={styles.arrivalTimeMain}>{leg.arrivalTime || ''}</Text>
                {leg.arrivalTime && leg.arrivalDate && leg.arrivalDate !== leg.date && (
                  <Text style={styles.arrivalDateSub}>{formatQuoteDate(new Date(leg.arrivalDate))}</Text>
                )}
              </View>
              <Text style={[styles.tableBodyCell, { width: '14%' }]}>{leg.duration || ''}</Text>
              <Text style={[styles.tableBodyCell, { width: '12%', borderRight: 'none' }]}>{leg.passengersLabel || leg.passengers}</Text>
            </View>
          ))}
        </View>

        {template.notes.length > 0 && (
          <View style={styles.bullets}>
            {template.notes.map((note, i) => (
              <View key={i} style={styles.bulletRow}>
                <Text style={styles.bulletText}>* {fillTemplate(note, vars)}</Text>
              </View>
            ))}
          </View>
        )}

        <Footer />
      </Page>

      {/* ============ AIRCRAFT PAGES — ONE PER OPTION ============ */}
      {data.options.map((opt, idx) => {
        const totals = data.optionTotals?.[opt.id];
        const optCurrency = totals?.currency || opt.currency || data.pricing.currency;
        const displayTotal = totals?.total ?? opt.base_price;
        // Everything uploaded for this aircraft, one big photo per row so
        // each stays large and clear - spills onto extra pages by itself
        // when there are more photos than one page holds. The floor plan
        // always comes last regardless of upload order.
        const photos: Array<{ src: string; plan: boolean }> = [
          ...(((opt as any).aircraft_images || []) as string[]).map((src) => ({ src, plan: false })),
          ...(((opt as any).interior_images || []) as string[]).map((src) => ({ src, plan: false })),
          ...((opt as any).layout_image ? [{ src: (opt as any).layout_image as string, plan: true }] : []),
        ]
          .filter((p) => !!p.src)
          .sort((a, b) => Number(a.plan) - Number(b.plan));
        const label = `A${idx + 1}`;

        // react-pdf's automatic page-wrapping (one flowing gallery View) was
        // only ever fitting one 310pt photo per page even when two clearly
        // fit in the ~748pt of usable page height - verified by rendering
        // real pages and counting photos per page, not just doing the
        // arithmetic. Paginating explicitly instead gives predictable, dense
        // pages: one after the details table (that's all the leftover room
        // on that page fits), then every following page takes exactly two.
        // An odd photo out is never left alone on an almost-empty page - it
        // waits and pairs with the floor plan instead (both fit at the
        // regular 310pt size), so only a flight with nothing left to pair
        // something with (one lone photo, or a floor plan with no photos at
        // all) ever gets a single, sized-up image to fill that page.
        const regularPhotos = photos.filter((p) => !p.plan);
        const floorplan = photos.find((p) => p.plan);
        const firstPagePhoto = regularPhotos[0];
        const remainingPhotos = regularPhotos.slice(1);
        const hasOddLeftover = remainingPhotos.length % 2 === 1;
        const pairedPhotos = hasOddLeftover ? remainingPhotos.slice(0, -1) : remainingPhotos;
        const strandedPhoto = hasOddLeftover ? remainingPhotos[remainingPhotos.length - 1] : null;
        const photoPairs: Array<typeof regularPhotos> = [];
        for (let i = 0; i < pairedPhotos.length; i += 2) {
          photoPairs.push(pairedPhotos.slice(i, i + 2));
        }
        const tailItems = [...(strandedPhoto ? [strandedPhoto] : []), ...(floorplan ? [floorplan] : [])];

        return (
          <Fragment key={opt.id}>
            <Page size="A4" style={styles.page}>
              <Text style={styles.acTitle}>{label}</Text>

              <View style={styles.acTable}>
                <View style={styles.acRowFirst}>
                  <Text style={styles.acLabelCell}>Aircraft type</Text>
                  <Text style={styles.acValueCell}>{opt.aircraft_type || ''}</Text>
                </View>
                <View style={[styles.acRow, { backgroundColor: COLORS.rowShade }]}>
                  <Text style={styles.acLabelCell}>Pax capacity</Text>
                  <Text style={styles.acValueCell}>{opt.aircraft_specs?.pax ? `${opt.aircraft_specs.pax}` : ''}</Text>
                </View>
                <View style={styles.acRow}>
                  <Text style={styles.acLabelCell}>Luggage Capacity</Text>
                  <Text style={styles.acValueCell}>{opt.baggage_capacity || ''}</Text>
                </View>
                <View style={[styles.acRow, { backgroundColor: COLORS.rowShade }]}>
                  <Text style={styles.acPriceLabel}>Price</Text>
                  <Text style={styles.acPriceValue}>{fmt(displayTotal, optCurrency)}</Text>
                </View>
              </View>

              {/* Ops and Sales each have their own note field now (one side
                  saving no longer overwrites the other's) - both print here,
                  stacked, under the same NOTE box. */}
              {(opt.quote_note || opt.quote_note_sales) && (
                <View style={styles.acNoteBox}>
                  <Text style={styles.acNoteLabel}>NOTE</Text>
                  <Text style={styles.acNoteText}>
                    {[opt.quote_note, opt.quote_note_sales].filter(Boolean).join('\n\n')}
                  </Text>
                </View>
              )}

              {photos.length === 0 ? (
                <Text style={styles.acPicsLabel}>*PICS</Text>
              ) : firstPagePhoto ? (
                <View style={styles.acGallery}>
                  <Image src={firstPagePhoto.src} style={styles.acImg} />
                </View>
              ) : null}

              <Footer />
            </Page>

            {photoPairs.map((pair, i) => (
              <Page key={`${opt.id}-photos-${i}`} size="A4" style={styles.page}>
                <View style={[styles.acGallery, { marginTop: 10 }]}>
                  {pair.map((img, j) => (
                    <Image key={j} src={img.src} style={styles.acImg} />
                  ))}
                </View>
                <Footer />
              </Page>
            ))}

            {tailItems.length > 0 && (
              <Page key={`${opt.id}-tail`} size="A4" style={styles.page}>
                <View style={[styles.acGallery, { marginTop: 10 }]}>
                  {tailItems.map((img, j) => (
                    <Image key={j} src={img.src} style={tailItems.length === 1 ? styles.acImgSolo : styles.acImg} />
                  ))}
                </View>
                <Footer />
              </Page>
            )}
          </Fragment>
        );
      })}

      {/* ============ FINAL PAGE — TERMS & ACCEPTANCE ============ */}
      <Page size="A4" style={styles.page}>
        <Text style={styles.sectionHeading}>Terms &amp; Conditions</Text>
        <View>
          {terms.map((tx, i) => (
            <Text key={i} style={styles.termRow}>{i + 1}. {fillTemplate(tx, vars)}</Text>
          ))}
        </View>
        <View style={styles.termRule} />

        <Text style={styles.sectionHeading}>Offer Acceptance</Text>
        <Text style={styles.acceptanceNote}>
          {data.options.length > 1
            ? '* By writing the offer number above and signing this quotation we will check if the aircraft is available and send you the flight booking form to be signed.'
            : '* By signing this quotation we will check if the aircraft is available and send you the flight booking form to be signed.'}
        </Text>

        <View style={styles.fieldsRow}>
          {data.options.length > 1 && (
            <View style={styles.fieldCol}>
              <Text style={styles.fieldLabel}>Offer number</Text>
              <Text style={styles.fieldLine}>——————</Text>
            </View>
          )}
          <View style={styles.fieldCol}>
            <Text style={styles.fieldLabel}>Name</Text>
            <Text style={styles.fieldLine}>——————————————</Text>
          </View>
          <View style={styles.fieldCol}>
            <Text style={styles.fieldLabel}>Signature</Text>
            <Text style={styles.fieldLine}>————————</Text>
          </View>
        </View>

        <Footer />
      </Page>
    </Document>
  );
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

// Decode any image (incl. webp) and re-encode as JPEG so @react-pdf/renderer accepts it.
async function rasterizeToJpeg(srcDataUrl: string): Promise<string> {
  return await new Promise((resolve, reject) => {
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('canvas ctx'));
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
        resolve(canvas.toDataURL('image/jpeg', 0.9));
      } catch (e) { reject(e); }
    };
    img.onerror = reject;
    img.src = srcDataUrl;
  });
}

async function urlToDataUrl(url: string): Promise<string | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    const dataUrl = await blobToDataUrl(blob);
    // react-pdf only supports jpg/png — re-encode anything else (webp, avif, etc.)
    const isJpgOrPng = /^data:image\/(jpeg|jpg|png);/i.test(dataUrl);
    if (isJpgOrPng) return dataUrl;
    try {
      return await rasterizeToJpeg(dataUrl);
    } catch {
      return null;
    }
  } catch {
    return null;
  }
}

async function resolveOptionImages(data: QuotationData): Promise<QuotationData> {
  const resolveList = async (list?: string[] | null) => {
    if (!list?.length) return list ?? [];
    const resolved = await Promise.all(list.map((u) => urlToDataUrl(u)));
    return resolved.filter((u): u is string => !!u);
  };
  const options = await Promise.all(
    data.options.map(async (opt: any) => ({
      ...opt,
      aircraft_images: await resolveList(opt.aircraft_images),
      interior_images: await resolveList(opt.interior_images),
      layout_image: opt.layout_image ? (await urlToDataUrl(opt.layout_image)) : null,
    }))
  );
  return { ...data, options: options as any };
}

// Spells out the month (e.g. "03 Nov 2026") instead of all-numeric
// DD/MM/YYYY, which read as MM/DD to anyone used to that order.
export function formatQuoteDate(date: Date): string {
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export async function generateQuotationPdf(data: QuotationData): Promise<Blob> {
  const resolved = await resolveOptionImages(data);
  const blob = await pdf(<QuotationDocument data={resolved} />).toBlob();
  return blob;
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
