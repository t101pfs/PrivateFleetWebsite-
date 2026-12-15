import { useState, useEffect, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Loader2, Plus, X, Building2, ChevronsUpDown, Check, ChevronLeft, ChevronRight, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { friendlyError } from '@/lib/friendlyError';
import { normalizeAircraftYear, type CreateOptionInput } from '@/hooks/useFlightOptions';
import { MentionField } from '@/components/mentions/MentionField';
import { AirportAutocomplete } from '@/components/flights/AirportAutocomplete';
import { AIRCRAFT_CATEGORIES, AIRCRAFT_MANUFACTURERS, AIRCRAFT_MODELS_BY_MANUFACTURER } from './aircraftCatalog';
import { estimateFlightTime } from '@/lib/flightTime';
import { AircraftImageGallery, type GalleryImage } from './AircraftImageGallery';
import { AvailabilityBadge } from '@/components/aircraft/AvailabilityBadge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { AVAILABILITY_META, formatAppDateTime, isConfirmedAvailable, normalizeAvailability } from '@/lib/aircraftAvailability';

interface OptionDraftFields {
  tailNumber: string;
  category: string;
  manufacturer: string;
  customManufacturer: string;
  model: string;
  customModel: string;
  yearOfMake: string;
  yearOfRefurbishment: string;
  pax: string;
  bedroomCount: string;
  range: string;
  baseAirport: string;
  isFloatingBase: boolean;
  availableTimes: string[];
  useRequestedTime: boolean;
  basePrice: string;
  priceItems: { label: string; amount: string }[];
  operatorId: string;
  operatorVatIncluded: boolean;
  operatorVatPct: string;
  aircraftRegistration: string;
  baggageCapacity: string;
  currency: string;
  availabilityStatus: string;
  aircraftNotes: string;
  quoteNote: string;
  step?: 1 | 2 | 3;
}

interface AddFlightOptionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (data: CreateOptionInput) => void;
  flightId: string;
  isPending: boolean;
  flightRoute?: {
    from: string;
    to: string;
    departureTime: string;
  };
}

