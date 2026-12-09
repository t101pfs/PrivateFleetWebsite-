import { supabase } from '@/integrations/supabase/client';
import { DEFAULT_QUOTATION_TEMPLATE, QUOTATION_TEMPLATE_KEY, normalizeTemplate, type QuotationTemplate } from '@/lib/quotationTemplate';

// Kept apart from quotationTemplate.ts so the PDF renderer (and its tests)
// never pull in the Supabase client.
/** Never throws: if the row can't be read (no row yet, or a role without
 * read access to system_settings) the PDF falls back to the default text. */
export async function fetchQuotationTemplate(): Promise<QuotationTemplate> {
  try {
    const { data, error } = await supabase
      .from('system_settings')
      .select('value')
      .eq('key', QUOTATION_TEMPLATE_KEY)
      .maybeSingle();
    if (error) throw error;
    return normalizeTemplate(data?.value);
  } catch (err) {
    console.warn('Using default quotation template:', err);
    return DEFAULT_QUOTATION_TEMPLATE;
  }
}
