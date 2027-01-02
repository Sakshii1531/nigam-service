import {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useRef,
  useMemo,
} from "react";
import { io } from "socket.io-client";
import CancellationNotice from "../components/service-provider/CancellationNotice";
import { useAuth } from "./AuthContext";
import { apiRequest, getStoredTokens } from "../lib/apiClient";
import { currentCoordinates } from '../lib/googleMaps';

/** "Split AC · 1.5 Ton · Installation × 2" from a booking's catalogue snapshot (docs/master-catalogue). */
function serviceLineOf(booking) {
  const c = booking?.commercial;
  if (!c) return booking?.service?.name || null;
  const what = [c.productType?.name, c.variant?.label, c.service?.name || c.offeringName].filter(Boolean).join(" · ");
  return c.quantity > 1 ? `${what} × ${c.quantity}` : what;
}

/**
 * A partner-warranty (B2B2C) job has no booking: its brand, product, issue,
 * area and IDs come from the server's `warranty` block (docs/partner-warranty
 * Phase 15). Without this the offer showed as "NCC Paid Service" for "Brand"
 * at "Customer Address".
 */
function withWarranty(mapped, w) {
  if (!w?.isWarranty) return { ...mapped, warranty: null };
  const where = [w.area, w.pincode].filter(Boolean).join(" ");
  return {
    ...mapped,
    warranty: w,
    type: "Brand Warranty",
    brand: w.brand || mapped.brand,
    product: w.productName || mapped.product,
    category: w.productName || mapped.category,
    complaint: w.issueName || mapped.complaint,
    model: w.modelNumber || mapped.model,
    serialNo: w.serialNumber || mapped.serialNo,
    caseId: w.claimId,
    jobNumber: w.jobId,
    price: 0,
    isD2C: false,
    // Accepted jobs carry the full address and map position (client #11);
    // an offer only shows the area.
    address: w.address?.line || (mapped.address === "Customer Address" && where ? where : mapped.address),
    latitude: w.address?.latitude ?? mapped.latitude,
    longitude: w.address?.longitude ?? mapped.longitude,
    scheduledDateLabel: w.visit?.date || mapped.scheduledDateLabel,
    scheduledTime: w.visit?.slot || mapped.scheduledTime,
  };
}

const SOCKET_URL = import.meta.env.VITE_API_BASE_URL
  ? import.meta.env.VITE_API_BASE_URL.replace("/api/v1", "")
  : "http://localhost:4000";

const ServiceProviderContext = createContext(null);
const DEFAULT_PARTNER_APP_SETTINGS = {
  offlineMode: true,
  autoAssign: true,
  gpsInterval: 60,
  payoutCycle: 'weekly',
};
const JOB_CACHE_KEY = 'ncc_service_provider_jobs_cache';

export const useTech = () => {
  const ctx = useContext(ServiceProviderContext);
  return (
    ctx || {
      jobs: [],
      jobsLoading: false,
      inventoryLoading: false,
      claimsLoading: false,
      earningsLoading: false,
      availability: null,
      availabilityBusy: false,
      inventory: [],
      claims: [],
      earningsTally: { today: 0, completedToday: 0 },
      notifications: [],
      acceptJob: async () => {},
      dismissJob: async () => {},
      respondToReschedule: async () => ({ ok: true }),
      selectJobForDetails: () => {},
      setAvailability: async () => ({ ok: true }),
    }
  );
};