export function AddFlightOptionDialog({
  open,
  onOpenChange,
  onSubmit,
  flightId,
  isPending,
  flightRoute,
}: AddFlightOptionDialogProps) {
  const queryClient = useQueryClient();

  // Aircraft fields
  const [tailNumber, setTailNumber] = useState('');
  const [category, setCategory] = useState('');
  const [manufacturer, setManufacturer] = useState('');
  const [customManufacturer, setCustomManufacturer] = useState('');
  const [model, setModel] = useState('');
  const [customModel, setCustomModel] = useState('');
  const [yearOfMake, setYearOfMake] = useState('');
  const [yearOfRefurbishment, setYearOfRefurbishment] = useState('');
  const [pax, setPax] = useState('');
  const [bedroomCount, setBedroomCount] = useState('');
  const [range, setRange] = useState('');
  const [baseAirport, setBaseAirport] = useState('');
  const [isFloatingBase, setIsFloatingBase] = useState(false);

  // Option fields
  const [availableTimes, setAvailableTimes] = useState<string[]>(['']);
  const [useRequestedTime, setUseRequestedTime] = useState(false);
  const [basePrice, setBasePrice] = useState('');
  const [priceItems, setPriceItems] = useState<{label: string; amount: string}[]>([]);
  const [operatorId, setOperatorId] = useState('');

  // Operator cost: the operator's own quote, VAT-normalized. Setting a
  // price for the client (margin, tax, fees) is a separate Admin step -
  // not part of this dialog at all.
  const [operatorVatIncluded, setOperatorVatIncluded] = useState(true);
  const [operatorVatPct, setOperatorVatPct] = useState('15');

  // Extended fields (Phase 1)
  const [aircraftRegistration, setAircraftRegistration] = useState('');
  const [baggageCapacity, setBaggageCapacity] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [availabilityStatus, setAvailabilityStatus] = useState('available');
  const [aircraftNotes, setAircraftNotes] = useState('');
  const [quoteNote, setQuoteNote] = useState('');
  const [isDraft, setIsDraft] = useState(false);
  const [supportingDocFile, setSupportingDocFile] = useState<File | null>(null);
  
  // New operator form
  const [showNewOperator, setShowNewOperator] = useState(false);
  const [newOperatorName, setNewOperatorName] = useState('');
  const [newOperatorEmail, setNewOperatorEmail] = useState('');
  const [newOperatorPhone, setNewOperatorPhone] = useState('');
  const [newOperatorCountry, setNewOperatorCountry] = useState('');
  
  // Image uploads — one combined gallery (interior/floor plan)
  const [galleryImages, setGalleryImages] = useState<GalleryImage[]>([]);
  const [isUploadingImages, setIsUploadingImages] = useState(false);
  const [existingAircraftOpen, setExistingAircraftOpen] = useState(false);
  const [pickedAircraftId, setPickedAircraftId] = useState<string | null>(null);

  // Split into steps so this long form doesn't feel like one giant
  // scrolling page, especially on a phone - each step gates on just its
  // own fields; handleSubmit's own checks below are the real source of
  // truth and still run regardless.
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Everything typed in gets auto-saved as a local draft (one per flight) and
  // restored next time this dialog opens for the same flight - Ops no longer
  // loses a half-filled form to a stray click or an accidental dialog close.
  // Image files themselves aren't persisted this way (they can't survive
  // localStorage sensibly) - only the text/selection fields below.
  const draftKey = `pfs-option-draft-${flightId}`;

  // Resumes on the step a draft was left on instead of always snapping back
  // to Step 1 - reads localStorage fresh on every open (not just on mount)
  // so this also picks up whatever the restore-on-mount effect below just
  // set. No stored draft (a fresh add, or right after a submit already
  // cleared it) falls back to Step 1 as before.
  useEffect(() => {
    if (!open) return;
    try {
      const raw = localStorage.getItem(draftKey);
      const draft = raw ? (JSON.parse(raw) as Partial<OptionDraftFields>) : null;
      setStep(draft?.step ?? 1);
    } catch {
      setStep(1);
    }
  }, [open, draftKey]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(draftKey);
      if (!raw) return;
      const draft = JSON.parse(raw) as Partial<OptionDraftFields>;
      if (draft.tailNumber !== undefined) setTailNumber(draft.tailNumber);
      if (draft.category !== undefined) setCategory(draft.category);
      if (draft.manufacturer !== undefined) setManufacturer(draft.manufacturer);
      if (draft.customManufacturer !== undefined) setCustomManufacturer(draft.customManufacturer);
      if (draft.model !== undefined) setModel(draft.model);
      if (draft.customModel !== undefined) setCustomModel(draft.customModel);
      if (draft.yearOfMake !== undefined) setYearOfMake(draft.yearOfMake);
      if (draft.yearOfRefurbishment !== undefined) setYearOfRefurbishment(draft.yearOfRefurbishment);
      if (draft.pax !== undefined) setPax(draft.pax);
      if (draft.bedroomCount !== undefined) setBedroomCount(draft.bedroomCount);
      if (draft.range !== undefined) setRange(draft.range);
      if (draft.baseAirport !== undefined) setBaseAirport(draft.baseAirport);
      if (draft.isFloatingBase !== undefined) setIsFloatingBase(draft.isFloatingBase);
      if (draft.availableTimes !== undefined) setAvailableTimes(draft.availableTimes);
      if (draft.useRequestedTime !== undefined) setUseRequestedTime(draft.useRequestedTime);
      if (draft.basePrice !== undefined) setBasePrice(draft.basePrice);
      if (draft.priceItems !== undefined) setPriceItems(draft.priceItems);
      if (draft.operatorId !== undefined) setOperatorId(draft.operatorId);
      if (draft.operatorVatIncluded !== undefined) setOperatorVatIncluded(draft.operatorVatIncluded);
      if (draft.operatorVatPct !== undefined) setOperatorVatPct(draft.operatorVatPct);
      if (draft.aircraftRegistration !== undefined) setAircraftRegistration(draft.aircraftRegistration);
      if (draft.baggageCapacity !== undefined) setBaggageCapacity(draft.baggageCapacity);
      if (draft.currency !== undefined) setCurrency(draft.currency);
      if (draft.availabilityStatus !== undefined) setAvailabilityStatus(draft.availabilityStatus);
      if (draft.aircraftNotes !== undefined) setAircraftNotes(draft.aircraftNotes);
      if (draft.quoteNote !== undefined) setQuoteNote(draft.quoteNote);
    } catch {
      // corrupted/unreadable draft - just start from a blank form
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const timeout = setTimeout(() => {
      const draft: OptionDraftFields = {
        tailNumber, category, manufacturer, customManufacturer, model, customModel,
        yearOfMake, yearOfRefurbishment, pax, bedroomCount, range, baseAirport, isFloatingBase,
        availableTimes, useRequestedTime, basePrice, priceItems, operatorId,
        operatorVatIncluded, operatorVatPct, aircraftRegistration, baggageCapacity,
        currency, availabilityStatus, aircraftNotes, quoteNote, step,
      };
      try {
        localStorage.setItem(draftKey, JSON.stringify(draft));
      } catch {
        // storage full/unavailable - the form still holds its own state fine either way
      }
    }, 400);
    return () => clearTimeout(timeout);
  }, [
    draftKey, tailNumber, category, manufacturer, customManufacturer, model, customModel,
    yearOfMake, yearOfRefurbishment, pax, bedroomCount, range, baseAirport, isFloatingBase,
    availableTimes, useRequestedTime, basePrice, priceItems, operatorId,
    operatorVatIncluded, operatorVatPct, aircraftRegistration, baggageCapacity,
    currency, availabilityStatus, aircraftNotes, quoteNote, step,
  ]);

  const resolvedManufacturer = manufacturer === 'Other' ? customManufacturer : manufacturer;
  const modelOptions = AIRCRAFT_MODELS_BY_MANUFACTURER[manufacturer] || [];
  const resolvedModel = modelOptions.length > 0 && model === 'Other' ? customModel : model;

  // Flight time is worked out from the route (and the aircraft's category) - never typed in
  const autoTime = useMemo(
    () => (flightRoute ? estimateFlightTime(flightRoute.from, flightRoute.to, category) : null),
    [flightRoute, category]
  );

  // Live preview: net operator cost -> VAT-normalized operator cost. Mirrors
  // exactly what gets saved as base_price on submit.
  const pricingPreview = useMemo(() => {
    const netItemsSum = priceItems.reduce((sum, item) => sum + (parseFloat(item.amount) || 0), 0);
    const operatorCostNet = (parseFloat(basePrice) || 0) + netItemsSum;
    const operatorCost = operatorVatIncluded ? operatorCostNet : operatorCostNet * (1 + (parseFloat(operatorVatPct) || 0) / 100);
    return { operatorCostNet, operatorCost };
  }, [basePrice, priceItems, operatorVatIncluded, operatorVatPct]);

  // Fetch mention candidates
  const { data: profiles = [] } = useQuery({
    queryKey: ['profiles-owners'],
    queryFn: async () => {
      const { data, error } = await supabase.from('profiles').select('user_id, full_name, email').order('full_name');
      if (error) throw error;
      return data;
    },
    enabled: open,
  });

  // Fetch operators
  const { data: operators = [], refetch: refetchOperators } = useQuery({
    queryKey: ['operators-list'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('operators')
        .select('id, name')
        .eq('status', 'active')
        .order('name');
      if (error) throw error;
      return data;
    },
  });

  // Every plane already registered against an operator - lets Ops reuse one
  // (tail number, specs, photos, operator) instead of re-typing and
  // re-uploading everything each time the same physical aircraft comes up
  // on a different flight.
  const { data: existingAircraft = [] } = useQuery({
    queryKey: ['aircraft-for-assignment'],
    queryFn: async () => {
      const base = 'id, tail_number, manufacturer, model, seating_capacity, base_airport, operator_id, images, category, layout_image, baggage_capacity, operators(name)';
      const availability = 'availability_status, available_again_at, availability_reason, availability_updated_at';
      type Row = {
        id: string; tail_number: string; manufacturer: string | null; model: string | null;
        seating_capacity: number | null; base_airport: string | null; operator_id: string | null;
        images: string[] | null; category: string | null; layout_image: string | null;
        baggage_capacity: string | null;
        availability_status: string | null; available_again_at: string | null;
        availability_reason: string | null; availability_updated_at: string | null;
        operators: { name: string } | null;
      };
      const withAvailability = await supabase.from('aircraft').select(`${base}, ${availability}`).order('tail_number');
      if (!withAvailability.error) return withAvailability.data as unknown as Row[];
      // A database without the availability migration has no such columns.
      // Keep the picker working (shown as Availability Unknown) instead of
      // hiding it because the whole query failed.
      const { data, error } = await supabase.from('aircraft').select(base).order('tail_number');
      if (error) throw error;
      return (data as unknown as Row[]).map((ac) => ({
        ...ac,
        availability_status: null, available_again_at: null, availability_reason: null, availability_updated_at: null,
      }));
    },
    enabled: open,
  });

  // The picked aircraft, as long as the tail number still matches it (typing
  // a different tail number means it is no longer that aircraft).
  const pickedAircraft = existingAircraft.find(
    (a) => a.id === pickedAircraftId && a.tail_number.trim().toUpperCase() === tailNumber.trim().toUpperCase()
  );

  const applyExistingAircraft = (aircraftId: string) => {
    const ac = existingAircraft.find((a) => a.id === aircraftId);
    if (!ac) return;

    setPickedAircraftId(ac.id);
    setTailNumber(ac.tail_number);
    setAircraftRegistration(ac.tail_number);

    const mfr = ac.manufacturer || '';
    if ((AIRCRAFT_MANUFACTURERS as readonly string[]).includes(mfr)) {
      setManufacturer(mfr);
      setCustomManufacturer('');
      const models = AIRCRAFT_MODELS_BY_MANUFACTURER[mfr] || [];
      const mdl = ac.model || '';
      if (models.length === 0) {
        setModel(mdl);
        setCustomModel('');
      } else if (models.includes(mdl)) {
        setModel(mdl);
        setCustomModel('');
      } else {
        setModel('Other');
        setCustomModel(mdl);
      }
    } else {
      setManufacturer('Other');
      setCustomManufacturer(mfr);
      setModel(ac.model || '');
      setCustomModel('');
    }

    if (ac.seating_capacity) setPax(ac.seating_capacity.toString());
    if (ac.base_airport) {
      setBaseAirport(ac.base_airport);
      setIsFloatingBase(false);
    } else {
      setBaseAirport('');
      setIsFloatingBase(true);
    }
    if (ac.operator_id) setOperatorId(ac.operator_id);
    if (ac.category) setCategory(ac.category);
    setBaggageCapacity(ac.baggage_capacity || '');
    setGalleryImages((ac.images || []).map((url) => ({
      id: crypto.randomUUID(),
      type: url === ac.layout_image ? ('floorplan' as const) : ('interior' as const),
      url,
    })));

    toast.success(
      ac.category
        ? `Loaded ${ac.tail_number} with its saved category and floor plan`
        : `Loaded ${ac.tail_number} - just confirm the category and tag one photo as Floor Plan`
    );
  };

  // Create operator mutation
  const createOperator = useMutation({
    mutationFn: async (data: {
      name: string;
      contact_email?: string;
      contact_phone?: string;
      country?: string;
    }) => {
      const { data: operator, error } = await supabase
        .from('operators')
        .insert([{ ...data, status: 'active' }])
        .select()
        .single();
      if (error) throw error;
      return operator;
    },
    onSuccess: (operator) => {
      queryClient.invalidateQueries({ queryKey: ['operators-list'] });
      setOperatorId(operator.id);
      setShowNewOperator(false);
      setNewOperatorName('');
      setNewOperatorEmail('');
      setNewOperatorPhone('');
      setNewOperatorCountry('');
      toast.success(`Operator "${operator.name}" created`);
    },
    onError: (error) => {
      toast.error(friendlyError(error, 'Failed to create operator'));
    },
  });

  // Create aircraft mutation
  const createAircraft = useMutation({
    mutationFn: async (data: {
      tail_number: string;
      aircraft_type: string;
      manufacturer?: string;
      model?: string;
      seating_capacity?: number;
      base_airport?: string;
      operator_id?: string;
      images?: string[];
      category?: string;
      layout_image?: string;
      baggage_capacity?: string;
    }) => {
      // Tail number is unique across the whole fleet — the same real aircraft
      // is often offered on more than one flight over time, so reuse (update)
      // its existing record instead of always inserting a new one, which
      // would otherwise fail every time that tail number comes up again.
      const { data: aircraft, error } = await supabase
        .from('aircraft')
        // No status here: reusing an aircraft for an option must not change
        // its tracked availability (the database derives the legacy status).
        .upsert([data], { onConflict: 'tail_number' })
        .select()
        .single();
      if (error) throw error;
      return aircraft;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['aircraft-for-assignment'] });
      queryClient.invalidateQueries({ queryKey: ['aircraft'] });
    },
  });

  const uploadFiles = async (files: File[], prefix: string): Promise<string[]> => {
    const urls: string[] = [];
    for (const file of files) {
      const fileExt = file.name.split('.').pop();
      const fileName = `${prefix}_${Date.now()}_${Math.random().toString(36).substring(7)}.${fileExt}`;
      const { error } = await supabase.storage.from('aircraft-images').upload(fileName, file);
      if (error) throw error;
      const { data: { publicUrl } } = supabase.storage.from('aircraft-images').getPublicUrl(fileName);
      urls.push(publicUrl);
    }
    return urls;
  };

  const uploadSupportingDoc = async (): Promise<string | null> => {
    if (!supportingDocFile) return null;
    const filePath = `${flightId}/options/${crypto.randomUUID()}_${supportingDocFile.name}`;
    const { error } = await supabase.storage.from('flight-documents').upload(filePath, supportingDocFile);
    if (error) throw error;
    return filePath;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (galleryImages.length < 3) {
      toast.error('Please add at least 3 aircraft images');
      return;
    }

    if (!galleryImages.some((img) => img.type === 'floorplan')) {
      toast.error('Tag one image as Floor Plan');
      return;
    }

    if (!category) {
      toast.error('Category is required');
      return;
    }

    if (!resolvedManufacturer || !resolvedModel) {
      toast.error('Manufacturer and Model are required');
      return;
    }

    if (!isFloatingBase && !baseAirport) {
      toast.error('Base Airport is required (or mark it as a floating base)');
      return;
    }

    if (!baggageCapacity) {
      toast.error('Baggage Capacity is required');
      return;
    }

    if (!pax) {
      toast.error('Passengers is required');
      return;
    }

    try {
      setIsUploadingImages(true);
      const prefix = tailNumber.replace(/[^a-zA-Z0-9]/g, '_') || 'aircraft';
      // Images loaded from an existing aircraft already have a `url` and no
      // `file` - only the freshly picked ones need uploading. Re-running them
      // all through uploadFiles (passing `undefined` for the already-hosted
      // ones) is what threw "Failed to create aircraft option" here.
      const filesToUpload = galleryImages.filter((img): img is typeof img & { file: File } => !!img.file);
      const uploadedUrls = await uploadFiles(filesToUpload.map((img) => img.file), prefix);
      let uploadIndex = 0;
      const taggedImages = galleryImages.map((img) => ({
        url: img.file ? uploadedUrls[uploadIndex++] : img.url!,
        type: img.type,
      }));
      const interiorUrls = taggedImages.filter((img) => img.type === 'interior').map((img) => img.url);
      const layoutUrls = taggedImages.filter((img) => img.type === 'floorplan').map((img) => img.url);
      const supportingDocPath = await uploadSupportingDoc();
      setIsUploadingImages(false);

      const aircraftType = `${resolvedManufacturer} ${resolvedModel}`.trim();

      // Normalized (trimmed + uppercased) so the same real aircraft always
      // matches its existing row on tail number, regardless of the case or
      // stray spaces someone types it in with - otherwise "HZ-ABC" and
      // "hz-abc" look like two different planes and get saved twice.
      const normalizedTailNumber = tailNumber.trim().toUpperCase();

      await createAircraft.mutateAsync({
        tail_number: normalizedTailNumber,
        aircraft_type: aircraftType,
        manufacturer: resolvedManufacturer,
        model: resolvedModel,
        seating_capacity: pax ? parseInt(pax) : undefined,
        base_airport: isFloatingBase ? undefined : baseAirport,
        operator_id: operatorId || undefined,
        images: taggedImages.map((img) => img.url),
        category: category || undefined,
        layout_image: layoutUrls[0] || undefined,
        baggage_capacity: baggageCapacity || undefined,
      });

      let times = availableTimes.filter(t => t.trim());
      if (useRequestedTime && flightRoute?.departureTime) {
        times = [`As per request (${flightRoute.departureTime})`];
      }

      const parsedItems = priceItems
        .filter(item => item.label.trim() && item.amount.trim())
        .map(item => ({ label: item.label.trim(), amount: parseFloat(item.amount) }));
      // Same VAT normalization as the live preview, recomputed here off the
      // filtered line items so what's saved matches what's actually valid.
      const operatorCostNet = (parseFloat(basePrice) || 0) + parsedItems.reduce((sum, item) => sum + item.amount, 0);
      const operatorVatPctNum = parseFloat(operatorVatPct) || 0;
      const operatorCost = operatorVatIncluded ? operatorCostNet : operatorCostNet * (1 + operatorVatPctNum / 100);

      const optionData: CreateOptionInput = {
        flight_id: flightId,
        aircraft_type: aircraftType,
        aircraft_specs: {
          manufacturer: resolvedManufacturer,
          model: resolvedModel,
          category,
          year_of_make: normalizeAircraftYear(yearOfMake),
          year_of_refurbishment: normalizeAircraftYear(yearOfRefurbishment),
          pax: pax ? parseInt(pax) : undefined,
          bedroom_count: bedroomCount ? parseInt(bedroomCount) : undefined,
          range,
          price_items: parsedItems.length > 0 ? parsedItems : undefined,
        },
        available_times: times,
        estimated_duration: autoTime?.label,
        base_price: operatorCost,
        operator_cost_net: operatorCostNet,
        operator_cost_vat_included: operatorVatIncluded,
        operator_vat_percent: operatorVatPctNum || undefined,
        operator_id: operatorId || undefined,
        aircraft_registration: aircraftRegistration || tailNumber,
        baggage_capacity: baggageCapacity || undefined,
        currency,
        availability_status: availabilityStatus,
        interior_images: interiorUrls.length > 0 ? interiorUrls : undefined,
        layout_image: layoutUrls[0] || undefined,
        aircraft_notes: aircraftNotes || undefined,
        quote_note: quoteNote || undefined,
        is_draft: isDraft,
        supporting_document_path: supportingDocPath || undefined,
        supporting_document_name: supportingDocPath ? supportingDocFile?.name : undefined,
      };

      onSubmit(optionData);
      toast.success(isDraft ? `Draft saved for ${tailNumber}` : `Aircraft ${tailNumber} published to Sales`);
      localStorage.removeItem(draftKey);
      resetForm();
    } catch (error) {
      setIsUploadingImages(false);
      console.error('Error creating aircraft option:', error);
      toast.error('Failed to create aircraft option');
    }
  };

  const resetForm = () => {
    setPickedAircraftId(null);
    setTailNumber('');
    setCategory('');
    setManufacturer('');
    setCustomManufacturer('');
    setModel('');
    setCustomModel('');
    setYearOfMake('');
    setYearOfRefurbishment('');
    setPax('');
    setBedroomCount('');
    setRange('');
    setBaseAirport('');
    setIsFloatingBase(false);
    setAvailableTimes(['']);
    setUseRequestedTime(false);
    setBasePrice('');
    setPriceItems([]);
    setOperatorVatIncluded(true);
    setOperatorVatPct('15');
    setOperatorId('');
    setShowNewOperator(false);
    setNewOperatorName('');
    setNewOperatorEmail('');
    setNewOperatorPhone('');
    setNewOperatorCountry('');
    setGalleryImages([]);
    setAircraftRegistration('');
    setBaggageCapacity('');
    setCurrency('SAR');
    setAvailabilityStatus('available');
    setAircraftNotes('');
    setIsDraft(false);
    setSupportingDocFile(null);
  };

  const addTimeSlot = () => {
    setAvailableTimes([...availableTimes, '']);
  };

  const removeTimeSlot = (index: number) => {
    setAvailableTimes(availableTimes.filter((_, i) => i !== index));
  };

  const updateTimeSlot = (index: number, value: string) => {
    const updated = [...availableTimes];
    updated[index] = value;
    setAvailableTimes(updated);
  };

  const handleCreateOperator = () => {
    if (!newOperatorName.trim()) {
      toast.error('Operator name is required');
      return;
    }
    createOperator.mutate({
      name: newOperatorName.trim(),
      contact_email: newOperatorEmail.trim() || undefined,
      contact_phone: newOperatorPhone.trim() || undefined,
      country: newOperatorCountry.trim() || undefined,
    });
  };

  const isFormValid = tailNumber && category && resolvedManufacturer && resolvedModel && basePrice && baggageCapacity && pax
    && (isFloatingBase || baseAirport)
    && galleryImages.length >= 3 && galleryImages.some((img) => img.type === 'floorplan');
  const isSubmitting = isPending || createAircraft.isPending || isUploadingImages;

  const STEPS = [
    { num: 1 as const, label: 'Aircraft Details' },
    { num: 2 as const, label: 'Pricing' },
    { num: 3 as const, label: 'Photos & Details' },
  ];

  function validateStep(n: 1 | 2): string | null {
    if (n === 1) {
      if (!tailNumber.trim()) return 'Tail Number is required';
      if (!category) return 'Category is required';
      if (!resolvedManufacturer || !resolvedModel) return 'Manufacturer and Model are required';
      if (!isFloatingBase && !baseAirport) return 'Base Airport is required (or mark it as a floating base)';
      if (!pax) return 'Passengers is required';
      return null;
    }
    if (!basePrice) return 'Charter Price is required';
    return null;
  }

  const goNext = () => {
    const err = step === 1 || step === 2 ? validateStep(step) : null;
    if (err) { toast.error(err); return; }
    setStep((s) => (Math.min(3, s + 1) as 1 | 2 | 3));
  };
  const goBack = () => setStep((s) => (Math.max(1, s - 1) as 1 | 2 | 3));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-2xl max-h-[90vh] overflow-y-auto"
        onInteractOutside={(e) => e.preventDefault()}
        // On a phone, the Android back gesture/button gets read by the
        // dialog as an Escape key, which closes it outright by default -
        // for a long form like this one, that's an easy way to lose
        // several minutes of work with no warning. Requiring an explicit
        // Cancel tap instead matches the same guard already in place for
        // tapping outside it.
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>Add Aircraft Option</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Stepper */}
          <div className="flex items-center">
            {STEPS.map((s, i) => (
              <div key={s.num} className="flex items-center flex-1 last:flex-none">
                <button
                  type="button"
                  onClick={() => { if (s.num <= step) setStep(s.num); }}
                  disabled={s.num > step}
                  className={cn('flex items-center gap-2 p-2 -m-2', s.num > step && 'cursor-not-allowed')}
                >
                  <span
                    className={cn(
                      'flex items-center justify-center h-7 w-7 rounded-full text-xs font-semibold shrink-0 transition-colors',
                      s.num === step ? 'bg-primary text-primary-foreground' : s.num < step ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground'
                    )}
                  >
                    {s.num < step ? <Check className="h-3.5 w-3.5" /> : s.num}
                  </span>
                  <span className={cn('text-xs font-medium hidden sm:inline', s.num === step ? 'text-foreground' : 'text-muted-foreground')}>
                    {s.label}
                  </span>
                </button>
                {i < STEPS.length - 1 && <div className={cn('h-px flex-1 mx-2', s.num < step ? 'bg-primary/40' : 'bg-border')} />}
              </div>
            ))}
          </div>

          {step === 1 && (
            <div className="space-y-4">
              {existingAircraft.length > 0 && (
                <div>
                  <Label htmlFor="existingAircraft">Already have this aircraft in the system?</Label>
                  <Popover open={existingAircraftOpen} onOpenChange={setExistingAircraftOpen}>
                    <PopoverTrigger asChild>
                      <Button
                        id="existingAircraft"
                        type="button"
                        variant="outline"
                        role="combobox"
                        aria-expanded={existingAircraftOpen}
                        className="w-full justify-between font-normal text-muted-foreground"
                      >
                        Pick one to fill in its details and photos automatically
                        <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-[--radix-popover-trigger-width] max-h-[320px] p-0" align="start">
                      <Command>
                        <CommandInput placeholder="Search by tail number, manufacturer, operator..." />
                        <CommandList>
                          <CommandEmpty>No aircraft found.</CommandEmpty>
                          <CommandGroup>
                            {existingAircraft.map((ac) => (
                              <CommandItem
                                key={ac.id}
                                value={`${ac.tail_number} ${ac.manufacturer || ''} ${ac.model || ''} ${ac.operators?.name || ''}`}
                                onSelect={() => {
                                  applyExistingAircraft(ac.id);
                                  setExistingAircraftOpen(false);
                                }}
                                className="flex items-start justify-between gap-3"
                              >
                                <span className="min-w-0">
                                  {ac.tail_number} — {[ac.manufacturer, ac.model].filter(Boolean).join(' ')}
                                  {ac.operators?.name ? ` · ${ac.operators.name}` : ''}
                                </span>
                                <AvailabilityBadge
                                  status={ac.availability_status}
                                  availableAgainAt={ac.available_again_at}
                                  showReturn
                                  className="shrink-0 text-right"
                                />
                              </CommandItem>
                            ))}
                          </CommandGroup>
                        </CommandList>
                      </Command>
                    </PopoverContent>
                  </Popover>
                  {pickedAircraft && !isConfirmedAvailable(pickedAircraft.availability_status) && (
                    <Alert variant="destructive" className="mt-2">
                      <AlertTriangle className="h-4 w-4" />
                      <AlertTitle>
                        {pickedAircraft.tail_number} is not confirmed available
                        {` (${AVAILABILITY_META[normalizeAvailability(pickedAircraft.availability_status)].label})`}
                      </AlertTitle>
                      <AlertDescription className="space-y-0.5">
                        {pickedAircraft.availability_reason && <p>Reason: {pickedAircraft.availability_reason}</p>}
                        {pickedAircraft.available_again_at && (
                          <p>Expected available again: {formatAppDateTime(pickedAircraft.available_again_at)} (not confirmed)</p>
                        )}
                        <p>
                          {pickedAircraft.availability_updated_at
                            ? `Last reported ${formatAppDateTime(pickedAircraft.availability_updated_at)}.`
                            : 'No availability update has been recorded.'}{' '}
                          Check with the operator before offering it.
                        </p>
                      </AlertDescription>
                    </Alert>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="tailNumber">Tail Number *</Label>
                  <Input
                    id="tailNumber"
                    value={tailNumber}
                    onChange={(e) => setTailNumber(e.target.value)}
                    placeholder="e.g., N123AB"
                    required
                  />
                </div>

                <div>
                  <Label htmlFor="category">Category *</Label>
                  <Select value={category} onValueChange={setCategory}>
                    <SelectTrigger id="category"><SelectValue placeholder="Select category" /></SelectTrigger>
                    <SelectContent>
                      {AIRCRAFT_CATEGORIES.map((c) => (
                        <SelectItem key={c} value={c}>{c}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <Label htmlFor="manufacturer">Manufacturer *</Label>
                  <Select
                    value={manufacturer}
                    onValueChange={(v) => { setManufacturer(v); setModel(''); setCustomModel(''); }}
                  >
                    <SelectTrigger id="manufacturer"><SelectValue placeholder="Select manufacturer" /></SelectTrigger>
                    <SelectContent>
                      {AIRCRAFT_MANUFACTURERS.map((m) => (
                        <SelectItem key={m} value={m}>{m}</SelectItem>
                      ))}
                      <SelectItem value="Other">Other…</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {manufacturer === 'Other' && (
                  <div className="sm:col-span-2">
                    <Label htmlFor="customManufacturer">Manufacturer Name *</Label>
                    <Input
                      id="customManufacturer"
                      value={customManufacturer}
                      onChange={(e) => setCustomManufacturer(e.target.value)}
                      placeholder="Enter manufacturer"
                    />
                  </div>
                )}

                <div>
                  <Label htmlFor="model">Model (Subtype) *</Label>
                  {modelOptions.length > 0 ? (
                    <Select value={model} onValueChange={setModel}>
                      <SelectTrigger id="model"><SelectValue placeholder="Select model" /></SelectTrigger>
                      <SelectContent>
                        {modelOptions.map((m) => (
                          <SelectItem key={m} value={m}>{m}</SelectItem>
                        ))}
                        <SelectItem value="Other">Other…</SelectItem>
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      id="model"
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                      placeholder="e.g., Challenger 350"
                      required
                    />
                  )}
                </div>

                {modelOptions.length > 0 && model === 'Other' && (
                  <div className="sm:col-span-2">
                    <Label htmlFor="customModel">Model Name *</Label>
                    <Input
                      id="customModel"
                      value={customModel}
                      onChange={(e) => setCustomModel(e.target.value)}
                      placeholder="Enter model"
                    />
                  </div>
                )}

                <div>
                  <Label htmlFor="yearOfMake">Year of Make</Label>
                  <Input
                    id="yearOfMake"
                    type="text"
                    value={yearOfMake}
                    onChange={(e) => setYearOfMake(e.target.value)}
                    placeholder="e.g., 2018 or 2011-2017"
                  />
                </div>

                <div>
                  <Label htmlFor="yearOfRefurbishment">Year of Refurbishment</Label>
                  <Input
                    id="yearOfRefurbishment"
                    type="text"
                    value={yearOfRefurbishment}
                    onChange={(e) => setYearOfRefurbishment(e.target.value)}
                    placeholder="Optional - e.g., 2020 or 2018-2020"
                  />
                </div>

                <div>
                  <Label htmlFor="pax">Passengers *</Label>
                  <Input
                    id="pax"
                    type="number"
                    value={pax}
                    onChange={(e) => setPax(e.target.value)}
                    placeholder="e.g., 8"
                  />
                </div>

                <div>
                  <Label htmlFor="bedroomCount">Bedrooms</Label>
                  <Input
                    id="bedroomCount"
                    type="number"
                    min="0"
                    value={bedroomCount}
                    onChange={(e) => setBedroomCount(e.target.value)}
                    placeholder="Optional"
                  />
                </div>

                <div>
                  <Label htmlFor="range">Range</Label>
                  <Input
                    id="range"
                    value={range}
                    onChange={(e) => setRange(e.target.value)}
                    placeholder="e.g., 3,200 nm"
                  />
                </div>

                <div>
                  <Label htmlFor="baseAirport">Base Airport {!isFloatingBase && '*'}</Label>
                  <AirportAutocomplete
                    value={baseAirport}
                    onChange={setBaseAirport}
                    required={!isFloatingBase}
                    disabled={isFloatingBase}
                  />
                  <label className="flex items-center gap-2 text-xs text-muted-foreground mt-1.5 cursor-pointer select-none">
                    <Checkbox
                      checked={isFloatingBase}
                      onCheckedChange={(checked) => {
                        setIsFloatingBase(checked === true);
                        if (checked) setBaseAirport('');
                      }}
                    />
                    Floating base (no fixed base airport)
                  </label>
                </div>

                {/* Available Departure Times */}
                <div className="sm:col-span-2 space-y-2">
                  <Label>Available Departure Times</Label>

                  {flightRoute && (
                    <div className="flex items-center gap-2 mb-2">
                      <Checkbox
                        id="useRequestedTime"
                        checked={useRequestedTime}
                        onCheckedChange={(checked) => {
                          setUseRequestedTime(checked === true);
                          if (checked) {
                            setAvailableTimes(['']);
                          }
                        }}
                      />
                      <Label htmlFor="useRequestedTime" className="text-sm font-normal cursor-pointer">
                        As per request from Sales ({flightRoute.departureTime})
                      </Label>
                    </div>
                  )}

                  {!useRequestedTime && (
                    <div className="space-y-2">
                      {availableTimes.map((time, index) => (
                        <div key={index} className="flex gap-2">
                          <Input
                            type="time"
                            value={time}
                            onChange={(e) => updateTimeSlot(index, e.target.value)}
                          />
                          {availableTimes.length > 1 && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() => removeTimeSlot(index)}
                            >
                              <X className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
                      ))}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={addTimeSlot}
                      >
                        <Plus className="h-4 w-4 mr-1" /> Add Time
                      </Button>
                    </div>
                  )}
                </div>

                {/* Estimated Duration - worked out from the route, never typed in */}
                <div className="sm:col-span-2 space-y-1">
                  <Label>Estimated Duration</Label>
                  <div className="rounded-md border bg-muted/40 px-3 py-2 text-sm">
                    {autoTime && flightRoute ? (
                      <>
                        <span className="font-medium">{autoTime.label}</span>
                        <span className="text-muted-foreground">
                          {' '}· worked out automatically from {flightRoute.from} → {flightRoute.to} (about {autoTime.distanceKm.toLocaleString()} km)
                        </span>
                      </>
                    ) : <span className="text-muted-foreground">Calculated automatically from the route once the flight's airports are known.</span>}
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              {/* Pricing Section */}
              <div className="space-y-3">
                <Label className="text-sm font-semibold">Pricing</Label>

                <div className="space-y-2 p-3 border rounded-lg bg-secondary/20">
                  <div className="flex gap-2 items-center">
                    <div className="flex-1">
                      <Label htmlFor="basePrice" className="text-xs text-muted-foreground">Charter Price (Net) *</Label>
                    </div>
                    <div className="w-24">
                      <Select value={currency} onValueChange={setCurrency}>
                        <SelectTrigger id="currency"><SelectValue /></SelectTrigger>
                        <SelectContent className="max-h-60">
                          <SelectItem value="SAR">SAR</SelectItem>
                          <SelectItem value="USD">USD</SelectItem>
                          <SelectItem value="EUR">EUR</SelectItem>
                          <SelectItem value="GBP">GBP</SelectItem>
                          <SelectItem value="AED">AED</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="w-36">
                      <Input
                        id="basePrice"
                        type="number"
                        step="0.01"
                        value={basePrice}
                        onChange={(e) => setBasePrice(e.target.value)}
                        placeholder="e.g., 25000"
                        required
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs cursor-pointer select-none">
                    <Checkbox checked={operatorVatIncluded} onCheckedChange={(v) => setOperatorVatIncluded(v === true)} />
                    This price already includes VAT
                  </label>
                  {!operatorVatIncluded && (
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-muted-foreground">Add</span>
                      <Input
                        type="number"
                        step="0.1"
                        min="0"
                        value={operatorVatPct}
                        onChange={(e) => setOperatorVatPct(e.target.value)}
                        className="w-16 h-7 text-xs"
                      />
                      <span className="text-muted-foreground">
                        % VAT — operator cost becomes{' '}
                        <span className="font-medium text-foreground">
                          {new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: 0 }).format(pricingPreview.operatorCost)}
                        </span>
                      </span>
                    </div>
                  )}

                  {/* Dynamic line items */}
                  {priceItems.map((item, index) => (
                    <div key={index} className="flex gap-2 items-center">
                      <div className="flex-1">
                        <Input
                          value={item.label}
                          onChange={(e) => {
                            const updated = [...priceItems];
                            updated[index].label = e.target.value;
                            setPriceItems(updated);
                          }}
                          placeholder="e.g., Catering, Landing Fees, VAT"
                          className="text-sm"
                        />
                      </div>
                      <div className="w-36">
                        <Input
                          type="number"
                          step="0.01"
                          value={item.amount}
                          onChange={(e) => {
                            const updated = [...priceItems];
                            updated[index].amount = e.target.value;
                            setPriceItems(updated);
                          }}
                          placeholder="Amount"
                        />
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-11 w-11 text-destructive"
                        onClick={() => setPriceItems(priceItems.filter((_, i) => i !== index))}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setPriceItems([...priceItems, { label: '', amount: '' }])}
                    className="w-full"
                  >
                    <Plus className="h-4 w-4 mr-1" /> Add Service / Tax
                  </Button>

                  {/* Total */}
                  {priceItems.some(item => item.amount) && (
                    <div className="flex justify-between items-center pt-2 border-t text-sm font-semibold">
                      <span>Operator Cost (Net)</span>
                      <span>
                        {new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: 0 }).format(pricingPreview.operatorCostNet)}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Operator Selection with Add New */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>Operator (Hidden from Sales)</Label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowNewOperator(!showNewOperator)}
                    className="text-xs"
                  >
                    <Plus className="h-3 w-3 mr-1" />
                    {showNewOperator ? 'Cancel' : 'Add New'}
                  </Button>
                </div>

                {showNewOperator ? (
                  <div className="p-3 border rounded-lg space-y-3 bg-secondary/30">
                    <div className="flex items-center gap-2 text-sm font-medium">
                      <Building2 className="h-4 w-4" />
                      New Operator
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div className="sm:col-span-2">
                        <Input
                          value={newOperatorName}
                          onChange={(e) => setNewOperatorName(e.target.value)}
                          placeholder="Operator Name *"
                        />
                      </div>
                      <Input
                        value={newOperatorEmail}
                        onChange={(e) => setNewOperatorEmail(e.target.value)}
                        placeholder="Email"
                        type="email"
                      />
                      <Input
                        value={newOperatorPhone}
                        onChange={(e) => setNewOperatorPhone(e.target.value)}
                        placeholder="Phone"
                      />
                      <Input
                        value={newOperatorCountry}
                        onChange={(e) => setNewOperatorCountry(e.target.value)}
                        placeholder="Country"
                      />
                      <Button
                        type="button"
                        onClick={handleCreateOperator}
                        disabled={!newOperatorName.trim() || createOperator.isPending}
                        size="sm"
                      >
                        {createOperator.isPending ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          'Create Operator'
                        )}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <Select value={operatorId} onValueChange={setOperatorId}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select operator" />
                    </SelectTrigger>
                    <SelectContent>
                      {operators.map((op) => (
                        <SelectItem key={op.id} value={op.id}>
                          {op.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <AircraftImageGallery images={galleryImages} onChange={setGalleryImages} />

              {/* Additional Details (Phase 1) */}
              <div className="space-y-3 p-3 border rounded-lg bg-secondary/10">
                <Label className="text-sm font-semibold">Additional Details</Label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <Label htmlFor="aircraftRegistration" className="text-xs">Aircraft Registration</Label>
                    <Input id="aircraftRegistration" value={aircraftRegistration} onChange={(e) => setAircraftRegistration(e.target.value)} placeholder="e.g., HZ-PFS1" />
                  </div>
                  <div>
                    <Label htmlFor="baggageCapacity" className="text-xs">Baggage Capacity *</Label>
                    <Input id="baggageCapacity" value={baggageCapacity} onChange={(e) => setBaggageCapacity(e.target.value)} placeholder="e.g., 8 bags / 200 kg" required />
                  </div>
                  <div>
                    <Label htmlFor="availabilityStatus" className="text-xs">Availability Status</Label>
                    <Select value={availabilityStatus} onValueChange={setAvailabilityStatus}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent className="max-h-60">
                        <SelectItem value="available">Available</SelectItem>
                        <SelectItem value="on_request">On Request</SelectItem>
                        <SelectItem value="unavailable">Unavailable</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="sm:col-span-2">
                    <Label htmlFor="aircraftNotes" className="text-xs">Aircraft Notes</Label>
                    <MentionField
                      value={aircraftNotes}
                      onChange={setAircraftNotes}
                      candidates={profiles}
                      rows={2}
                      placeholder="Additional notes about this aircraft... Use @ to mention a teammate"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Label htmlFor="quoteNote" className="text-xs">Note for Quotation PDF</Label>
                    <Textarea
                      id="quoteNote"
                      value={quoteNote}
                      onChange={(e) => setQuoteNote(e.target.value)}
                      rows={2}
                      placeholder="Shown to the client, directly under this aircraft's details table"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Label className="text-xs">Supporting Quote (PDF)</Label>
                    {supportingDocFile ? (
                      <div className="flex items-center justify-between text-sm bg-secondary/30 rounded px-3 py-2 mt-1">
                        <span className="truncate">{supportingDocFile.name}</span>
                        <Button type="button" variant="ghost" size="sm" onClick={() => setSupportingDocFile(null)}>
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    ) : (
                      <Input
                        type="file"
                        accept="application/pdf"
                        className="mt-1"
                        onChange={(e) => setSupportingDocFile(e.target.files?.[0] || null)}
                      />
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-2">
            {step === 1 ? (
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
            ) : (
              <Button type="button" variant="outline" onClick={goBack}>
                <ChevronLeft className="h-4 w-4 mr-1" />
                Back
              </Button>
            )}
            {step < 3 ? (
              <Button type="button" onClick={goNext}>
                Next
                <ChevronRight className="h-4 w-4 ml-1" />
              </Button>
            ) : (
              <>
                <Button type="submit" variant="outline" disabled={!isFormValid || isSubmitting} onClick={() => setIsDraft(true)}>
                  {isSubmitting && isDraft ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
                  Save as Draft
                </Button>
                <Button type="submit" disabled={!isFormValid || isSubmitting} onClick={() => setIsDraft(false)}>
                  {isSubmitting && !isDraft ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
                  {isUploadingImages ? 'Uploading...' : 'Publish to Sales'}
                </Button>
              </>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
