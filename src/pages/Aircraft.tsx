import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { AddEditAircraftDialog, type AircraftRow } from '@/components/aircraft/AddEditAircraftDialog';
import { AddEditOperatorDialog, type OperatorRow } from '@/components/aircraft/AddEditOperatorDialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AvailabilityBadge } from '@/components/aircraft/AvailabilityBadge';
import { AvailabilityOverview } from '@/components/aircraft/AvailabilityOverview';
import { UpdateAvailabilityDialog } from '@/components/aircraft/UpdateAvailabilityDialog';
import { useAuth } from '@/contexts/AuthContext';
import { ListPagination } from '@/components/ListPagination';
import { usePagination } from '@/hooks/usePagination';
import { canManageAircraft } from '@/hooks/useAircraftAvailability';
import { REMINDER_FREQUENCY_LABEL, formatAppDateTime, type ReminderFrequency } from '@/lib/aircraftAvailability';
import {
  Plus,
  Search,
  Plane,
  MapPin,
  Users,
  Building2,
  Mail,
  Phone,
  Pencil,
  Wifi,
  RefreshCw,
} from 'lucide-react';

const OPERATOR_STATUS_BADGE: Record<string, string> = {
  active: 'bg-success/10 text-success',
  inactive: 'bg-muted text-muted-foreground',
};

