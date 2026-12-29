import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { SystemSettings } from '@/components/settings/SystemSettings';
import { AuditLogs } from '@/components/settings/AuditLogs';
import { KPIManagement } from '@/components/settings/KPIManagement';
import { PageAccessSettings } from '@/components/settings/PageAccessSettings';
import { WorkflowTimersCard } from '@/components/settings/WorkflowTimersCard';
import { QuotationLayoutSettings } from '@/components/settings/QuotationLayoutSettings';
import { AnnualTargetSettings } from '@/components/settings/AnnualTargetSettings';
import { Settings as SettingsIcon, FileText, Target, Lock, FileSignature, Goal } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';

export default function Settings() {
  const [activeTab, setActiveTab] = useState('audit');
  const { user, isLoading } = useAuth();
  
  // Show loading state while checking authentication
  if (isLoading) {
    return (
      <DashboardLayout>
        <div className="flex items-center justify-center h-64">
          <div className="text-muted-foreground">Loading...</div>
        </div>
      </DashboardLayout>
    );
  }
  
  // Redirect non-admin users to dashboard - only admin and super_admin can access settings
  if (user?.role !== 'admin' && user?.role !== 'super_admin') {
    return <Navigate to="/dashboard" replace />;
  }
  
  // System Settings (incl. commission % limits) is Admin + Super Admin, not
  // Super Admin-only — the commission range specifically needs to be settable
  // by either, per the user's explicit instruction.
  const isAdminOrSuper = user?.role === 'admin' || user?.role === 'super_admin';

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl md:text-3xl font-bold text-foreground">Admin Settings</h1>
          <p className="text-muted-foreground mt-1">
            System configuration and audit logs.
          </p>
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
          <div className="overflow-x-auto -mx-1 px-1">
            <TabsList className="bg-muted/50 p-1 w-max">
              {isAdminOrSuper && (
                <TabsTrigger value="settings" className="flex items-center gap-2">
                  <SettingsIcon className="h-4 w-4" />
                  <span className="hidden sm:inline">System Settings</span>
                  <span className="sm:hidden">System</span>
                </TabsTrigger>
              )}
              <TabsTrigger value="audit" className="flex items-center gap-2">
                <FileText className="h-4 w-4" />
                <span className="hidden sm:inline">Audit Logs</span>
                <span className="sm:hidden">Audit</span>
              </TabsTrigger>
              <TabsTrigger value="kpis" className="flex items-center gap-2">
                <Target className="h-4 w-4" />
                <span className="hidden sm:inline">KPI Management</span>
                <span className="sm:hidden">KPIs</span>
              </TabsTrigger>
              <TabsTrigger value="page-access" className="flex items-center gap-2">
                <Lock className="h-4 w-4" />
                <span className="hidden sm:inline">Page Access</span>
                <span className="sm:hidden">Pages</span>
              </TabsTrigger>
              {isAdminOrSuper && (
                <TabsTrigger value="quotation-layout" className="flex items-center gap-2">
                  <FileSignature className="h-4 w-4" />
                  <span className="hidden sm:inline">Quotation Layout</span>
                  <span className="sm:hidden">Quotation</span>
                </TabsTrigger>
              )}
              {isAdminOrSuper && (
                <TabsTrigger value="annual-target" className="flex items-center gap-2">
                  <Goal className="h-4 w-4" />
                  <span className="hidden sm:inline">Annual Target</span>
                  <span className="sm:hidden">Target</span>
                </TabsTrigger>
              )}
            </TabsList>
          </div>

          {isAdminOrSuper && (
            <TabsContent value="settings" className="mt-6 space-y-6">
              <SystemSettings />
              <WorkflowTimersCard />
            </TabsContent>
          )}

          <TabsContent value="audit" className="mt-6">
            <AuditLogs />
          </TabsContent>

          <TabsContent value="kpis" className="mt-6">
            <KPIManagement />
          </TabsContent>

          <TabsContent value="page-access" className="mt-6">
            <PageAccessSettings />
          </TabsContent>

          {isAdminOrSuper && (
            <TabsContent value="quotation-layout" className="mt-6">
              <QuotationLayoutSettings />
            </TabsContent>
          )}

          {isAdminOrSuper && (
            <TabsContent value="annual-target" className="mt-6">
              <AnnualTargetSettings />
            </TabsContent>
          )}
        </Tabs>
      </div>
    </DashboardLayout>
  );
}
