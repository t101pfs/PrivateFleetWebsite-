// The editable wording of the quotation PDF's cover letter and T&C page,
// managed from Admin Settings → Quotation Layout. Stored as one JSON row in
// system_settings (key below) so no schema change is needed.
export const QUOTATION_TEMPLATE_KEY = 'quotation_template';

export interface QuotationTemplate {
  /** e.g. "Dear {client_name}," or "Dear Partner," */
  greeting: string;
  /** The paragraph right under the greeting, above the route table. */
  intro: string;
  /** One "* ..." line each, printed under the route table. */
  notes: string[];
  /** Numbered Terms & Conditions on the last page. */
  terms: string[];
}

export const DEFAULT_QUOTATION_TEMPLATE: QuotationTemplate = {
  greeting: 'Dear {client_name},',
  intro: 'Thank you for your enquiry, we are pleased to give you offers for the following route :',
  notes: [
    'Kindly find the Aircraft offers in the next pages with pictures.',
    'Kindly find this Quotation Terms & Conditions in the last page.',
  ],
  terms: [
    'All offers are subject to aircraft and crew serviceability and availability.',
    'All quoted prices are including taxes and 15% VAT if applicable.',
    'Any changes in routes or any additional needs may change the quoted prices.',
  ],
};

export const TEMPLATE_PLACEHOLDERS: Array<{ token: string; description: string }> = [
  { token: '{client_name}', description: 'Contact person, with Mr./Mrs. if set (falls back to "Sir")' },
  { token: '{company}', description: 'Client company name' },
  { token: '{quote_number}', description: 'Quotation number' },
];

export interface TemplateVars {
  clientName: string;
  company?: string;
  quoteNumber: string;
}

export function fillTemplate(text: string, vars: TemplateVars): string {
  return text
    .replace(/\{client_name\}/g, vars.clientName)
    .replace(/\{company\}/g, vars.company || '')
    .replace(/\{quote_number\}/g, vars.quoteNumber);
}

/** Merges whatever is stored over the defaults, so a missing or partial
 * row (or blank fields) never produces an empty letter. */
export function normalizeTemplate(raw: unknown): QuotationTemplate {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<QuotationTemplate>;
  const lines = (v: unknown, fallback: string[]) => {
    if (!Array.isArray(v)) return fallback;
    const clean = v.map((s) => String(s ?? '').trim()).filter(Boolean);
    return clean;
  };
  return {
    greeting: typeof r.greeting === 'string' && r.greeting.trim() ? r.greeting : DEFAULT_QUOTATION_TEMPLATE.greeting,
    intro: typeof r.intro === 'string' && r.intro.trim() ? r.intro : DEFAULT_QUOTATION_TEMPLATE.intro,
    notes: lines(r.notes, DEFAULT_QUOTATION_TEMPLATE.notes),
    terms: (() => {
      const t = lines(r.terms, DEFAULT_QUOTATION_TEMPLATE.terms);
      return t.length ? t : DEFAULT_QUOTATION_TEMPLATE.terms;
    })(),
  };
}