export default function Aircraft() {
  const [searchQuery, setSearchQuery] = useState('');
  const [viewAircraft, setViewAircraft] = useState<AircraftRow | null>(null);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [editAircraft, setEditAircraft] = useState<AircraftRow | null>(null);
  const [aircraftDialogOpen, setAircraftDialogOpen] = useState(false);
  const [editOperator, setEditOperator] = useState<OperatorRow | null>(null);
  const [operatorDialogOpen, setOperatorDialogOpen] = useState(false);
  const [updateAircraftId, setUpdateAircraftId] = useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const canUpdateAvailability = canManageAircraft(user?.role);

  const { data: aircraft = [], isLoading: aircraftLoading } = useQuery({
    queryKey: ['aircraft-list'],
    queryFn: async () => {
      const { data, error } = await supabase.from('aircraft').select('*').order('tail_number');
      if (error) throw error;
      return data as AircraftRow[];
    },
  });

  const { data: operators = [], isLoading: operatorsLoading } = useQuery({
    queryKey: ['operators-list'],
    queryFn: async () => {
      const { data, error } = await supabase.from('operators').select('*').order('name');
      if (error) throw error;
      return data as OperatorRow[];
    },
  });

  const operatorById = useMemo(() => new Map(operators.map((op) => [op.id, op])), [operators]);
  const aircraftCountByOperator = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ac of aircraft) {
      if (!ac.operator_id) continue;
      counts.set(ac.operator_id, (counts.get(ac.operator_id) || 0) + 1);
    }
    return counts;
  }, [aircraft]);

  // Dialogs read the latest row from the list (kept fresh by invalidation
  // and realtime) rather than a snapshot taken when they opened.
  const aircraftById = useMemo(() => new Map(aircraft.map((ac) => [ac.id, ac])), [aircraft]);
  const updateAircraft = updateAircraftId ? aircraftById.get(updateAircraftId) ?? null : null;
  const detailAircraft = viewAircraft ? aircraftById.get(viewAircraft.id) ?? viewAircraft : null;
  const operatorName = (operatorId: string | null) => (operatorId ? operatorById.get(operatorId)?.name ?? null : null);

  // Deep link from an availability reminder: /aircraft?update=<id>
  useEffect(() => {
    const id = searchParams.get('update');
    if (!id || aircraftLoading) return;
    if (aircraftById.has(id) && canUpdateAvailability) setUpdateAircraftId(id);
    searchParams.delete('update');
    setSearchParams(searchParams, { replace: true });
  }, [searchParams, setSearchParams, aircraftById, aircraftLoading, canUpdateAvailability]);

  const filteredAircraft = aircraft.filter((ac) =>
    [ac.tail_number, ac.model, ac.manufacturer, ac.aircraft_type].some((v) => v?.toLowerCase().includes(searchQuery.toLowerCase()))
  );
  const filteredOperators = operators.filter((op) =>
    [op.name, op.contact_email, op.country].some((v) => v?.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  const aircraftPages = usePagination(filteredAircraft, { resetKey: searchQuery });
  const operatorPages = usePagination(filteredOperators, { resetKey: searchQuery });

  const openAddAircraft = () => { setEditAircraft(null); setAircraftDialogOpen(true); };
  const openEditAircraft = (ac: AircraftRow) => { setEditAircraft(ac); setAircraftDialogOpen(true); };
  const openAddOperator = () => { setEditOperator(null); setOperatorDialogOpen(true); };
  const openEditOperator = (op: OperatorRow) => { setEditOperator(op); setOperatorDialogOpen(true); };

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl md:text-3xl font-bold text-foreground">Aircraft & Operators</h1>
            <p className="text-sm md:text-base text-muted-foreground mt-1">
              Manage your fleet and operator partnerships
            </p>
          </div>
        </div>

        <Tabs defaultValue="aircraft" className="space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <TabsList className="bg-secondary w-full md:w-auto overflow-x-auto">
              <TabsTrigger value="aircraft" className="gap-2">
                <Plane className="h-4 w-4" />
                Aircraft
              </TabsTrigger>
              <TabsTrigger value="operators" className="gap-2">
                <Building2 className="h-4 w-4" />
                Operators
              </TabsTrigger>
            </TabsList>
            <div className="flex gap-2 md:gap-3">
              <div className="relative flex-1 md:w-64">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-10"
                />
              </div>
            </div>
          </div>

          <TabsContent value="aircraft" className="mt-0 space-y-4">
            {!aircraftLoading && aircraft.length > 0 && (
              <AvailabilityOverview
                aircraft={aircraft}
                operatorName={operatorName}
                canUpdate={canUpdateAvailability}
                onUpdate={(ac) => setUpdateAircraftId(ac.id)}
              />
            )}
            <div className="flex justify-end">
              <Button onClick={openAddAircraft} className="bg-accent hover:bg-accent/90 text-accent-foreground gap-2">
                <Plus className="h-5 w-5" />
                Add Aircraft
              </Button>
            </div>

            {aircraftLoading ? (
              <div className="text-center py-12 text-muted-foreground">Loading fleet...</div>
            ) : filteredAircraft.length === 0 ? (
              <div className="text-center py-12 text-muted-foreground">
                {aircraft.length === 0 ? 'No aircraft on file yet — add your first one.' : 'No aircraft match your search.'}
              </div>
            ) : (
              <div ref={aircraftPages.topRef} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 scroll-mt-20">
                {aircraftPages.paging.visible.map((ac) => {
                  const operator = ac.operator_id ? operatorById.get(ac.operator_id) : undefined;
                  return (
                    <div
                      key={ac.id}
                      className="bg-card rounded-xl border border-border p-5 hover:shadow-lg transition-all duration-300 hover:border-primary/20"
                    >
                      <div className="flex items-start justify-between mb-4">
                        <div>
                          <div className="flex items-center gap-2 mb-1">
                            <span className="font-mono text-xs text-muted-foreground">{ac.tail_number}</span>
                            <Badge variant="outline" className="text-xs">{ac.aircraft_type}</Badge>
                          </div>
                          <h3 className="font-display font-semibold text-lg text-foreground">
                            {ac.model || 'Unnamed model'}
                          </h3>
                        </div>
                        <div className="h-12 w-12 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                          {ac.images?.[0] ? (
                            <img src={ac.images[0]} alt={ac.tail_number} className="h-full w-full object-cover rounded-xl" />
                          ) : (
                            <Plane className="h-6 w-6 text-primary" />
                          )}
                        </div>
                      </div>

                      <div className="space-y-3 text-sm">
                        {ac.base_airport && (
                          <div className="flex items-center gap-2 text-muted-foreground">
                            <MapPin className="h-4 w-4" />
                            <span>Base: <span className="text-foreground font-medium">{ac.base_airport}</span></span>
                          </div>
                        )}
                        {ac.seating_capacity != null && (
                          <div className="flex items-center gap-2 text-muted-foreground">
                            <Users className="h-4 w-4" />
                            <span>Capacity: <span className="text-foreground font-medium">{ac.seating_capacity} passengers</span></span>
                          </div>
                        )}
                        {operator && (
                          <div className="flex items-center gap-2 text-muted-foreground">
                            <Building2 className="h-4 w-4" />
                            <span>Operator: <span className="text-foreground font-medium">{operator.name}</span></span>
                          </div>
                        )}
                        <div className="flex items-center gap-2 text-muted-foreground">
                          <Wifi className="h-4 w-4" />
                          <span>{ac.amenities?.includes('wifi') ? 'Wi-Fi onboard' : 'No Wi-Fi'}</span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 mt-4 pt-4 border-t border-border">
                        <AvailabilityBadge status={ac.availability_status} availableAgainAt={ac.available_again_at} showReturn />
                        <div className="flex gap-1 shrink-0">
                          {canUpdateAvailability && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-11 w-11"
                              aria-label={`Update availability for ${ac.tail_number}`}
                              title="Update Availability"
                              onClick={() => setUpdateAircraftId(ac.id)}
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                            </Button>
                          )}
                          <Button variant="ghost" size="sm" onClick={() => setViewAircraft(ac)}>View Details</Button>
                          <Button variant="ghost" size="icon" className="h-11 w-11" onClick={() => openEditAircraft(ac)}>
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            <ListPagination paging={aircraftPages.paging} onPageChange={aircraftPages.goToPage} />
          </TabsContent>

          <TabsContent value="operators" className="mt-0 space-y-4">
            <div className="flex justify-end">
              <Button onClick={openAddOperator} className="bg-accent hover:bg-accent/90 text-accent-foreground gap-2">
                <Plus className="h-5 w-5" />
                Add Operator
              </Button>
            </div>

            <div ref={operatorPages.topRef} className="bg-card rounded-xl border border-border overflow-hidden overflow-x-auto scroll-mt-20">
              {operatorsLoading ? (
                <div className="text-center py-12 text-muted-foreground">Loading operators...</div>
              ) : filteredOperators.length === 0 ? (
                <div className="text-center py-12 text-muted-foreground">
                  {operators.length === 0 ? 'No operators on file yet — add your first one.' : 'No operators match your search.'}
                </div>
              ) : (
                <table className="mobile-cards w-full">
                  <thead>
                    <tr className="border-b border-border bg-secondary/50">
                      <th className="px-6 py-4 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Operator</th>
                      <th className="px-6 py-4 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Contact</th>
                      <th className="px-6 py-4 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Aircraft</th>
                      <th className="px-6 py-4 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Status</th>
                      <th className="px-6 py-4 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {operatorPages.paging.visible.map((operator) => (
                      <tr key={operator.id} className="hover:bg-secondary/30 transition-colors">
                        <td data-label="Operator" className="px-6 py-4">
                          <div className="flex items-center gap-3">
                            <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                              <Building2 className="h-5 w-5 text-primary" />
                            </div>
                            <span className="font-semibold text-foreground">{operator.name}</span>
                          </div>
                        </td>
                        <td data-label="Contact" className="px-6 py-4">
                          <div className="space-y-1">
                            {operator.contact_email && (
                              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                                <Mail className="h-3 w-3" />
                                {operator.contact_email}
                              </span>
                            )}
                            {operator.contact_phone && (
                              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                                <Phone className="h-3 w-3" />
                                {operator.contact_phone}
                              </span>
                            )}
                          </div>
                        </td>
                        <td data-label="Aircraft" className="px-6 py-4">
                          <span className="text-lg font-bold text-foreground">{aircraftCountByOperator.get(operator.id) || 0}</span>
                          <span className="text-sm text-muted-foreground ml-1">aircraft</span>
                        </td>
                        <td data-label="Status" className="px-6 py-4">
                          <Badge variant="secondary" className={`border-0 ${OPERATOR_STATUS_BADGE[operator.status || 'active']}`}>
                            {operator.status === 'inactive' ? 'Inactive' : 'Active Partner'}
                          </Badge>
                        </td>
                        <td data-label="Actions" className="px-6 py-4 text-right">
                          <Button variant="ghost" size="icon" className="h-11 w-11" onClick={() => openEditOperator(operator)}>
                            <Pencil className="h-4 w-4" />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <ListPagination paging={operatorPages.paging} onPageChange={operatorPages.goToPage} />
          </TabsContent>
        </Tabs>

        {/* Aircraft Detail Dialog */}
        <Dialog open={!!detailAircraft} onOpenChange={(open) => !open && setViewAircraft(null)}>
          <DialogContent className="w-[95vw] max-w-[1400px] max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Plane className="h-5 w-5 text-primary" />
                {detailAircraft?.model || detailAircraft?.tail_number}
              </DialogTitle>
            </DialogHeader>
            {detailAircraft && (
              <div className="space-y-4">
                <div className="rounded-lg border border-border p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <p className="text-sm text-muted-foreground">Availability</p>
                      <AvailabilityBadge status={detailAircraft.availability_status} availableAgainAt={detailAircraft.available_again_at} showReturn />
                    </div>
                    {canUpdateAvailability && (
                      <Button size="sm" className="gap-2" onClick={() => setUpdateAircraftId(detailAircraft.id)}>
                        <RefreshCw className="h-4 w-4" />
                        Update Availability
                      </Button>
                    )}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2 text-sm">
                    {detailAircraft.availability_reason && (
                      <div>
                        <p className="text-muted-foreground">Reason</p>
                        <p className="font-medium">{detailAircraft.availability_reason}</p>
                      </div>
                    )}
                    <div>
                      <p className="text-muted-foreground">Last updated</p>
                      <p className="font-medium">
                        {detailAircraft.availability_updated_at
                          ? `${formatAppDateTime(detailAircraft.availability_updated_at)}${detailAircraft.availability_updated_by_name ? ` · ${detailAircraft.availability_updated_by_name}` : ''}`
                          : 'Never updated'}
                      </p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Responsible Representative</p>
                      <p className="font-medium">{detailAircraft.responsible_rep_name || 'Not assigned'}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Operations Updater</p>
                      <p className="font-medium">{detailAircraft.ops_updater_name || 'Not assigned'}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Reminders</p>
                      <p className="font-medium">
                        {REMINDER_FREQUENCY_LABEL[(detailAircraft.reminder_frequency as ReminderFrequency) || 'off'] ?? 'Off'}
                        {detailAircraft.reminder_frequency !== 'off' &&
                          ` · ${[detailAircraft.reminder_in_app && 'In-app', detailAircraft.reminder_email && 'Email'].filter(Boolean).join(' + ')}`}
                      </p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Next follow-up</p>
                      <p className="font-medium">{detailAircraft.next_reminder_at ? formatAppDateTime(detailAircraft.next_reminder_at) : '—'}</p>
                    </div>
                    {detailAircraft.availability_notes && (
                      <div className="sm:col-span-2">
                        <p className="text-muted-foreground">Availability notes</p>
                        <p>{detailAircraft.availability_notes}</p>
                      </div>
                    )}
                  </div>
                </div>
                {detailAircraft.images && detailAircraft.images.length > 0 && (
                  <div className="flex gap-2 overflow-x-auto touch-pan-x overscroll-x-contain" style={{ WebkitOverflowScrolling: 'touch' }}>
                    {detailAircraft.images.map((url) => (
                      <button
                        key={url}
                        type="button"
                        onClick={() => setLightboxImage(url)}
                        className="shrink-0 cursor-zoom-in touch-manipulation"
                      >
                        <img src={url} alt={detailAircraft.tail_number} className="h-72 w-[26rem] object-cover rounded-md border border-border hover:opacity-90 transition-opacity" />
                      </button>
                    ))}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="text-sm text-muted-foreground">Tail Number</p>
                    <p className="font-mono font-medium">{detailAircraft.tail_number}</p>
                  </div>
                  <div>
                    <p className="text-sm text-muted-foreground">Type</p>
                    <p className="font-medium">{detailAircraft.aircraft_type}</p>
                  </div>
                  {detailAircraft.base_airport && (
                    <div>
                      <p className="text-sm text-muted-foreground">Base Airport</p>
                      <p className="font-medium">{detailAircraft.base_airport}</p>
                    </div>
                  )}
                  {detailAircraft.seating_capacity != null && (
                    <div>
                      <p className="text-sm text-muted-foreground">Capacity</p>
                      <p className="font-medium">{detailAircraft.seating_capacity} passengers</p>
                    </div>
                  )}
                  {detailAircraft.cruise_speed_kts != null && (
                    <div>
                      <p className="text-sm text-muted-foreground">Cruise Speed</p>
                      <p className="font-medium">{detailAircraft.cruise_speed_kts} kts</p>
                    </div>
                  )}
                  {detailAircraft.max_range_nm != null && (
                    <div>
                      <p className="text-sm text-muted-foreground">Max Range</p>
                      <p className="font-medium">{detailAircraft.max_range_nm} nm</p>
                    </div>
                  )}
                  <div>
                    <p className="text-sm text-muted-foreground">Internet / Wi-Fi</p>
                    <p className="font-medium">{detailAircraft.amenities?.includes('wifi') ? 'Onboard' : 'Not available'}</p>
                  </div>
                  {detailAircraft.hourly_rate != null && (
                    <div>
                      <p className="text-sm text-muted-foreground">Hourly Rate</p>
                      <p className="font-medium">${detailAircraft.hourly_rate.toLocaleString()}</p>
                    </div>
                  )}
                </div>
                {detailAircraft.notes && (
                  <div className="pt-2 border-t">
                    <p className="text-sm text-muted-foreground mb-1">Notes</p>
                    <p className="text-sm">{detailAircraft.notes}</p>
                  </div>
                )}
                {detailAircraft.operator_id && operatorById.get(detailAircraft.operator_id) && (
                  <div className="pt-4 border-t">
                    <p className="text-sm text-muted-foreground mb-2">Operator</p>
                    <div className="flex items-center gap-3">
                      <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center">
                        <Building2 className="h-5 w-5 text-primary" />
                      </div>
                      <div>
                        <p className="font-medium">{operatorById.get(detailAircraft.operator_id)!.name}</p>
                        {operatorById.get(detailAircraft.operator_id)!.contact_email && (
                          <p className="text-sm text-muted-foreground">{operatorById.get(detailAircraft.operator_id)!.contact_email}</p>
                        )}
                      </div>
                    </div>
                    {operatorById.get(detailAircraft.operator_id)!.notes && (
                      <div className="mt-3 rounded-md bg-muted/40 p-3">
                        <p className="text-xs text-muted-foreground mb-1">Notes on this operator</p>
                        <p className="text-sm">{operatorById.get(detailAircraft.operator_id)!.notes}</p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </DialogContent>
        </Dialog>

        <Dialog open={!!lightboxImage} onOpenChange={(open) => !open && setLightboxImage(null)}>
          <DialogContent className="max-w-4xl p-2 bg-transparent border-none shadow-none [&>button]:bg-background [&>button]:rounded-full [&>button]:p-1">
            <DialogHeader className="sr-only">
              <DialogTitle>Aircraft photo</DialogTitle>
            </DialogHeader>
            {lightboxImage && (
              <img src={lightboxImage} alt="Aircraft" className="w-full max-h-[85vh] object-contain rounded-lg" />
            )}
          </DialogContent>
        </Dialog>

        <UpdateAvailabilityDialog
          aircraft={updateAircraft}
          operatorName={updateAircraft ? operatorName(updateAircraft.operator_id) : null}
          open={!!updateAircraft}
          onOpenChange={(open) => !open && setUpdateAircraftId(null)}
        />
        <AddEditAircraftDialog aircraft={editAircraft} open={aircraftDialogOpen} onOpenChange={setAircraftDialogOpen} />
        <AddEditOperatorDialog operator={editOperator} open={operatorDialogOpen} onOpenChange={setOperatorDialogOpen} />
      </div>
    </DashboardLayout>
  );
}
