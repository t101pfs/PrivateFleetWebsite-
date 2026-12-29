import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { AlertTriangle, Copy, Loader2, Plus, Save, Trash2 } from 'lucide-react';
import { friendlyError } from '@/lib/friendlyError';
import { useSalesTargets } from '@/hooks/useSalesTarget';
import { cn } from '@/lib/utils';
import {
  QUARTERS, TARGET_CURRENCIES, companyQuarterTargets, currentTargetPeriod, emptySalesTarget, formatFullSar,
  memberAnnualTarget, memberQuarterTargets, sumPercent, validateSalesTarget, type SalesTarget, type TargetMember,
} from '@/lib/salesTarget';

const NO_ACCOUNT = 'none';

/** Blank reads as 0 when editing, so a cleared field never becomes NaN. */
const toNumber = (value: string) => (value.trim() === '' ? 0 : Number(value));

function PercentInput({ value, onChange, label, id }: { value: number; onChange: (n: number) => void; label: string; id?: string }) {
  return (
    <div className="relative">
      <Input
        id={id}
        type="number"
        inputMode="decimal"
        min={0}
        max={100}
        step="any"
        aria-label={label}
        value={value === 0 ? '' : value}
        placeholder="0"
        onChange={(e) => onChange(toNumber(e.target.value))}
        className="pr-8 tabular-nums"
      />
      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">%</span>
    </div>
  );
}

function TotalPercent({ total }: { total: number }) {
  return (
    <span className={cn('text-sm font-medium tabular-nums', total === 100 ? 'text-success' : 'text-destructive')}>
      Total {total}%
    </span>
  );
}

