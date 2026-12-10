import { supabase } from '@/integrations/supabase/client';

// Admin Settings → General Settings → Company Logo. Stored as a PNG/JPEG
// data URL in system_settings so the PDF renderer can draw it directly
// (react-pdf can't render WebP/SVG, and a data URL needs no storage bucket
// or signed URL).
export const COMPANY_LOGO_KEY = 'company_logo';

/** The uploaded logo as a data URL, or null to use the built-in logo.
 * Never throws: a read failure just falls back to the default. */
export async function fetchCompanyLogo(): Promise<string | null> {
  try {
    const { data, error } = await supabase
      .from('system_settings')
      .select('value')
      .eq('key', COMPANY_LOGO_KEY)
      .maybeSingle();
    if (error) throw error;
    const v = data?.value;
    return typeof v === 'string' && v.startsWith('data:image/') ? v : null;
  } catch (err) {
    console.warn('Using default document logo:', err);
    return null;
  }
}