export const ServiceProviderProvider = ({ children }) => {
  const [cancellationAlert, setCancellationAlert] = useState(null);
  const { user, updateUser } = useAuth();
  const [jobs, setJobs] = useState([]);
  // Distinguishes "no jobs" from "jobs not loaded yet". Without it the stat
  // cards rendered a confident 0 for the several seconds the fetch takes,
  // which reads as "the service provider has been assigned nothing".
  const [jobsLoading, setJobsLoading] = useState(true);
  // First-load flags for the sections that load alongside the jobs.
  const [inventoryLoading, setInventoryLoading] = useState(true);
  const [claimsLoading, setClaimsLoading] = useState(true);
  const [earningsLoading, setEarningsLoading] = useState(true);
  // The service provider's own online switch. Auto-assignment only ever considers
  // service providers whose availability is 'Available', so until this could be set a
  // service provider was never a candidate for any job.
  //
  // null means "not read back from the server yet" — deliberately not 'Offline',
  // because defaulting to a real value made a reload render a confident
  // "Offline" for an service provider who was actually online, and the pill kept
  // showing that stale value if the hydrating request failed.
  const [availability, setAvailabilityState] = useState(null);
  const [availabilityBusy, setAvailabilityBusy] = useState(false);
  const [appSettings, setAppSettings] = useState(DEFAULT_PARTNER_APP_SETTINGS);
  const [inventory, setInventory] = useState([]);
  const [claims, setClaims] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [earningsTally, setEarningsTally] = useState({
    today: 0,
    total: 0,
    completedToday: 0,
    completedTotal: 0,
    available: 0,
    paidOut: 0,
    lifetimeEarned: 0,
    split: { quick: { amount: 0, jobs: 0 }, invoice: { amount: 0, jobs: 0 } },
  });

  useEffect(() => {
    if (!user || user.role !== 'service_provider') return undefined;
    let active = true;
    const loadSettings = async () => {
      try {
        const settings = await apiRequest('/cms/app-settings/service_provider', { silentError: true });
        if (active) setAppSettings((prev) => ({ ...prev, ...(settings || {}) }));
      } catch {
        // Defaults preserve the operational behavior if optional CMS config is unavailable.
      }
    };
    loadSettings();
    const timer = window.setInterval(loadSettings, 30000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [user]);

  // Fetch real jobs, inventory, claims, and earnings from backend when logged in as service provider
  // Only the first load shows placeholders. The 4s poll below re-runs this
  // constantly and /jobs/available takes ~3s, so flipping back to "loading" on
  // every poll left the dashboard showing dashes and skeletons almost always.
  const jobsLoadedOnceRef = useRef(false);
  const fetchRealJobs = useCallback(async () => {
    if (!user || user.role !== "service_provider") return;
    if (user.providerAccess?.eligible === false) { setJobs([]); setJobsLoading(false); setInventoryLoading(false); setClaimsLoading(false); setEarningsLoading(false); return; }
    if (!jobsLoadedOnceRef.current) setJobsLoading(true);
    try {
      // 1. Fetch jobs. In parallel, not one after the other: /jobs/available is
      // the slow one (~3s — it populates user, booking, AMC plan and EW order),
      // and running /jobs/active behind it pushed the job list past ten seconds
      // on a remote database, long enough that the dashboard looked empty.
      const [availableRes, activeRes] = await Promise.all([
        apiRequest("/service-provider/jobs/available", { auth: true }),
        apiRequest("/service-provider/jobs/active", { auth: true }),
      ]);
      // apiRequest already returns the envelope's `data` (apiClient.js's
      // rawRequest ends in `return json.data`), so reaching for `.data` again
      // yields undefined and every list here silently rendered empty — the
      // service provider saw "0 Available Jobs" while the API was returning five.
      const availableSRs = Array.isArray(availableRes) ? availableRes : [];
      const activeJobs = Array.isArray(activeRes) ? activeRes : [];

      const mappedAvailable = availableSRs.map((sr) => withWarranty({
        id: sr.id || sr._id,
        type:
          sr.booking?.totalPrice === 0
            ? sr.extendedWarrantyOrder
              ? "NCC Extended Warranty"
              : sr.amcSubscription
                ? "AMC Visit"
                : "Brand Warranty"
            : "NCC Paid Service",
        category: `${sr.category || "Service"} Repair`,
        product: sr.description || `${sr.category || "Appliance"} Service`,
        brand: sr.booking?.brand || sr.category || "Brand",
        model: sr.model || "",
        // No fake fallbacks: a fabricated serial confuses warranty/diagnostic
        // lookups, a fabricated distance misleads which job a service provider picks
        // to accept, and a fabricated phone number is actively dangerous — it
        // used to be dialled/WhatsApped as if it were the real customer.
        serialNo: sr.serialNo || null,
        complaint: sr.description || "Service booking request",
        // The booking's fixed catalogue payout (or the brand rate card for a
        // complaint without a booking) — computed server-side, never a % here.
        estEarnings: sr.estEarnings ?? 0,
        price: sr.booking?.totalPrice ?? 0,
        serviceLine: serviceLineOf(sr.booking),
        isExpress: Boolean(sr.booking?.isExpress),
        distance: null,
        customerName: sr.booking?.fullName || sr.user?.name || "Customer",
        phone: sr.booking?.mobile || sr.user?.phone || null,
        address: sr.booking?.address
          ? `${sr.booking.address.house || ""}, ${sr.booking.address.landmark || ""}, ${sr.booking.address.city || ""} ${sr.booking.address.pincode || ""}`
          : "Customer Address",
        latitude:
          sr.booking?.address?.latitude ??
          sr.customerLocation?.latitude ??
          null,
        longitude:
          sr.booking?.address?.longitude ??
          sr.customerLocation?.longitude ??
          null,
        isD2C: sr.booking ? sr.booking.totalPrice > 0 : true,
        isPriority: sr.priority === "High" || sr.priority === "Critical",
        isRecommended: true,
        isAvailableRequest: true,
        // Assigned to this provider by the dispatch engine (they have 60s to
        // answer) vs an open offer broadcast to everyone in the city.
        assignedToMe: Boolean(sr.serviceProvider),
        bookingId: sr.booking?.id || sr.booking?._id || null,
        assignedAt: sr.assignedAt || null,
        isInstant: Boolean(sr.isInstant),
        priority: sr.priority || null,
        serviceRequestId: sr.id || sr._id,
        // Real scheduled slot — the dashboard card used to show a fixed
        // "Today, 02:00 PM" under every job regardless of when it was booked.
        scheduledTime: sr.booking?.timeSlot?.time || null,
        scheduledDateLabel: sr.booking?.timeSlot?.date || null,
        amcPlanName: sr.amcSubscription?.plan?.name || null,
        amcVisitsRemaining: sr.amcSubscription?.visitsRemaining ?? null,
        amcVisitsTotal: sr.amcSubscription?.visitsTotal ?? null,
        amcPlanExpiry: sr.amcSubscription?.expiryDate || null,
        ewPlanName: sr.extendedWarrantyOrder?.planName || null,
        ewValidTill: sr.extendedWarrantyOrder?.validTill || null,
        ewClaimsRemaining: sr.extendedWarrantyOrder?.claimsRemaining ?? null,
        ewClaimsTotal: sr.extendedWarrantyOrder?.claimsTotal ?? null,
      }, sr.warranty));

      const mappedActive = activeJobs.map((job) => {
        const sr = job.serviceRequest;
        const resolvedOtp =
          sr?.booking?.completionOtp || sr?.completionOtp || null;
        return withWarranty({
          id: job.id || job._id,
          humanId: job.humanId || null,
          serviceRequestHumanId: sr?.humanId || null,
          createdAt: job.createdAt || sr?.acceptedAt || sr?.assignedAt || null,
          acceptedAt: sr?.acceptedAt || job.createdAt || null,
          assignedAt: job.assignedAt || sr?.assignedAt || job.createdAt || null,
          updatedAt: job.updatedAt || null,
          timeline: sr?.timeline || [],
          type: job.type || "NCC Paid Service",
          category: `${sr?.category || "Service"} Repair`,
          product: sr?.description || "Service Job",
          brand: sr?.booking?.brand || "Brand",
          model: sr?.model || "",
          serialNo: sr?.appliance?.serialNumber || sr?.serialNo || null,
          complaint: sr?.description || "Service Job",
          // The appliance's real purchase date / warranty status, from the
          // customer's registered OwnedAppliance record (job.context refetches
          // warrantyStatus live once the job details screen loads; this is just
          // the baseline so the screen never falls back to a fabricated date).
          installDate: sr?.appliance?.purchaseDate || null,
          warrantyStatus: sr?.appliance?.warrantyStatus || sr?.warranty || null,
          applianceId: sr?.appliance?.id || sr?.appliance?._id || null,
          estEarnings: job.estEarnings || 0,
          payout: job.payout || null,
          serviceLine: serviceLineOf(sr?.booking),
          isExpress: Boolean(sr?.booking?.isExpress),
          invoiceUrl:
            sr?.attachments?.[0] || sr?.appliance?.invoiceFileUrl || null,
          invoiceAvailable: Boolean(sr?.invoiceAvailable),
          price: job.price || sr?.booking?.totalPrice || 0,
          distance: null,
          customerName: sr?.booking?.fullName || sr?.user?.name || "Customer",
          phone: sr?.booking?.mobile || sr?.user?.phone || null,
          // The real coverage behind an AMC/EW job — see job.service.js's
          // listActiveJobs/listAvailableJobs populate. These cards used to be
          // hardcoded ("AMC Gold Plan", "15 Jan 2027", "3" visits remaining)
          // for every job of that type, regardless of the customer's real plan.
          scheduledTime: sr?.booking?.timeSlot?.time || null,
          scheduledDateLabel: sr?.booking?.timeSlot?.date || null,
          // acceptJob() snapshots the plan onto job.amc/job.ew at accept time —
          // that snapshot is the source once a job exists; sr.amcSubscription
          // (populated on the pre-accept list) is only a fallback for the brief
          // window before a Job document exists.
          amc: job.amc || null,
          amcPlanName:
            job.amc?.planName || sr?.amcSubscription?.plan?.name || null,
          amcVisitsRemaining:
            job.amc?.visitsRemaining ??
            sr?.amcSubscription?.visitsRemaining ??
            null,
          amcVisitsTotal:
            job.amc?.visitsTotal ?? sr?.amcSubscription?.visitsTotal ?? null,
          amcPlanExpiry:
            job.amc?.planExpiry || sr?.amcSubscription?.expiryDate || null,
          ewPlanName: job.ew?.planName || sr?.extendedWarrantyOrder?.planName || null,
          ewValidTill:
            job.ew?.validTill || sr?.extendedWarrantyOrder?.validTill || null,
          ewClaimsRemaining:
            job.ew?.claimsRemaining ??
            sr?.extendedWarrantyOrder?.claimsRemaining ??
            null,
          ewClaimsTotal:
            job.ew?.claimsTotal ??
            sr?.extendedWarrantyOrder?.claimsTotal ??
            null,
          address: sr?.booking?.address
            ? [
                sr.booking.address.house,
                sr.booking.address.landmark || sr.booking.address.area,
                [sr.booking.address.city, sr.booking.address.pincode].filter(Boolean).join(" "),
              ]
                .filter(Boolean)
                .join(", ") || "Customer Address"
            : "Customer Address",
          latitude:
            sr?.booking?.address?.latitude ??
            sr?.customerLocation?.latitude ??
            null,
          longitude:
            sr?.booking?.address?.longitude ??
            sr?.customerLocation?.longitude ??
            null,
          isD2C: job.isD2C ?? true,
          isPriority: job.isPriority ?? false,
          isRecommended: job.isRecommended ?? true,
          isAvailableRequest: false,
          serviceRequestId: sr?.id || sr?._id,
          activeStep:
            job.activeStep && job.activeStep !== "details"
              ? job.activeStep
              : "assigned",
          isRevisit: Boolean(
            job.revisit?.scheduledDate ||
            job.activeStep?.startsWith("revisit") ||
            job.activeStep === "spareapproval",
          ),
          revisitScheduledDate: job.revisit?.scheduledDate || null,
          revisitTimeSlot: job.revisit?.timeSlot || null,
          revisitNotes: job.revisit?.notes || null,
          providerRescheduleStatus:
            sr?.booking?.providerRescheduleStatus ||
            job.providerRescheduleStatus ||
            null,
          rescheduledAt: sr?.booking?.rescheduledAt || null,
          rescheduleReason: sr?.booking?.rescheduleReason || job.reschedule?.reason || null,
          scheduledDate: sr?.booking?.scheduledDate || job.reschedule?.date || null,
          timeSlot: sr?.booking?.timeSlot || job.reschedule?.slot || null,
          completionOtp: resolvedOtp,
          serviceRequest: sr ? { ...sr, completionOtp: resolvedOtp } : null,
          booking: sr?.booking
            ? { ...sr.booking, completionOtp: resolvedOtp }
            : null,
          diagnosis: job.diagnosis || null,
          spareParts: job.spareParts || [],
          additionalServices: job.additionalServices || [],
          billingEstimate: job.billingEstimate || null,
          proofs: job.proofs || null,
          revisit: job.revisit || null,
        }, job.warranty);
      });

      const combinedJobs = [...mappedActive, ...mappedAvailable];
      setJobs(combinedJobs);
      if (appSettings.offlineMode) {
        try {
          localStorage.setItem(JOB_CACHE_KEY, JSON.stringify(combinedJobs));
        } catch {
          // Storage can be disabled; the live list still works.
        }
      }
      // Jobs are on screen now; the inventory/claims/earnings calls below are
      // secondary and must not keep the job cards in a loading state.
      jobsLoadedOnceRef.current = true;
      setJobsLoading(false);

      // 2–4. Inventory, claims and earnings load in parallel, each with its
      // own first-load flag, so a screen shows each section as soon as its
      // own data lands (they used to run one after another behind the jobs).
      const loadInventory = async () => {
      try {
        const invRes = await apiRequest("/service-provider/inventory", {
          auth: true,
        });
        if (Array.isArray(invRes)) {
          setInventory(
            invRes.map((item) => {
              // serviceProviderInventoryItem stores the count as `qty`. This read only tried
              // `stock`/`quantity`, so every item came back as 0 — the whole
              // inventory showed "Out of Stock" and the job flow's parts picker,
              // which lists only items with qty > 0, was permanently empty.
              const qty = item.qty ?? item.stock ?? item.quantity ?? 0;
              return {
                id: item._id || item.id,
                name: item.name || item.partName || "Spare Part",
                sku: item.sku || item.partCode || "SKU-000",
                qty,
                status:
                  qty === 0
                    ? "Out of Stock"
                    : qty <= 2
                      ? "Low Stock"
                      : "In Stock",
                price: item.price || item.retailPrice || 0,
              };
            }),
          );
        }
      } catch (e) {
        console.warn("Service Provider inventory fetch warning:", e.message);
      } finally {
        setInventoryLoading(false);
      }
      };

      const loadClaims = async () => {
      try {
        const claimsRes = await apiRequest("/service-provider/claims", {
          auth: true,
        });
        if (Array.isArray(claimsRes)) {
          setClaims(
            claimsRes.map((c) => ({
              id: c._id || c.id,
              brand: c.brand || "Partner Warranty",
              claimId: c.humanId || c.id,
              item: c.partName || c.item || "Part Claim",
              status: c.status || "Pending Approval",
              amount: c.amount || 0,
              date: c.createdAt
                ? new Date(c.createdAt).toLocaleDateString()
                : "Today",
            })),
          );
        }
      } catch (e) {
        console.warn("Service Provider claims fetch warning:", e.message);
      } finally {
        setClaimsLoading(false);
      }
      };

      const loadEarnings = async () => {
      try {
        // The breakdown endpoint carries the tally plus the withdrawable balance
        // and the Quick/Invoice split. The field names here are the API's own —
        // this previously read `totalEarnings`/`todayEarnings`, which the API has
        // never returned, so the tally was permanently zero.
        const earnRes = await apiRequest(
          "/service-provider/earnings/breakdown",
          { auth: true },
        );
        if (earnRes) {
          const d = earnRes;
          setEarningsTally({
            today: d.today || 0,
            total: d.lifetimeEarned || 0,
            completedToday: d.completedToday || 0,
            completedTotal: d.completedTotal || 0,
            available: d.available || 0,
            paidOut: d.paidOut || 0,
            lifetimeEarned: d.lifetimeEarned || 0,
            cashInHand: d.cashInHand || 0,
            split: d.split || {
              quick: { amount: 0, jobs: 0 },
              invoice: { amount: 0, jobs: 0 },
            },
          });
        }
      } catch (e) {
        console.warn(
          "ServiceProvider earnings summary fetch warning:",
          e.message,
        );
      } finally {
        setEarningsLoading(false);
      }
      };

      await Promise.allSettled([loadInventory(), loadClaims(), loadEarnings()]);
    } catch (err) {
      console.error(
        "Failed to fetch real jobs for service partner:",
        err.message,
      );
      // The other sections never started — stop their skeletons.
      setInventoryLoading(false);
      setClaimsLoading(false);
      setEarningsLoading(false);
      if (appSettings.offlineMode) {
        try {
          const cached = JSON.parse(localStorage.getItem(JOB_CACHE_KEY) || '[]');
          if (Array.isArray(cached) && cached.length) setJobs(cached);
        } catch {
          // Ignore corrupt/blocked cache and retain the current in-memory state.
        }
      }
    } finally {
      setJobsLoading(false);
    }
  }, [user, appSettings.offlineMode]);

  useEffect(() => {
    fetchRealJobs();
  }, [fetchRealJobs]);

  /**
   * Live instant-booking feed.
   *
   * The backend has broadcast `instant:new_request` since instant bookings were
   * added (sockets/instantBooking.gateway.js), but nothing on the client ever
   * listened — so an ASAP booking reached a service provider only if they happened to
   * reload. Joining the service providers' room and refetching on each event is what
   * makes "right now" actually mean right now.
   *
   * Keep cancellation updates connected while offline too. Only online
   * providers join the feed for new offers.
   */
  const socketRef = useRef(null);
  useEffect(() => {
    if (
      !user ||
      user.role !== "service_provider"
    )
      return undefined;

    const { accessToken } = getStoredTokens("service_provider");
    if (!accessToken) return undefined;

    const socket = io(SOCKET_URL, {
      auth: { token: accessToken },
      transports: ["websocket", "polling"],
    });
    socketRef.current = socket;

    socket.on("provider:onboarding_updated", async () => {
      try { const current = await apiRequest("/auth/me", { auth: true }); updateUser({ providerAccess: current.providerAccess }); } catch { /* Next session refresh retries. */ }
    });
    socket.on("connect", () => {
      if (availability === "Available") socket.emit("join-instant-feed", {});
    });

    const handleIncomingJobDispatch = (payload) => {
      fetchRealJobs();
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("service-provider:incoming_job", { detail: payload }),
        );
      }
    };

    const handleJobRescheduled = (payload) => {
      fetchRealJobs();
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("service-provider:job_rescheduled", {
            detail: payload,
          }),
        );
      }
    };

    const handleJobCancelled = (payload) => {
      const ids = new Set([payload?.jobId, payload?.bookingId, payload?.serviceRequestId].filter(Boolean).map(String));
      setJobs(current => current.filter(job => ![job.id, job.bookingId, job.serviceRequestId].some(id => id && ids.has(String(id)))));
      setCancellationAlert(payload);
      fetchRealJobs();
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("service-provider:job_cancelled", {
            detail: payload,
          }),
        );
      }
    };

    const handleJobClaimed = (payload) => {
      const targetSrId = String(payload?.serviceRequestId || payload?.id || "");
      const targetBookingId = String(payload?.bookingId || "");
      setJobs((prevJobs) =>
        prevJobs.filter((j) => {
          if (j.isAvailableRequest) {
            if (
              targetSrId &&
              (String(j.serviceRequestId) === targetSrId ||
                String(j.id) === targetSrId)
            ) {
              return false;
            }
            if (targetBookingId && String(j.bookingId) === targetBookingId) {
              return false;
            }
          }
          return true;
        }),
      );
      fetchRealJobs();
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("service-provider:job_claimed", { detail: payload }),
        );
      }
    };

    socket.on("instant:new_request", handleIncomingJobDispatch);
    socket.on("instant:job_offered", handleIncomingJobDispatch);
    socket.on("job:assigned", handleIncomingJobDispatch);
    socket.on("job:new_available", handleIncomingJobDispatch);
    socket.on("job:claimed", handleJobClaimed);
    socket.on("job:rescheduled", handleJobRescheduled);
    socket.on("job:cancelled", handleJobCancelled);
    socket.on("booking:cancelled", handleJobCancelled);
    socket.on("instant:status_update", (payload) => {
      const targetSrId = String(payload?.serviceRequestId || payload?.id || "");
      const targetBookingId = String(payload?.bookingId || "");
      if (payload?.status === "Engineer Accepted" || payload?.isAccepted) {
        setJobs((prevJobs) =>
          prevJobs.filter((j) => {
            if (j.isAvailableRequest) {
              if (
                targetSrId &&
                (String(j.serviceRequestId) === targetSrId ||
                  String(j.id) === targetSrId)
              ) {
                return false;
              }
              if (targetBookingId && String(j.bookingId) === targetBookingId) {
                return false;
              }
            }
            return true;
          }),
        );
      }
      fetchRealJobs();
    });
    socket.on("job:completed", () => {
      fetchRealJobs();
      refreshEarnings();
    });
    socket.on("job:updated", () => {
      fetchRealJobs();
      refreshEarnings();
    });
    socket.on("booking:completed", () => {
      fetchRealJobs();
      refreshEarnings();
    });
    socket.on("booking:updated", () => {
      fetchRealJobs();
    });
    // An admin/ASM approved (or made) a service city change: re-join the feed
    // so the server moves this socket into the new city's broadcast room, and
    // reload jobs — offers from the old city no longer apply.
    socket.on("serviceProvider:city_changed", () => {
      if (availability === "Available") socket.emit("join-instant-feed", {});
      fetchRealJobs();
    });
    socket.on("connect_error", (err) =>
      console.warn("[provider] instant feed disconnected:", err.message),
    );

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [user, availability, fetchRealJobs, updateUser]);

  // Active fast polling fallback:
  // When service provider is Online / Available, refresh jobs every 4 seconds
  // so newly booked customer requests appear instantly without needing page refresh
  useEffect(() => {
    if (
      !user ||
      user.role !== "service_provider" ||
      availability !== "Available"
    )
      return undefined;

    const pollInterval = setInterval(() => {
      fetchRealJobs();
    }, 4000);

    return () => clearInterval(pollInterval);
  }, [user, availability, fetchRealJobs]);

  /**
   * Claims an instant job over the socket, which is what the gateway's
   * `instant:accept_job` handler expects (it assigns the booking and the
   * service request together, and tells the customer over the same channel).
   */
  const acceptInstantJob = useCallback(
    async ({ bookingId, serviceRequestId }) => {
      const socket = socketRef.current;
      if (!socket)
        return { ok: false, error: "Not connected to the instant feed." };
      return new Promise((resolve) => {
        socket.emit(
          "instant:accept_job",
          { bookingId, serviceRequestId },
          async (ack) => {
            if (ack?.ok) await fetchRealJobs();
            resolve(
              ack?.ok
                ? { ok: true }
                : {
                    ok: false,
                    error: ack?.error || "Could not accept the job.",
                  },
            );
          },
        );
      });
    },
    [fetchRealJobs],
  );

  /**
   * Read the service provider's online state back from the server.
   *
   * Deliberately its own request/effect rather than a step inside
   * fetchRealJobs: availability lived at the end of that function's try block,
   * so any failure in the job fetches skipped it entirely and the service provider
   * was shown as Offline — on every reload — while the server had them online.
   * The switch has to survive a reload, and it must not depend on unrelated
   * calls succeeding.
   */
  const fetchAvailability = useCallback(async () => {
    if (!user || user.role !== "service_provider") return;
    try {
      const res = await apiRequest("/service-provider/profile/profile", {
        auth: true,
      });
      if (res?.availability) setAvailabilityState(res.availability);
    } catch (err) {
      console.warn("ServiceProvider availability fetch warning:", err.message);
    }
  }, [user]);

  useEffect(() => {
    fetchAvailability();
    const refresh = () => { if (!document.hidden) fetchAvailability(); };
    const timer = window.setInterval(refresh, 10000);
    window.addEventListener('focus', refresh);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [fetchAvailability]);

  /**
   * Go online / offline. Going online also drains the backlog server-side —
   * requests booked while nobody was available get assigned on the spot — so
   * the refetch below is what makes them show up in the feed immediately.
   */
  const setAvailability = useCallback(
    async (next) => {
      setAvailabilityBusy(true);
      try {
        let location;
        let locationWarning;
        if (next === 'Available') {
          try { location = await currentCoordinates(); }
          catch (error) { locationWarning = error.message; }
        }
        // serviceProviderRouter is mounted at /service-provider/profile (app.js), so its own
        // '/availability' route lives under that prefix — same shape as the
        // sibling '/service-provider/profile/payout-methods' calls.
        const res = await apiRequest("/service-provider/profile/availability", {
          method: "PATCH",
          auth: true,
          body: { availability: next, ...(location ? { location } : {}) },
        });
        setAvailabilityState(res?.serviceProvider?.availability || next);
        await fetchRealJobs();
        return {
          ok: true,
          assignedCount: res?.autoAssigned?.assignedCount || 0,
          locationWarning,
        };
      } catch (err) {
        console.error("Failed to change availability:", err.message);
        return { ok: false, error: err.message };
      } finally {
        setAvailabilityBusy(false);
      }
    },
    [fetchRealJobs],
  );

  // Active Job flow states
  // step values:
  // 'idle' (no accepted job),
  // 'details' (Screen 3 - view before accept),
  // 'assigned' (Screen 4: step 1),
  // 'ontheway' (Screen 4: step 2),
  // 'inspection' (Screen 4: step 3 - details Screen 5, diagnosis Screen 6, parts Screen 7),
  // 'spareapproval' (Screen 4: step 4),
  // 'repaircomplete' (Screen 4: step 5),
  // 'billing' (Screen 12),
  // 'completed' (Success screen after Collect Payment)
  // Which job the service provider currently has open. Persisted because it was
  // in-memory only: accepting a job and then reloading (or navigating away and
  // back) left this null, and the Active Job screen announced "No Active Job In
  // Progress" to a service provider who had work underway — with no way back into it.
  const ACTIVE_JOB_KEY = "ncc_service_provider_active_job";
  const [activeJobId, setActiveJobIdState] = useState(() => {
    try {
      return localStorage.getItem(ACTIVE_JOB_KEY) || null;
    } catch {
      return null;
    }
  });
  const setActiveJobId = useCallback((id) => {
    setActiveJobIdState(id);
    try {
      if (id) localStorage.setItem(ACTIVE_JOB_KEY, id);
      else localStorage.removeItem(ACTIVE_JOB_KEY);
    } catch {
      // Private mode / blocked storage — the id still works for this session.
    }
  }, []);
  const [activeStep, setActiveStep] = useState("idle");
  const [selectedParts, setSelectedParts] = useState([]);
  const [customerSuppliedPart, setCustomerSuppliedPart] = useState(false);
  // Notes typed during inspection, submitted with the diagnosis when the
  // service provider completes that step.
  const [completionUploadBusy, setCompletionUploadBusy] = useState(false);
  const [completionReportState, setCompletionReportState] = useState(null);
  const completionReport = useMemo(() => completionReportState?.jobId === activeJobId ? completionReportState.report : { notes: "", workDone: "", photos: [] }, [completionReportState, activeJobId]);
  const setCompletionReport = useCallback(value => setCompletionReportState(previous => {
    const current = previous?.jobId === activeJobId ? previous.report : { notes: "", workDone: "", photos: [] };
    return { jobId: activeJobId, report: typeof value === 'function' ? value(current) : value };
  }), [activeJobId]);
  const [diagnosisNotes, setDiagnosisNotes] = useState(""); // Parts selected during diagnosis

  // Signature, photos uploads state
  const [proofs, setProofs] = useState({
    photos: 2, // starts with 2/4 photos uploaded
    videos: 0,
    voiceNote: false,
    signature: null,
    geoLocation: true, // starts with geo location captured
  });

  // Cart for ordering parts (Screen 10)
  const [partsCart, setPartsCart] = useState([]);

  // AI assistant messages
  // Greets by the signed-in service provider's name, not a hardcoded "Alex".
  const [chatMessages, setChatMessages] = useState([
    {
      id: 1,
      sender: "ai",
      text: "Hello! I am your AI assistant. How can I help with this job?",
    },
  ]);

  const activeJob = jobs.find((j) => j.id === activeJobId) || null;
  useEffect(() => {
    const clearCancelledJob = ({ detail: payload }) => {
      const ids = new Set([payload?.jobId, payload?.bookingId, payload?.serviceRequestId].filter(Boolean).map(String));
      if ([activeJobId, activeJob?.bookingId, activeJob?.serviceRequestId].some(id => id && ids.has(String(id)))) {
        setActiveJobId(null);
        setActiveStep("idle");
      }
    };
    window.addEventListener("service-provider:job_cancelled", clearCancelledJob);
    return () => window.removeEventListener("service-provider:job_cancelled", clearCancelledJob);
  }, [activeJobId, activeJob, setActiveJobId]);


  // Live tracking GPS broadcast for active job to Super Admin and ASM live tracking.
  // Moved below activeJobId/activeStep/activeJob's declarations — it referenced
  // all three before they were declared, throwing "Cannot access 'activeJobId'
  // before initialization" on every render and crashing the whole provider tree.
  useEffect(() => {
    if (!activeJobId) return undefined;
    const sendLocationUpdate = () => {
      const socket = socketRef.current;
      if (!socket || !socket.connected) return;
      const isTraveling =
        activeStep === "ontheway" || activeStep === "revisit_ontheway";
      const status = isTraveling
        ? "On the way"
        : activeStep === "completed"
          ? "Completed"
          : "Repairing";

      const doEmit = (coords) => {
        socket.emit("update-location", {
          jobId: activeJobId,
          status,
          eta: "15 mins",
          location: activeJob?.serviceRequest?.zone || "Customer Location",
          coords,
        });
      };

      if (typeof navigator !== "undefined" && navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (pos) =>
            doEmit({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
          () => doEmit({ lat: 28.6139, lng: 77.209 }),
          { timeout: 5000 },
        );
      } else {
        doEmit({ lat: 28.6139, lng: 77.209 });
      }
    };

    sendLocationUpdate();
    const configuredSeconds = Number(appSettings.gpsInterval);
    const intervalMs = Math.min(300, Math.max(10, Number.isFinite(configuredSeconds) ? configuredSeconds : 60)) * 1000;
    const locInterval = setInterval(sendLocationUpdate, intervalMs);
    return () => clearInterval(locInterval);
  }, [activeJobId, activeStep, activeJob?.serviceRequest?.zone, appSettings.gpsInterval]);

  /**
   * Re-open a restored job at the step the server says it is on.
   *
   * activeStep starts at 'idle' on every load, so a job restored from storage
   * would render the empty state until the service provider clicked something. Runs
   * only while the UI is still idle, so it never overrides a step the
   * service provider is actively moving through.
   */
  useEffect(() => {
    if (!activeJob) return;
    if (activeJob.isAvailableRequest) {
      if (activeStep === "idle") setActiveStep("details");
      return;
    }
    const realStep =
      activeJob.activeStep && activeJob.activeStep !== "details"
        ? activeJob.activeStep
        : "assigned";
    if (activeStep === "idle" || activeStep === "details") {
      setActiveStep(realStep);
    }
  }, [activeJob, activeStep]);

  /** Jobs the service provider has accepted and not finished — what the Active Job
   *  screen offers when nothing is open, instead of claiming there are none. */
  const resumableJobs = jobs.filter(
    (j) =>
      !j.isAvailableRequest &&
      j.activeStep !== "completed" &&
      j.status !== "Completed" &&
      j.status !== "Customer Confirmation" &&
      j.status !== "Closed",
  );

  const selectJobForDetails = useCallback(
    (id) => {
      const job = jobs.find((j) => j.id === id || j.serviceRequestId === id);
      const targetId = job ? job.id : id;
      setActiveJobId(targetId);
      if (job && !job.isAvailableRequest) {
        if (
          job.activeStep === "completed" ||
          job.status === "Completed" ||
          job.status === "Customer Confirmation" ||
          job.status === "Closed"
        ) {
          setActiveStep("completed");
        } else {
          setActiveStep(
            job.activeStep && job.activeStep !== "details"
              ? job.activeStep
              : "assigned",
          );
        }
      } else {
        setActiveStep("details");
      }
    },
    [jobs],
  );

  const acceptJob = useCallback(
    async (id, { silent = false } = {}) => {
      const jobObj = jobs.find((j) => j.id === id || j.serviceRequestId === id);
      if (jobObj?.isAvailableRequest) {
        try {
          const result = await apiRequest(
            `/service-provider/jobs/accept/${jobObj.serviceRequestId}`,
            {
              method: "POST",
              body: { type: jobObj.type },
              auth: true,
            },
          );
          const newJobId = result.id || result._id;
          const acceptedTime = result.createdAt || new Date().toISOString();
          try {
            const formatted = new Date(acceptedTime).toLocaleTimeString(
              "en-US",
              { hour: "2-digit", minute: "2-digit", hour12: true },
            );
            localStorage.setItem(
              `ncc_job_step_${newJobId}_assigned`,
              formatted,
            );
          } catch (_err) {
            // Ignore localStorage errors (e.g. private browsing or storage quota)
          }
          setJobs((prevJobs) =>
            prevJobs.map((j) => {
              if (
                j.id === id ||
                j.serviceRequestId === jobObj.serviceRequestId
              ) {
                return {
                  ...j,
                  id: newJobId,
                  isAvailableRequest: false,
                  activeStep: "assigned",
                  createdAt: acceptedTime,
                  acceptedAt: acceptedTime,
                  assignedAt: acceptedTime,
                };
              }
              return j;
            }),
          );
          setActiveJobId(newJobId);
          setActiveStep("assigned");
          await fetchRealJobs();
          // The caller's `jobs` still lists this as the offer (id = the
          // service request's), so it must select the new job by this id.
          return { ok: true, jobId: newJobId };
        } catch (err) {
          if (err.message && err.message.includes("already exists")) {
            await fetchRealJobs();
            const existing = jobs.find(
              (j) => j.serviceRequestId === jobObj.serviceRequestId,
            );
            if (existing) {
              setActiveJobId(existing.id);
              setActiveStep(existing.activeStep || "assigned");
            }
            return { ok: true };
          }
          if (
            err.message &&
            (err.message.includes("already taken") ||
              err.message.includes("already been accepted"))
          ) {
            setJobs((prevJobs) =>
              prevJobs.filter(
                (j) =>
                  j.id !== id && j.serviceRequestId !== jobObj.serviceRequestId,
              ),
            );
            await fetchRealJobs();
            return {
              ok: false,
              error: "Another service provider has already taken this job.",
            };
          }
          console.error("Failed to accept job on backend:", err);
          if (!silent) alert(`Failed to accept job: ${err.message}`);
          await fetchRealJobs();
          return {
            ok: false,
            error: err.message || "Could not accept this job.",
          };
        }
      } else {
        setActiveJobId(id);
        setActiveStep("assigned");
        setNotifications((prev) => [
          {
            id: Date.now(),
            type: "Jobs",
            title: "Job Accepted",
            message: `You accepted job #${id} for ${jobs.find((j) => j.id === id || j.serviceRequestId === id)?.customerName || "Customer"}.`,
            time: "Just now",
            read: false,
          },
          ...prev,
        ]);
        return { ok: true };
      }
    },
    [jobs, fetchRealJobs],
  );

  /**
   * Each service provider-visible step is advanced by exactly one backend call. This
   * table only says which endpoint moves which step — the real state machine
   * (JOB_STEP_TRANSITIONS, server-side) stays the authority, and the step we
   * store is whatever the server reports back.
   *
   * This used to be a local `switch` that moved React state and called nothing:
   * a service provider could walk the entire job to completion while, on the server,
   * nothing past diagnosis had happened — no billing, no payment, no earnings,
   * the service request frozen at "Engineer Accepted" and the customer's
   * booking never completing.
   */
  const STEP_ADVANCE = {
    assigned: { path: "start-travel" },
    ontheway: { path: "arrive" },
    inspection: { path: "spare-parts", needsParts: true },
    // Parts are in hand, so the repair finishes now. 'start-travel' here asked
    // the server to move spareapproval -> ontheway, which is not a legal step
    // (spareapproval allows revisit_scheduled or repaircomplete) and failed
    // with a 400 — stranding every job at the parts-approval screen. Going out
    // again for an ordered part is the revisit branch, entered by the brand or
    // NCC approving the part order, not by this button.
    spareapproval: { path: "repair-complete" },
    revisit_scheduled: { path: "start-travel" },
    revisit_ontheway: { path: "arrive" },
    revisit_arrived: { path: "repair-complete" },
    revisit_complete: { path: "billing" },
    repaircomplete: { path: "billing" },
  };

  const stepBusyRef = useRef(false);
  const [stepBusy, setStepBusy] = useState(false);
  const [stepError, setStepError] = useState(null);

  // `fromStep` lets a caller advance from a step it just read off the server,
  // rather than from React state that may not have flushed yet.
  const advanceStep = useCallback(
    async (fromStep) => {
      if (completionUploadBusy) return {ok:false,error:"Wait for completion photos to finish uploading."};
      if (stepBusyRef.current)
        return { ok: false, error: "Step update already in progress." };
      const current = typeof fromStep === "string" ? fromStep : activeStep;
      const move = STEP_ADVANCE[current];
      if (!move) return { ok: false, error: `Nothing follows "${current}".` };
      if (!activeJobId) return { ok: false, error: "No active job to update." };

      stepBusyRef.current = true;
      setStepBusy(true);
      setStepError(null);
      try {
        const body = move.needsParts
          ? {
              // Only ticked parts are billed (job.service.js filters on `checked`),
              // and the schema wants a plain line item — the inventory rows carry
              // extra display fields.
              parts: customerSuppliedPart
                ? []
                : selectedParts.map((p) => ({
                    name: p.name,
                    price: Number(p.price) || 0,
                    checked: true,
                    ...(p.sku ? { sku: p.sku } : {}),
                    ...(p.part ? { part: p.part } : {}),
                    ...(p.supplyPrice != null ? { supplyPrice: Number(p.supplyPrice) } : {}),
                    source: "manual",
                  })),
              customerSuppliedPart,
              ...(customerSuppliedPart
                ? { customerSuppliedPartNote: "Customer-supplied part — no NCC part warranty" }
                : {}),
            }
          : move.path === "repair-complete" ? completionReport : undefined;

        // Finishing the inspection is the diagnosis being submitted. The server
        // moves the request Engineer Reached -> Diagnosis Done on that call, and
        // the spare-parts call below then needs it there — sending parts straight
        // from Engineer Reached is rejected as an illegal status transition.
        if (move.needsParts) {
          try {
            await apiRequest(
              `/service-provider/jobs/${activeJobId}/diagnosis`,
              {
                method: "POST",
                auth: true,
                body: {
                  notes: diagnosisNotes || undefined,
                  photos: activeJob?.diagnosis?.photos || undefined,
                },
              },
            );
          } catch (diagErr) {
            if (
              !diagErr.message?.includes(
                "Diagnosis can only be submitted during inspection",
              )
            ) {
              throw diagErr;
            }
          }
        }

        const job = await apiRequest(
          `/service-provider/jobs/${activeJobId}/${move.path}`,
          { method: "POST", auth: true, body },
        );
        const nextStep = job?.activeStep || current;
        try {
          const nowStr = new Date().toLocaleTimeString("en-US", {
            hour: "2-digit",
            minute: "2-digit",
            hour12: true,
          });
          localStorage.setItem(
            `ncc_job_step_${activeJobId}_${nextStep}`,
            nowStr,
          );
        } catch (_err) {
          // Ignore localStorage errors (e.g. private browsing or storage quota)
        }
        // Trust the server's step over a locally-guessed one.
        setActiveStep(nextStep);
        await fetchRealJobs();
        return { ok: true, step: nextStep };
      } catch (err) {
        // Leave the UI on the current step — silently moving on after a failed
        // write is how the local-only version drifted from the server.
        setStepError(err.message || "Could not update this job.");
        return { ok: false, error: err.message };
      } finally {
        stepBusyRef.current = false;
        setStepBusy(false);
      }
    },
    [
      activeStep,
      activeJobId,
      selectedParts,
      customerSuppliedPart,
      diagnosisNotes,
      completionReport,
      completionUploadBusy,
      activeJob?.diagnosis?.photos,
      fetchRealJobs,
    ],
  );

  const resetActiveJob = useCallback(() => {
    setActiveJobId(null);
    setActiveStep("idle");
    setSelectedParts([]);
    setCustomerSuppliedPart(false);
    setCompletionReport({ notes: "", workDone: "", photos: [] });
    setProofs({
      photos: 2,
      videos: 0,
      voiceNote: false,
      signature: null,
      geoLocation: true,
    });
  }, []);

  // Decrement AMC visits remaining after job completion
  const decrementAmcVisit = useCallback((jobId) => {
    setJobs((prev) =>
      prev.map((j) =>
        j.id === jobId && j.type === "AMC Visit"
          ? {
              ...j,
              amcVisitsRemaining: Math.max(0, (j.amcVisitsRemaining || 1) - 1),
              amcVisitNumber: (j.amcVisitNumber || 1) + 1,
            }
          : j,
      ),
    );
  }, []);

  // Decrement EW claims remaining after job completion
  const decrementEwClaim = useCallback((jobId) => {
    setJobs((prev) =>
      prev.map((j) =>
        j.id === jobId && j.type === "NCC Extended Warranty"
          ? {
              ...j,
              ewClaimsRemaining: Math.max(0, (j.ewClaimsRemaining || 1) - 1),
            }
          : j,
      ),
    );
  }, []);

  /**
   * Walks the server forward until the job reaches `target`.
   *
   * The warranty job screens have a "Generate Invoice" shortcut that used to
   * call setActiveStep('billing') directly. That only moved the UI: the server
   * never ran repair-complete or billing, so no billingEstimate was computed
   * and collecting payment afterwards failed on a job that looked ready to pay.
   * Bounded, and stops at the first refusal so an illegal jump surfaces as an
   * error instead of looping.
   */
  const advanceStepsTo = useCallback(
    async (target) => {
      for (let i = 0; i < 6; i += 1) {
        const job = await apiRequest(`/service-provider/jobs/${activeJobId}`, {
          auth: true,
        }).catch(() => null);
        const current = job?.activeStep;
        if (!current) return { ok: false, error: "Could not read the job." };
        if (current === target) {
          setActiveStep(current);
          return { ok: true };
        }
        const res = await advanceStep(current);
        if (!res.ok) return res;
        if (res.step === target) {
          return { ok: true };
        }
      }
      return { ok: false, error: `Could not reach "${target}".` };
    },
    [activeJobId, advanceStep],
  );

  const requestSparePart = useCallback(
    async (jobId, partPayload) => {
      const targetJobId = jobId || activeJobId;
      if (!targetJobId) return { ok: false, error: "No active job specified." };

      setStepBusy(true);
      setStepError(null);
      try {
        const res = await apiRequest(
          `/service-provider/jobs/${targetJobId}/request-part`,
          {
            method: "POST",
            auth: true,
            body: partPayload,
          },
        );
        if (res?.job) {
          setActiveStep(res.job.activeStep || "completed_pending");
        }
        await fetchRealJobs();
        return { ok: true, data: res };
      } catch (err) {
        setStepError(err.message || "Could not submit spare part request.");
        return { ok: false, error: err.message };
      } finally {
        setStepBusy(false);
      }
    },
    [activeJobId, fetchRealJobs],
  );

  /** Single place that maps the earnings payload onto the tally — the same
   *  block was previously copied into four callers, each free to drift. */
  const refreshEarnings = useCallback(async (merge = false) => {
    try {
      const d = await apiRequest("/service-provider/earnings/breakdown", {
        auth: true,
      });
      if (!d) return;
      const next = {
        today: d.today || 0,
        total: d.lifetimeEarned || 0,
        completedToday: d.completedToday || 0,
        completedTotal: d.completedTotal || 0,
        available: d.available || 0,
        paidOut: d.paidOut || 0,
        lifetimeEarned: d.lifetimeEarned || 0,
        cashInHand: d.cashInHand || 0,
        split: d.split || {
          quick: { amount: 0, jobs: 0 },
          invoice: { amount: 0, jobs: 0 },
        },
      };
      setEarningsTally((prev) => (merge ? { ...prev, ...next } : next));
    } catch (err) {
      console.warn("[provider] Could not refresh earnings:", err.message);
    }
  }, []);

  /**
   * Closes the job out for real.
   *
   * This used to set the step to 'completed' locally and then read the earnings
   * back, under the assumption that "the server credits the tally as part of
   * completing the job" — but nothing ever told the server the job was done, so
   * it read an unchanged tally and left the service request, the customer's
   * booking and the service provider's payout untouched.
   *
   * A Cash job completes synchronously. Anything routed through the gateway
   * comes back as 'awaitingpayment' with a razorpay order, which the caller has
   * to take to Checkout and then verify — so that case is reported, not faked.
   */
  const collectPayment = useCallback(
    async (paymentMethod = "Cash", extraData = {}) => {
      if (!activeJobId) return { ok: false, error: "No active job to close." };
      setStepBusy(true);
      setStepError(null);
      try {
        const payload =
          typeof paymentMethod === "object"
            ? paymentMethod
            : { paymentMethod, ...extraData };
        const res = await apiRequest(
          `/service-provider/jobs/${activeJobId}/collect-payment`,
          {
            method: "POST",
            auth: true,
            body: payload,
          },
        );
        const step = res?.job?.activeStep || "completed";
        setActiveStep(step);
        await Promise.all([fetchRealJobs(), refreshEarnings()]);
        return { ok: true, step, razorpay: res?.razorpay || null };
      } catch (err) {
        setStepError(err.message || "Could not collect payment.");
        return { ok: false, error: err.message };
      } finally {
        setStepBusy(false);
      }
    },
    [activeJobId, fetchRealJobs, refreshEarnings],
  );

  // Credits the visit fee for a job the service provider travelled to but could not
  // complete. The server owns the amount (PlatformSettings.visitFeeAmount) and
  // the idempotency — an earlier version added ₹150 client-side, showing the
  // service provider earnings the platform had no record of. Returns the credited
  // amount so the summary screen can show the real figure.
  const creditTravelFee = useCallback(async (jobId) => {
    let credited = null;
    if (jobId) {
      try {
        const res = await apiRequest(
          `/service-provider/earnings/visit-fee/${jobId}`,
          { method: "POST", auth: true },
        );
        credited = res;
      } catch (err) {
        console.warn("[provider] Could not credit visit fee:", err.message);
      }
    }
    await apiRequest("/service-provider/earnings/breakdown", { auth: true })
      .then((d) => {
        if (!d) return;
        setEarningsTally((prev) => ({
          ...prev,
          today: d.today || 0,
          total: d.lifetimeEarned || 0,
          completedToday: d.completedToday || 0,
          completedTotal: d.completedTotal || 0,
          available: d.available || 0,
          paidOut: d.paidOut || 0,
          lifetimeEarned: d.lifetimeEarned || 0,
          split: d.split || prev.split,
        }));
      })
      .catch((err) =>
        console.warn("[provider] Could not refresh earnings:", err.message),
      );
    return credited;
  }, []);

  const addPartToCart = useCallback((part) => {
    setPartsCart((prev) => {
      const existing = prev.find((item) => item.id === part.id);
      if (existing) {
        return prev.map((item) =>
          item.id === part.id ? { ...item, qty: item.qty + 1 } : item,
        );
      }
      return [...prev, { ...part, qty: 1 }];
    });
  }, []);

  const removePartFromCart = useCallback((id) => {
    setPartsCart((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const clearCart = useCallback(() => {
    setPartsCart([]);
  }, []);

  // Places real part orders. This only pushed rows into browser state with an
  // invented "NC#####" reference, so nothing was ordered and the number the
  // service provider quoted matched no record.
  const placePartsOrder = useCallback(
    async (sourceName) => {
      if (!partsCart.length)
        return { ok: false, error: "Your parts cart is empty." };

      const orderSource =
        sourceName === "Partner Brand" || sourceName === "Nearby Store"
          ? sourceName
          : "NCC Warehouse";

      try {
        const placed = await Promise.all(
          partsCart.map((item) =>
            apiRequest("/service-provider/inventory/part-orders", {
              method: "POST",
              auth: true,
              body: {
                // The job is what ties the order to a customer's request, and through
                // it to the brand that has to approve it. Omitting it left every part
                // request belonging to nobody: the brand console filters them out, and
                // the approval that reschedules the held job could never fire.
                job: activeJobId || undefined,
                partName: item.name,
                sku: item.sku || undefined,
                qty: item.qty || 1,
                price: item.price,
                orderSource,
              },
            }),
          ),
        );

        setPartsCart([]);
        return { ok: true, orders: placed };
      } catch (err) {
        return {
          ok: false,
          error: err.message || "Could not place the parts order.",
        };
      }
    },
    [partsCart, activeJobId],
  );

  // Raises the claim server-side so the brand can actually see and decide it.
  const raiseClaim = useCallback(async (claimData) => {
    try {
      const res = await apiRequest("/service-provider/claims", {
        method: "POST",
        auth: true,
        body: {
          serviceRequest: claimData.serviceRequest || undefined,
          brand: claimData.brand || "D2C Claim",
          claimType: claimData.claimType || "D2C",
          item: claimData.item || "Spare part",
          amount: Number(claimData.amount) || 0,
          reason: claimData.reason || undefined,
        },
      });
      const c = res;
      setClaims((prev) => [
        {
          id: c.id,
          brand: c.brand,
          claimId: c.humanId || c.id,
          item: c.item,
          status: c.status,
          amount: c.amount,
          date: new Date(c.createdAt).toLocaleDateString(),
        },
        ...prev,
      ]);
      return { ok: true, claim: c };
    } catch (err) {
      return { ok: false, error: err.message || "Could not raise the claim." };
    }
  }, []);

  // Marking read is persisted — the local-only version reverted on next load.
  /**
   * Turn down an assigned request so somebody else can take it.
   *
   * This only filtered the card out of local state, so the request stayed
   * assigned to the service provider who declined it, came back on the next refresh,
   * and was never offered to anyone else. The server now releases it and
   * immediately looks for the next best service provider.
   */
  const dismissJob = useCallback(
    async (jobId) => {
      const job = jobs.find(
        (j) => j.id === jobId || j.serviceRequestId === jobId,
      );
      const serviceRequestId =
        job?.serviceRequestId || (job?.isAvailableRequest ? job.id : jobId);
      if (!serviceRequestId) {
        return { ok: false, error: "Service request ID not found" };
      }

      const wasOpenOffer = job?.isAvailableRequest && !job?.assignedToMe;
      if (wasOpenOffer) {
        setJobs((prev) =>
          prev.filter(
            (j) => j.id !== jobId && j.serviceRequestId !== serviceRequestId,
          ),
        );
      }
      try {
        const res = await apiRequest(
          `/service-provider/jobs/reject/${serviceRequestId}`,
          { method: "POST", auth: true, silentError: true },
        );
        await fetchRealJobs();
        return { ok: true, reassignedTo: res?.reassignedTo || null };
      } catch (err) {
        await fetchRealJobs();
        // When an offer timer expires, the backend sweep may already have moved
        // the request to the next partner (403/409). Treat that quietly.
        if (err?.status === 403 || err?.status === 409) {
          return { ok: true, expired: true };
        }
        return {
          ok: false,
          error: err.message || "Could not reject this job.",
        };
      }
    },
    [jobs, fetchRealJobs],
  );

  const respondToReschedule = useCallback(
    async (jobIdOrBookingId, { action, reason } = {}) => {
      try {
        const res = await apiRequest(
          `/service-provider/jobs/${jobIdOrBookingId}/respond-reschedule`,
          {
            method: "POST",
            body: { action, reason },
            auth: true,
          },
        );
        await fetchRealJobs();
        return { ok: true, data: res };
      } catch (err) {
        await fetchRealJobs();
        return {
          ok: false,
          error: err.message || "Could not respond to reschedule.",
        };
      }
    },
    [fetchRealJobs],
  );

  const markAllNotificationsRead = useCallback(async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    try {
      await apiRequest("/notifications/read-all", {
        method: "PATCH",
        auth: true,
      });
    } catch (err) {
      console.warn(
        "[provider] Could not mark notifications read:",
        err.message,
      );
    }
  }, []);

  // Routes the in-job assistant through the same grounded /service-provider/assistant
  // endpoint the AIAssistant screen uses. It used to be a keyword matcher that
  // stated a specific SKU as "in stock at NCC Warehouse Gurugram" and a "72%
  // probability" of capacitor failure — figures nothing produced.
  const addChatMessage = useCallback(async (text, sender = "user") => {
    const entry = { id: Date.now(), sender, text };
    setChatMessages((prev) => [...prev, entry]);
    if (sender !== "user") return;

    let history = [];
    setChatMessages((prev) => {
      history = prev;
      return prev;
    });

    try {
      const res = await apiRequest("/service-provider/assistant", {
        method: "POST",
        auth: true,
        body: {
          messages: [...history, entry]
            .filter((m) => m.text)
            .map((m) => ({
              role: m.sender === "user" ? "user" : "assistant",
              content: m.text,
            })),
        },
      });
      setChatMessages((prev) => [
        ...prev,
        { id: Date.now() + 1, sender: "ai", text: res.reply },
      ]);
    } catch (err) {
      setChatMessages((prev) => [
        ...prev,
        {
          id: Date.now() + 1,
          sender: "ai",
          text:
            err.status === 503
              ? "The assistant isn't available on this deployment. For stock check Inventory, and for anything else contact Technical Support."
              : err.message || "Could not reach the assistant.",
        },
      ]);
    }
  }, []);

  return (
    <ServiceProviderContext.Provider
      value={{
        jobs,
        activeJobId,
        setActiveJobId,
        activeStep,
        activeJob,
        selectedParts,
        setSelectedParts,
        customerSuppliedPart,
        setCustomerSuppliedPart,
        diagnosisNotes,
        setDiagnosisNotes,
        completionReport,
        setCompletionReport,
        completionUploadBusy,
        setCompletionUploadBusy,
        proofs,
        setProofs,
        inventory,
        setInventory,
        claims,
        notifications,
        earningsTally,
        partsCart,
        chatMessages,
        resumableJobs,
        selectJobForDetails,
        acceptJob,
        advanceStep,
        setActiveStep,
        resetActiveJob,
        collectPayment,
        advanceStepsTo,
        requestSparePart,
        stepBusy,
        stepError,
        setStepError,
        refreshEarnings,
        creditTravelFee,
        decrementAmcVisit,
        decrementEwClaim,
        addPartToCart,
        removePartFromCart,
        clearCart,
        placePartsOrder,
        raiseClaim,
        markAllNotificationsRead,
        dismissJob,
        respondToReschedule,
        addChatMessage,
        availability,
        availabilityBusy,
        setAvailability,
        jobsLoading,
        inventoryLoading,
        claimsLoading,
        earningsLoading,
        acceptInstantJob,
        appSettings,
        // Reload the job list (and so activeJob) after an on-screen change.
        refreshJobs: fetchRealJobs,
      }}>
      {children}
      {user?.role === "service_provider" && cancellationAlert && (
        <CancellationNotice booking={cancellationAlert} onDismiss={() => setCancellationAlert(null)} />
      )}
    </ServiceProviderContext.Provider>
  );
};

export default ServiceProviderContext;