export function AnnualTargetSettings() {
  const { supabaseUser } = useAuth();
  const queryClient = useQueryClient();
  const { data: plans, isLoading, error } = useSalesTargets();
  const thisYear = currentTargetPeriod().year;
  const [year, setYear] = useState(thisYear);
  const [form, setForm] = useState<SalesTarget>(() => emptySalesTarget(thisYear));
  const [dirty, setDirty] = useState(false);

  const { data: staff = [] } = useQuery({
    queryKey: ['profiles-for-sales-target'],
    queryFn: async () => {
      const [{ data: roles, error: rolesError }, { data: profiles, error: profilesError }] = await Promise.all([
        supabase.from('user_roles').select('user_id').in('role', ['sales', 'admin', 'super_admin']),
        supabase.from('profiles').select('user_id, full_name, email').order('full_name'),
      ]);
      if (rolesError) throw rolesError;
      if (profilesError) throw profilesError;
      const ids = new Set(roles.map((r) => r.user_id));
      return profiles.filter((p) => ids.has(p.user_id)).map((p) => ({ id: p.user_id, name: p.full_name || p.email }));
    },
  });

  const saved = plans?.find((p) => p.year === year);
  // Load the chosen year, but never over edits that haven't been saved yet.
  useEffect(() => {
    if (!dirty) setForm(saved ?? emptySalesTarget(year));
  }, [saved, year, dirty]);

  const years = useMemo(() => {
    const all = new Set([thisYear - 1, thisYear, thisYear + 1, ...(plans ?? []).map((p) => p.year)]);
    return [...all].sort((a, b) => b - a);
  }, [plans, thisYear]);
  const copySource = plans?.find((p) => p.year !== year);

  const update = (change: Partial<SalesTarget>) => {
    setForm((f) => ({ ...f, ...change }));
    setDirty(true);
  };
  const updateMember = (id: string, change: Partial<TargetMember>) =>
    update({ members: form.members.map((m) => (m.id === id ? { ...m, ...change } : m)) });
  const replaceAt = <T,>(list: T[], index: number, value: T) => list.map((v, i) => (i === index ? value : v));

  const changeYear = (next: number) => {
    if (dirty && !window.confirm(`Discard your unsaved changes to ${year}?`)) return;
    setDirty(false);
    setYear(next);
  };

  const save = useMutation({
    mutationFn: async (plan: SalesTarget) => {
      const { error: saveError } = await supabase.from('sales_targets').upsert(
        {
          ...plan,
          members: plan.members.map((m) => ({ ...m, name: m.name.trim(), role: m.role.trim() })) as never,
          exchange_rates: plan.exchange_rates as never,
          updated_at: new Date().toISOString(),
          updated_by: supabaseUser?.id ?? null,
        },
        { onConflict: 'year' },
      );
      if (saveError) throw saveError;
      await supabase.from('audit_logs').insert({
        user_id: supabaseUser?.id,
        action: 'sales_target_updated',
        entity_type: 'sales_target',
        entity_id: String(plan.year),
        details: { annual_target: plan.annual_target, employees: plan.members.length },
      });
    },
    onSuccess: async (_data, plan) => {
      await queryClient.invalidateQueries({ queryKey: ['sales-targets'] });
      setDirty(false);
      toast.success(`${plan.year} target saved`);
    },
    onError: (e: Error) => toast.error(friendlyError(e, 'Failed to save the target')),
  });

  const handleSave = () => {
    const problem = validateSalesTarget(form);
    if (problem) toast.error(problem);
    else save.mutate(form);
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (error) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-sm text-muted-foreground">
          {friendlyError(error, "The annual target couldn't be loaded.")}
        </CardContent>
      </Card>
    );
  }

  const shareTotal = sumPercent(form.members.map((m) => m.percent));
  const companyQuarters = companyQuarterTargets(form);
  const usedAccounts = new Set(form.members.map((m) => m.user_id).filter(Boolean));

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-col gap-4 space-y-0 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1.5">
            <CardTitle>Annual Target</CardTitle>
            <CardDescription>The company sales target and how much of it belongs to each quarter.</CardDescription>
          </div>
          <div className="flex items-center gap-2">
            {!saved && copySource && (
              <Button
                variant="outline"
                onClick={() => update({ ...structuredClone(copySource), year })}
              >
                <Copy className="h-4 w-4 mr-2" />
                Copy {copySource.year}
              </Button>
            )}
            <Select value={String(year)} onValueChange={(v) => changeYear(Number(v))}>
              <SelectTrigger className="w-28" aria-label="Year"><SelectValue /></SelectTrigger>
              <SelectContent>
                {years.map((y) => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="max-w-sm space-y-2">
            <Label htmlFor="annual-target">Company annual target (SAR)</Label>
            <Input
              id="annual-target"
              inputMode="numeric"
              placeholder="25,000,000"
              value={form.annual_target ? form.annual_target.toLocaleString('en-US') : ''}
              onChange={(e) => update({ annual_target: Number(e.target.value.replace(/\D/g, '')) })}
              className="text-lg font-semibold tabular-nums"
            />
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">Quarter weighting</p>
              <TotalPercent total={sumPercent(form.quarter_weights)} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {QUARTERS.map((q) => (
                <div key={q} className="space-y-2 rounded-lg border p-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <Label htmlFor={`weight-${q}`}>Q{q + 1}</Label>
                    <span className="text-xs tabular-nums text-muted-foreground">{formatFullSar(companyQuarters[q])}</span>
                  </div>
                  <PercentInput
                    id={`weight-${q}`}
                    label={`Q${q + 1} weight`}
                    value={form.quarter_weights[q]}
                    onChange={(n) => update({ quarter_weights: replaceAt(form.quarter_weights, q, n) })}
                  />
                  <Input
                    aria-label={`Q${q + 1} reason`}
                    placeholder="Reason, e.g. Hajj season"
                    title={form.quarter_notes[q]}
                    value={form.quarter_notes[q]}
                    onChange={(e) => update({ quarter_notes: replaceAt(form.quarter_notes, q, e.target.value) })}
                    className="text-xs"
                  />
                </div>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-4 space-y-0 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1.5">
            <CardTitle>Distribution</CardTitle>
            <CardDescription>
              Each employee's share of the annual target. Sales count for the linked account.
            </CardDescription>
          </div>
          <Button
            variant="outline"
            onClick={() => update({
              members: [...form.members, { id: crypto.randomUUID(), user_id: null, name: '', role: '', percent: 0, quarter_weights: null }],
            })}
          >
            <Plus className="h-4 w-4 mr-2" />
            Add employee
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {form.members.length === 0 && (
            <p className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">
              No employees yet. Add the sales team to share out the target.
            </p>
          )}

          {form.members.map((m) => {
            const quarters = memberQuarterTargets(form, m);
            const label = m.name || 'New employee';
            const custom = m.quarter_weights;
            return (
              <div key={m.id} className="space-y-3 rounded-lg border p-4">
                <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1.3fr_1.2fr_1.2fr_7rem_9rem_auto]">
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">Account</Label>
                    <Select
                      value={m.user_id ?? NO_ACCOUNT}
                      onValueChange={(v) => {
                        const person = staff.find((s) => s.id === v);
                        updateMember(m.id, person ? { user_id: person.id, name: m.name || person.name } : { user_id: null });
                      }}
                    >
                      <SelectTrigger aria-label={`${label} account`}><SelectValue /></SelectTrigger>
                      <SelectContent className="max-h-72">
                        <SelectItem value={NO_ACCOUNT}>No account</SelectItem>
                        {m.user_id && !staff.some((s) => s.id === m.user_id) && (
                          <SelectItem value={m.user_id}>{m.name} (not in Sales)</SelectItem>
                        )}
                        {staff.filter((s) => s.id === m.user_id || !usedAccounts.has(s.id)).map((s) => (
                          <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground" htmlFor={`name-${m.id}`}>Name</Label>
                    <Input id={`name-${m.id}`} value={m.name} onChange={(e) => updateMember(m.id, { name: e.target.value })} />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground" htmlFor={`role-${m.id}`}>Role in the team</Label>
                    <Input
                      id={`role-${m.id}`}
                      placeholder="e.g. Core"
                      value={m.role}
                      onChange={(e) => updateMember(m.id, { role: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground" htmlFor={`share-${m.id}`}>Share</Label>
                    <PercentInput
                      id={`share-${m.id}`}
                      label={`${label} share`}
                      value={m.percent}
                      onChange={(n) => updateMember(m.id, { percent: n })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <p className="text-xs text-muted-foreground">Annual target</p>
                    <p className="flex h-10 items-center text-sm font-semibold tabular-nums">
                      {formatFullSar(memberAnnualTarget(form, m))}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove ${label}`}
                    onClick={() => update({ members: form.members.filter((x) => x.id !== m.id) })}
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>

                <div className="grid grid-cols-2 gap-3 lg:grid-cols-[12rem_repeat(4,1fr)]">
                  <div className="col-span-2 flex flex-col justify-center gap-1 lg:col-span-1">
                    <div className="flex items-center gap-2">
                      <Switch
                        id={`custom-${m.id}`}
                        checked={!!custom}
                        onCheckedChange={(on) => updateMember(m.id, { quarter_weights: on ? [...form.quarter_weights] : null })}
                      />
                      <Label htmlFor={`custom-${m.id}`} className="text-xs font-normal">Own quarter split</Label>
                    </div>
                    {custom && <TotalPercent total={sumPercent(custom)} />}
                  </div>
                  {QUARTERS.map((q) => (
                    <div key={q} className="space-y-1.5 rounded-md bg-muted/50 px-3 py-2">
                      <p className="text-xs text-muted-foreground">Q{q + 1}</p>
                      <p className="text-sm font-medium tabular-nums">{quarters[q].toLocaleString('en-US')}</p>
                      {custom && (
                        <PercentInput
                          label={`${label} Q${q + 1} weight`}
                          value={custom[q]}
                          onChange={(n) => updateMember(m.id, { quarter_weights: replaceAt(custom, q, n) })}
                        />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}

          {form.members.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <TotalPercent total={shareTotal} />
              {shareTotal < 100 && (
                <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  <AlertTriangle className="h-4 w-4 text-warning" />
                  {formatFullSar((form.annual_target * (100 - shareTotal)) / 100)} isn't assigned to anyone
                </span>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Exchange rates</CardTitle>
          <CardDescription>
            Used to count sales priced in other currencies. A sale in a currency with no rate isn't counted, and the
            Sales Target page says so.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {TARGET_CURRENCIES.map((c) => (
            <div key={c} className="space-y-1.5">
              <Label htmlFor={`rate-${c}`}>1 {c} in SAR</Label>
              <Input
                id={`rate-${c}`}
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                placeholder="Not set"
                value={form.exchange_rates[c] || ''}
                onChange={(e) => update({ exchange_rates: { ...form.exchange_rates, [c]: Math.max(0, toNumber(e.target.value)) } })}
                className="tabular-nums"
              />
            </div>
          ))}
        </CardContent>
      </Card>

      <div className="flex items-center justify-end gap-3">
        {dirty && <span className="text-sm text-muted-foreground">Unsaved changes</span>}
        <Button onClick={handleSave} disabled={save.isPending || !dirty} className="bg-accent hover:bg-accent/90 text-accent-foreground">
          {save.isPending ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
          Save {year} target
        </Button>
      </div>
    </div>
  );
}
