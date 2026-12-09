import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';
import { Loader2, RotateCcw, Save } from 'lucide-react';
import { fetchQuotationTemplate } from '@/lib/fetchQuotationTemplate';
import {
  DEFAULT_QUOTATION_TEMPLATE,
  QUOTATION_TEMPLATE_KEY,
  TEMPLATE_PLACEHOLDERS,
  fillTemplate,
  normalizeTemplate,
} from '@/lib/quotationTemplate';

// Form state keeps the list fields as plain text (one item per line) so
// admins can edit them in a single textarea.
interface FormState {
  greeting: string;
  intro: string;
  notes: string;
  terms: string;
}

const toForm = (t: typeof DEFAULT_QUOTATION_TEMPLATE): FormState => ({
  greeting: t.greeting,
  intro: t.intro,
  notes: t.notes.join('\n'),
  terms: t.terms.join('\n'),
});

const splitLines = (s: string) => s.split('\n').map((l) => l.trim()).filter(Boolean);

const PREVIEW_VARS = { clientName: 'Mr. John Smith', company: 'Acme Holding', quoteNumber: 'Q-2026-0001' };

export function QuotationLayoutSettings() {
  const [form, setForm] = useState<FormState>(toForm(DEFAULT_QUOTATION_TEMPLATE));
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    fetchQuotationTemplate()
      .then((t) => setForm(toForm(t)))
      .finally(() => setIsLoading(false));
  }, []);

  const handleSave = async () => {
    const value = normalizeTemplate({
      greeting: form.greeting,
      intro: form.intro,
      notes: splitLines(form.notes),
      terms: splitLines(form.terms),
    });
    setIsSaving(true);
    try {
      const { data: auth } = await supabase.auth.getUser();
      const { error } = await supabase.from('system_settings').upsert(
        {
          key: QUOTATION_TEMPLATE_KEY,
          value: value as never,
          description: 'Quotation PDF letter wording (Settings → Quotation Layout)',
          updated_at: new Date().toISOString(),
          updated_by: auth.user?.id ?? null,
        },
        { onConflict: 'key' },
      );
      if (error) throw error;
      setForm(toForm(value));
      toast.success('Quotation layout saved');
    } catch (error) {
      console.error('Error saving quotation layout:', error);
      toast.error('Failed to save quotation layout');
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const notes = splitLines(form.notes);
  const terms = splitLines(form.terms);

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Quotation Layout</CardTitle>
          <CardDescription>
            Edit the wording printed on every quotation PDF. Changes apply to quotations generated or downloaded after saving.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="qt-greeting">Greeting</Label>
            <Input
              id="qt-greeting"
              value={form.greeting}
              placeholder="Dear {client_name},"
              onChange={(e) => setForm({ ...form, greeting: e.target.value })}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="qt-intro">Message</Label>
            <Textarea
              id="qt-intro"
              rows={4}
              value={form.intro}
              onChange={(e) => setForm({ ...form, intro: e.target.value })}
            />
            <p className="text-xs text-muted-foreground">Shown under the greeting, above the route table.</p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="qt-notes">Notes under the route table</Label>
            <Textarea
              id="qt-notes"
              rows={3}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
            <p className="text-xs text-muted-foreground">One note per line. Leave empty to print no notes.</p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="qt-terms">Terms &amp; Conditions</Label>
            <Textarea
              id="qt-terms"
              rows={5}
              value={form.terms}
              onChange={(e) => setForm({ ...form, terms: e.target.value })}
            />
            <p className="text-xs text-muted-foreground">One term per line; they're numbered automatically on the last page.</p>
          </div>

          <div className="rounded-md bg-muted/50 p-3 space-y-1">
            <p className="text-xs font-medium">Placeholders you can use</p>
            {TEMPLATE_PLACEHOLDERS.map((p) => (
              <p key={p.token} className="text-xs text-muted-foreground">
                <code className="font-mono text-foreground">{p.token}</code> — {p.description}
              </p>
            ))}
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => setForm(toForm(DEFAULT_QUOTATION_TEMPLATE))}
              disabled={isSaving}
            >
              <RotateCcw className="h-4 w-4 mr-2" />
              Reset to default
            </Button>
            <Button onClick={handleSave} disabled={isSaving} className="bg-accent hover:bg-accent/90 text-accent-foreground">
              {isSaving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
              Save Layout
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="h-fit lg:sticky lg:top-4">
        <CardHeader>
          <CardTitle>Preview</CardTitle>
          <CardDescription>Sample client data, so you can see how placeholders fill in.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border bg-white p-5 text-[13px] leading-relaxed text-neutral-900 space-y-3">
            <p className="font-bold">QUOTATION {PREVIEW_VARS.quoteNumber}</p>
            <p>{fillTemplate(form.greeting || DEFAULT_QUOTATION_TEMPLATE.greeting, PREVIEW_VARS)}</p>
            <p className="whitespace-pre-line">{fillTemplate(form.intro || DEFAULT_QUOTATION_TEMPLATE.intro, PREVIEW_VARS)}</p>
            <div className="rounded border border-dashed border-neutral-300 py-3 text-center text-xs text-neutral-500">
              Route table
            </div>
            {notes.length > 0 && (
              <div className="space-y-1">
                {notes.map((n, i) => <p key={i}>* {fillTemplate(n, PREVIEW_VARS)}</p>)}
              </div>
            )}
            <div className="border-t pt-3">
              <p className="font-semibold mb-1">Terms &amp; Conditions</p>
              {(terms.length ? terms : DEFAULT_QUOTATION_TEMPLATE.terms).map((t, i) => (
                <p key={i}>{i + 1}. {fillTemplate(t, PREVIEW_VARS)}</p>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
