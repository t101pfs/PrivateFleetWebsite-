import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Separator } from '@/components/ui/separator';
import { toast } from 'sonner';
import { Loader2, Save, Upload, Trash2 } from 'lucide-react';
import { COMPANY_LOGO_KEY } from '@/lib/fetchCompanyLogo';
import { useAuth } from '@/contexts/AuthContext';
import defaultLogo from '@/assets/pf-logo-burgundy.png';

// Stored inline (as a data URL) in system_settings, so keep it small.
const MAX_LOGO_BYTES = 1024 * 1024;
const LOGO_TYPES = ['image/png', 'image/jpeg'];

type SystemSetting = {
  id: string;
  key: string;
  value: any;
  description: string | null;
};

const defaultSettings = {
  company_name: 'Private Fleet Services',
  default_currency: 'USD',
  timezone: 'America/New_York',
  email_notifications: true,
  auto_confirm_quotes: false,
  require_approval_above: 50000,
  max_passengers: 19,
  commission_min_percent: 0,
  commission_max_percent: 25,
  /** Data URL of the uploaded document logo; '' = use the built-in logo. */
  [COMPANY_LOGO_KEY]: '' as string,
};

export function SystemSettings() {
  const { user } = useAuth();
  // The document logo is Super Admin-only; Admins see and save every other
  // setting on this page as before.
  const canEditLogo = user?.role === 'super_admin';
  const [settings, setSettings] = useState(defaultSettings);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    fetchSettings();
  }, []);

  const fetchSettings = async () => {
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('system_settings')
        .select('*');

      if (error) throw error;

      if (data && data.length > 0) {
        const settingsMap = data.reduce((acc, setting) => {
          acc[setting.key] = setting.value;
          return acc;
        }, {} as Record<string, any>);
        setSettings({ ...defaultSettings, ...settingsMap });
      }
    } catch (error: any) {
      console.error('Error fetching settings:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleLogoFile = (file: File | undefined) => {
    if (!file) return;
    if (!LOGO_TYPES.includes(file.type)) {
      toast.error('Logo must be a PNG or JPEG image');
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      toast.error('Logo must be 1 MB or smaller');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setSettings((s) => ({ ...s, [COMPANY_LOGO_KEY]: String(reader.result) }));
    reader.onerror = () => toast.error('Could not read that image');
    reader.readAsDataURL(file);
  };

  const handleSaveSettings = async () => {
    setIsSaving(true);
    try {
      // Upsert each setting
      for (const [key, value] of Object.entries(settings)) {
        // Never let a non-Super Admin save write the logo row (not even
        // the value it loaded), so it can't clobber a newer upload.
        if (key === COMPANY_LOGO_KEY && !canEditLogo) continue;
        const { error } = await supabase
          .from('system_settings')
          .upsert({
            key,
            value,
            updated_at: new Date().toISOString(),
          }, {
            onConflict: 'key',
          });

        if (error) throw error;
      }

      toast.success('Settings saved successfully');
    } catch (error: any) {
      console.error('Error saving settings:', error);
      toast.error('Failed to save settings');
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

  return (
    <div className="space-y-6">
      {/* General Settings */}
      <Card>
        <CardHeader>
          <CardTitle>General Settings</CardTitle>
          <CardDescription>
            Configure basic system settings and preferences.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="company_name">Company Name</Label>
              <Input
                id="company_name"
                value={settings.company_name}
                onChange={(e) => setSettings({ ...settings, company_name: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="default_currency">Default Currency</Label>
              <Input
                id="default_currency"
                value={settings.default_currency}
                onChange={(e) => setSettings({ ...settings, default_currency: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="timezone">Timezone</Label>
              <Input
                id="timezone"
                value={settings.timezone}
                onChange={(e) => setSettings({ ...settings, timezone: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="max_passengers">Max Passengers per Flight</Label>
              <Input
                id="max_passengers"
                type="number"
                value={settings.max_passengers}
                onChange={(e) => setSettings({ ...settings, max_passengers: parseInt(e.target.value) || 0 })}
              />
            </div>
          </div>

          {canEditLogo && (<>
          <Separator />

          <div className="space-y-3">
            <div className="space-y-0.5">
              <Label htmlFor="company_logo">Company Logo</Label>
              <p className="text-sm text-muted-foreground">
                Printed on system documents (Quotation and Flight Briefing). PNG or JPEG, up to 1 MB. A wide logo on a transparent or white background works best.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex h-16 w-48 items-center justify-center rounded-md border bg-white p-2">
                <img
                  src={settings[COMPANY_LOGO_KEY] || defaultLogo}
                  alt="Document logo"
                  className="max-h-full max-w-full object-contain"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" asChild>
                  <label htmlFor="company_logo" className="cursor-pointer">
                    <Upload className="h-4 w-4 mr-2" />
                    {settings[COMPANY_LOGO_KEY] ? 'Replace logo' : 'Upload logo'}
                  </label>
                </Button>
                <input
                  id="company_logo"
                  type="file"
                  accept="image/png,image/jpeg"
                  className="sr-only"
                  onChange={(e) => {
                    handleLogoFile(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                {settings[COMPANY_LOGO_KEY] && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setSettings({ ...settings, [COMPANY_LOGO_KEY]: '' })}
                  >
                    <Trash2 className="h-4 w-4 mr-2" />
                    Use default logo
                  </Button>
                )}
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              {settings[COMPANY_LOGO_KEY] ? 'Custom logo selected.' : 'Using the built-in logo.'} Click Save Settings to apply.
            </p>
          </div>
          </>)}
        </CardContent>
      </Card>

      {/* Notification Settings */}
      <Card>
        <CardHeader>
          <CardTitle>Notifications</CardTitle>
          <CardDescription>
            Configure email and system notification preferences.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="space-y-0.5">
              <Label htmlFor="email_notifications">Email Notifications</Label>
              <p className="text-sm text-muted-foreground">
                Send email notifications for new requests and updates.
              </p>
            </div>
            <Switch
              id="email_notifications"
              checked={settings.email_notifications}
              onCheckedChange={(checked) => setSettings({ ...settings, email_notifications: checked })}
            />
          </div>
          <Separator />
          <div className="flex items-center justify-between">
            <div className="space-y-0.5">
              <Label htmlFor="auto_confirm_quotes">Auto-confirm Quotes</Label>
              <p className="text-sm text-muted-foreground">
                Automatically confirm quotes below the approval threshold.
              </p>
            </div>
            <Switch
              id="auto_confirm_quotes"
              checked={settings.auto_confirm_quotes}
              onCheckedChange={(checked) => setSettings({ ...settings, auto_confirm_quotes: checked })}
            />
          </div>
        </CardContent>
      </Card>

      {/* Approval Settings */}
      <Card>
        <CardHeader>
          <CardTitle>Approval Workflow</CardTitle>
          <CardDescription>
            Configure approval thresholds and workflows.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="require_approval_above">Require Approval Above ($)</Label>
            <Input
              id="require_approval_above"
              type="number"
              value={settings.require_approval_above}
              onChange={(e) => setSettings({ ...settings, require_approval_above: parseInt(e.target.value) || 0 })}
            />
            <p className="text-sm text-muted-foreground">
              Quotes above this amount will require manager approval.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Commission Limits */}
      <Card>
        <CardHeader>
          <CardTitle>Commission Limits</CardTitle>
          <CardDescription>
            The allowed range for the commission % Sales enters when preparing a client quotation.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="commission_min_percent">Minimum Commission %</Label>
              <Input
                id="commission_min_percent"
                type="number"
                min="0"
                max="100"
                step="0.1"
                value={settings.commission_min_percent}
                onChange={(e) => setSettings({ ...settings, commission_min_percent: parseFloat(e.target.value) || 0 })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="commission_max_percent">Maximum Commission %</Label>
              <Input
                id="commission_max_percent"
                type="number"
                min="0"
                max="100"
                step="0.1"
                value={settings.commission_max_percent}
                onChange={(e) => setSettings({ ...settings, commission_max_percent: parseFloat(e.target.value) || 0 })}
              />
            </div>
          </div>
          <p className="text-sm text-muted-foreground">
            Sales won't be able to generate a quotation with a commission % outside this range.
          </p>
        </CardContent>
      </Card>

      {/* Save Button */}
      <div className="flex justify-end">
        <Button onClick={handleSaveSettings} disabled={isSaving} className="bg-accent hover:bg-accent/90 text-accent-foreground">
          {isSaving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
          <Save className="h-4 w-4 mr-2" />
          Save Settings
        </Button>
      </div>
    </div>
  );
}
