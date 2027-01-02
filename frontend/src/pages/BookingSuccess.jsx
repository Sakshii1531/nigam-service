import { useState, useEffect, useCallback, useRef } from "react";
import { formatRupees } from "../lib/catalogueApi";
import { useNavigate, useLocation } from "react-router-dom";
import {
  ArrowRight,
  Phone,
  Star,
  Wrench,
  Snowflake,
  Tag,
  Package,
  CalendarDays,
  Clock,
  Flame,
  CheckSquare,
  Radio,
  CheckCircle2,
  ShieldCheck, UserCheck, Home } from "lucide-react";
import { apiRequest, getStoredTokens } from "../lib/apiClient";
import { io } from "socket.io-client";

const SOCKET_URL = (
  import.meta.env.VITE_API_BASE_URL || "http://localhost:4000"
).replace(/\/api\/v1\/?$/, "");

const BookingSuccess = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const p = new URLSearchParams(location.search);
  const [callLoading, setCallLoading] = useState(false);
  const serviceRequestId = p.get("serviceRequestId") || p.get("bookingId");

  const [bookingId, setBookingId] = useState(
    () => p.get("bookingHumanId") || p.get("bookingNumber") || p.get("bookingId") || "",
  );
  const [isAccepted, setIsAccepted] = useState(false);
  const [serviceProvider, setServiceProvider] = useState(null);
  const [charged, setCharged] = useState(null);
  const [countdown, setCountdown] = useState(10);

  const handleSearchNow = useCallback(() => {
    navigate(`/searching-partner${location.search}`);
  }, [navigate, location.search]);

  // 5-second auto redirect to searching-partner screen
  useEffect(() => {
    if (countdown <= 0) {
      handleSearchNow();
      return;
    }
    const timer = setTimeout(() => {
      setCountdown((prev) => prev - 1);
    }, 1000);
    return () => clearTimeout(timer);
  }, [countdown, handleSearchNow]);

  const handleCallServiceProvider = async () => {
    if (serviceProvider?.phone) {
      window.location.href = `tel:${serviceProvider.phone}`;
      return;
    }
    if (!serviceRequestId) return;
    setCallLoading(true);
    try {
      await apiRequest("/calls/initiate", {
        method: "POST",
        body: { serviceRequestId },
        auth: true,
      });
    } catch (err) {
      console.error("[calls] Click-to-call failed:", err.message);
      if (err.status !== 503) {
        alert(`Call failed: ${err.message}`);
      }
    } finally {
      setCallLoading(false);
    }
  };

  const serviceParam = p.get("service") || "Home Service";
  const categoryParam = p.get("category") || "";
  const productTypeParam = p.get("productType") || "";
  const brandParam = p.get("brand") || "";
  const quantityParam = p.get("quantity") || "1";
  const dateParam = p.get("date") || "Today";
  const timeGroupParam = p.get("timeGroup") || "09:00 AM";
  // No invented fallbacks: without a param the booking itself (below) is the source.
  const totalPriceParam = p.get("totalPrice") || "";
  const advanceAmtParam = p.get("advanceAmt") || "";

  const isInstant =
    p.get("isInstant") === "true" ||
    timeGroupParam === "ASAP" ||
    timeGroupParam.includes("ASAP");
  const [instantStatus, setInstantStatus] = useState(
    isInstant ? "SEARCHING" : null,
  );

  // Latest booking loader, shared with the socket handlers. Defined inside the
  // polling effect (not a useCallback) so React Compiler can optimise this
  // component; other callers go through the ref.
  const loadBookingDataRef = useRef(async () => {});
  const loadBookingData = () => loadBookingDataRef.current();

  // Initial load + interval polling every 3 seconds to catch live status changes
  useEffect(() => {
    const load = async () => {
      if (!serviceRequestId) return;
      try {
        const res = await apiRequest(`/service-requests/${serviceRequestId}`, {
          auth: true,
        });
        const resolvedRef =
          res?.booking?.humanId ||
          res?.humanId ||
          res?.bookingId ||
          res?.id ||
          serviceRequestId;
        if (resolvedRef) {
          setBookingId((prev) => resolvedRef || prev);
        }

        const isReqAccepted = Boolean(
          res?.isAccepted ||
          [
            "Engineer Accepted",
            "Visit Scheduled",
            "Engineer Reached",
            "Diagnosis Done",
            "Spare Approval Pending",
            "Work In Progress",
            "Repair Completed",
            "Completed",
          ].includes(res?.status) ||
          ["EN_ROUTE", "IN_PROGRESS", "COMPLETED"].includes(res?.instantStatus),
        );

        let foundAccepted = isReqAccepted;
        let matchedTech =
          isReqAccepted && res?.serviceProvider ? res.serviceProvider : null;

        if (res?.instantStatus) {
          setInstantStatus(res.instantStatus);
        }

        if (res?.booking) {
          const bk =
            typeof res.booking === "object"
              ? res.booking
              : await apiRequest(`/bookings/${res.booking}`, {
                  auth: true,
                }).catch(() => null);
          if (bk) {
            const bkAccepted = Boolean(
              bk.isAccepted ||
              [
                "Engineer Accepted",
                "Visit Scheduled",
                "Engineer Reached",
                "Diagnosis Done",
                "Spare Approval Pending",
                "Work In Progress",
                "Repair Completed",
                "Completed",
              ].includes(bk.status) ||
              ["EN_ROUTE", "IN_PROGRESS", "COMPLETED"].includes(bk.instantStatus),
            );
            if (bkAccepted) {
              foundAccepted = true;
            }
            if (
              bk.serviceProvider &&
              (foundAccepted || bkAccepted) &&
              !matchedTech
            ) {
              matchedTech = bk.serviceProvider;
            }
            if (bk.instantStatus && !res?.instantStatus) {
              setInstantStatus(bk.instantStatus);
            }
            setCharged({
              total: bk.totalPrice ?? null,
              advance: bk.advanceAmount ?? null,
              service: bk.service?.name || null,
              category: bk.category || null,
              productType: bk.productType || null,
              brand: bk.brand || null,
              quantity: bk.quantity != null ? String(bk.quantity) : null,
              date: bk.timeSlot?.date || null,
              timeSlot: bk.timeSlot?.time || null,
            });
          }
        }

        setIsAccepted(foundAccepted);
        if (foundAccepted && matchedTech) {
          setServiceProvider(
            typeof matchedTech === "object"
              ? matchedTech
              : { name: "Assigned Service Provider" },
          );
        } else if (!foundAccepted) {
          setServiceProvider(null);
        }
      } catch (err) {
        console.error("[booking] Could not load booking reference:", err.message);
      }
    };

    loadBookingDataRef.current = load;
    load();
    const interval = setInterval(load, 3000);
    return () => clearInterval(interval);
  }, [serviceRequestId]);


  // Real-time socket updates for instant dispatch, acceptance and tracking
  useEffect(() => {
    const { accessToken } = getStoredTokens();
    const socket = io(SOCKET_URL, {
      auth: { token: accessToken },
      transports: ["websocket"],
    });

    const handleAccepted = (data) => {
      const match =
        !data ||
        data.serviceRequestId === serviceRequestId ||
        data.bookingId === serviceRequestId ||
        (bookingId &&
          (data.bookingId === bookingId ||
            data.serviceRequestId === bookingId)) ||
        data.isAccepted;

      if (match) {
        setIsAccepted(true);
        if (data.serviceProvider) setServiceProvider(data.serviceProvider);
        if (data.instantStatus) setInstantStatus(data.instantStatus);
        loadBookingData();
      }
    };

    socket.on("booking:accepted", handleAccepted);

    socket.on("instant:status_update", (data) => {
      const match =
        !data ||
        data.serviceRequestId === serviceRequestId ||
        data.bookingId === serviceRequestId ||
        (bookingId &&
          (data.bookingId === bookingId ||
            data.serviceRequestId === bookingId));

      if (match) {
        if (data.instantStatus === "SEARCHING" || data.isAccepted === false) {
          setIsAccepted(false);
          setServiceProvider(null);
        } else if (
          data.serviceProvider &&
          (data.isAccepted ||
            ["EN_ROUTE", "IN_PROGRESS", "COMPLETED"].includes(
              data.instantStatus,
            ))
        ) {
          setIsAccepted(true);
          setServiceProvider(data.serviceProvider);
        }
        if (data.instantStatus) setInstantStatus(data.instantStatus);
        loadBookingData();
      }
    });

    socket.on("service_request:updated", (data) => {
      const match =
        !data ||
        data.serviceRequestId === serviceRequestId ||
        (bookingId && data.serviceRequestId === bookingId);

      if (match) {
        if (
          data.status === "New" ||
          data.isAccepted === false ||
          !data.serviceProvider
        ) {
          setIsAccepted(false);
          setServiceProvider(null);
        } else if (
          data.isAccepted ||
          [
            "Engineer Accepted",
            "Visit Scheduled",
            "Engineer Reached",
            "Diagnosis Done",
            "Work In Progress",
            "Repair Completed",
            "Completed",
          ].includes(data.status)
        ) {
          setIsAccepted(true);
          if (data.serviceProvider) setServiceProvider(data.serviceProvider);
        }
        loadBookingData();
      }
    });

    socket.on("tracking:update", (data) => {
      if (data?.serviceRequestId === serviceRequestId) {
        if (data.serviceProvider) {
          setIsAccepted(true);
          setServiceProvider(data.serviceProvider);
        }
        loadBookingData();
      }
    });

    return () => {
      socket.disconnect();
    };
  }, [serviceRequestId, bookingId]);

  const service = serviceParam || charged?.service || "Home Service";
  const category = categoryParam || charged?.category || "";
  const productType = productTypeParam || charged?.productType || "";
  const brand = brandParam || charged?.brand || "";
  const quantity = quantityParam || charged?.quantity || "1";
  const date = dateParam || charged?.date || "Today";
  const timeGroup = timeGroupParam || charged?.timeSlot || "09:00 AM";
  const totalPrice =
    totalPriceParam || (charged?.total != null ? String(charged.total) : "0");
  const advanceAmt =
    advanceAmtParam ||
    (charged?.advance != null ? String(charged.advance) : "0");

  // Time slot display
  const timeSlotDisplay = isInstant
    ? "Right Now (Instant ASAP Service)"
    : {
        Morning: "8 AM – 11 AM",
        Afternoon: "12 PM – 3 PM",
        Evening: "4 PM – 7 PM",
      }[timeGroup] || timeGroup;

  // Rows for the booking summary table — rendered 100% dynamically based on actual booked details
  const rows = [
    { Icon: Wrench, iconColor: "#9CA3AF", label: "Service", value: service },
  ];

  if (category && category.toLowerCase() !== "all") {
    rows.push({
      Icon: Package,
      iconColor: "#6366F1",
      label: "Category",
      value: category,
    });
  }

  if (productType && productType !== "—") {
    rows.push({
      Icon: Snowflake,
      iconColor: "#3B82F6",
      label: `${category ? category : "Appliance"} Type`,
      value: productType,
    });
  }

  if (brand && brand !== "—") {
    rows.push({
      Icon: Tag,
      iconColor: "#F59E0B",
      label: "Brand",
      value: brand,
    });
  }

  rows.push({
    Icon: Package,
    iconColor: "#F97316",
    label: "Quantity",
    value: `${quantity} ${quantity === "1" ? "Unit" : "Units"}`,
  });

  rows.push({
    Icon: CalendarDays,
    iconColor: "#6366F1",
    label: "Date",
    value: date,
  });
  rows.push({
    Icon: Clock,
    iconColor: "#EF4444",
    label: "Time Slot",
    value: timeSlotDisplay,
  });
  rows.push({
    Icon: Flame,
    iconColor: "#F97316",
    label: "Total Amount",
    value: formatRupees(totalPrice),
  });
  rows.push({
    Icon: CheckSquare,
    iconColor: "#22C55E",
    label: "Advance Paid",
    value: formatRupees(advanceAmt),
    valueColor: "#0B4EA2",
  });

  return (
    <div className="min-h-screen bg-[#F0F4FF] flex flex-col font-sans">
      <div className="flex-1 max-w-screen-2xl mx-auto w-full px-4 md:px-8 py-6 md:py-8 overflow-y-auto">
        {/* ── Hero Section ── */}
        <div className="bg-linear-to-b from-[#E8F0FF] to-[#F0F4FF] pt-8 md:pt-12 pb-6 flex flex-col items-center gap-3 px-4 rounded-3xl md:border md:border-blue-100/50 mb-6 shadow-xs">
          {/* Animated checkmark */}
          <div className="relative">
            {/* Sparkles */}
            <span className="absolute -top-3 -left-4 text-yellow-400 text-lg animate-pulse">
              ✦
            </span>
            <span className="absolute -top-2 right-0 text-blue-300 text-sm animate-pulse delay-75">
              ✦
            </span>
            <span className="absolute bottom-0 -right-5 text-yellow-300 text-sm animate-pulse delay-150">
              ✦
            </span>
            <div className="w-20 h-20 md:w-24 md:h-24 rounded-full bg-brand-blue flex items-center justify-center shadow-lg shadow-brand-blue/30">
              <svg
                viewBox="0 0 24 24"
                className="w-10 h-10 md:w-12 md:h-12 text-white"
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            </div>
          </div>

          <div className="text-center">
            <h1 className="text-[22px] md:text-3xl font-extrabold text-slate-900 leading-tight">
              Booking Confirmed!
            </h1>
            <p className="text-[12px] md:text-sm text-slate-500 font-medium mt-1">
              We've received your booking request and will be there on time.
            </p>
          </div>
        </div>

        {/* ── 5-Second Redirect Notice Banner ── */}
        <div className="bg-linear-to-r from-blue-600 via-indigo-600 to-blue-700 text-white rounded-2xl md:rounded-3xl p-4 md:p-5 shadow-md shadow-blue-500/20 mb-6 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 text-left w-full sm:w-auto">
            <div className="w-11 h-11 rounded-2xl bg-white/20 flex items-center justify-center shrink-0">
              <Radio className="w-6 h-6 text-white animate-pulse" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs md:text-sm font-black">
                  Searching Service Partner
                </span>
                <span className="text-[10px] font-extrabold bg-white/25 px-2.5 py-0.5 rounded-full animate-pulse">
                  Redirecting in {countdown}s
                </span>
              </div>
              <p className="text-[11px] md:text-xs text-blue-100 font-medium mt-0.5">
                We are searching and assigning the best service partner for your
                service.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 w-full sm:w-auto justify-between sm:justify-end">
            <div className="flex-1 sm:w-28 h-2 bg-white/20 rounded-full overflow-hidden">
              <div
                className="h-full bg-white rounded-full transition-all duration-1000 ease-linear"
                style={{ width: `${((5 - countdown) / 5) * 100}%` }}
              />
            </div>
            <button
              onClick={handleSearchNow}
              className="shrink-0 bg-white text-brand-blue font-extrabold text-xs px-4 py-2 rounded-xl shadow-xs hover:bg-blue-50 active:scale-95 transition-all flex items-center gap-1.5 cursor-pointer">
              <span>Search Now</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* 2-Column Responsive Layout */}
        <div className="flex flex-col md:grid md:grid-cols-12 md:gap-8 items-start">
          {/* Left Column: Details, Live Tracker & ServiceProvider */}
          <div className="w-full md:col-span-7 lg:col-span-8 flex flex-col gap-4 text-left">
            {/* ── Booking ID ── */}
            <div className="bg-white rounded-2xl md:rounded-3xl px-5 py-3.5 shadow-xs border border-slate-100 flex items-center justify-between">
              <span className="text-[11px] md:text-xs text-slate-500 font-semibold">
                Booking ID
              </span>
              <span className="text-[12px] md:text-sm font-extrabold text-slate-900 tracking-wider">
                {bookingId || "—"}
              </span>
            </div>

            {/* ── Booking Details Table ── */}
            <div className="bg-white rounded-2xl md:rounded-3xl shadow-xs border border-slate-100 overflow-hidden">
              {rows.map((row, i) => {
                const { Icon, iconColor, label, value, valueColor } = row;
                return (
                  <div
                    key={label}
                    className={`flex items-center gap-3.5 px-5 py-4 ${
                      i < rows.length - 1 ? "border-b border-slate-100" : ""
                    }`}>
                    <Icon
                      className="w-5 h-5 shrink-0"
                      style={{ color: iconColor }}
                      strokeWidth={1.8}
                    />
                    <span className="text-xs md:text-sm text-slate-500 font-medium flex-1">
                      {label}
                    </span>
                    <span
                      className="text-xs md:text-sm font-black"
                      style={{ color: valueColor || "#0F172A" }}>
                      {value}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* ── Instant Service Live Tracker ── */}
            {isInstant && (
              <div
                className={`text-white rounded-2xl md:rounded-3xl p-5 shadow-md transition-all duration-300 ${
                  isAccepted && serviceProvider
                    ? "bg-linear-to-r from-blue-700 to-indigo-700 shadow-blue-500/20"
                    : "bg-linear-to-r from-amber-500 to-orange-500 shadow-amber-500/20"
                }`}>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] md:text-xs font-black uppercase tracking-wider bg-white/20 px-3 py-1 rounded-full flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                    Live Express Dispatch
                  </span>
                  <span className="text-[11px] md:text-xs font-extrabold">
                    {isAccepted && serviceProvider
                      ? instantStatus === "EN_ROUTE"
                        ? "On The Way"
                        : "Service Provider Booked"
                      : "Looking for Nearby Tech..."}
                  </span>
                </div>
                <div className="flex items-center gap-3.5 mt-3">
                  <div className="w-11 h-11 rounded-2xl bg-white/20 flex items-center justify-center text-2xl font-bold shrink-0">
                    {isAccepted && serviceProvider ? <UserCheck className="w-5 h-5" aria-hidden="true" /> : <Clock className="w-5 h-5" aria-hidden="true" />}
                  </div>
                  <div className="flex-1">
                    <p className="text-xs md:text-sm font-black leading-tight">
                      {isAccepted && serviceProvider
                        ? `${serviceProvider.name || "Service Provider"} is on the way!`
                        : "Searching nearest certified service partner in your territory"}
                    </p>
                    <p className="text-[11px] text-white/90 font-medium mt-0.5">
                      {isAccepted && serviceProvider
                        ? "Estimated arrival: within 20-35 minutes"
                        : "Dispatching candidate by proximity • Nearest to farthest"}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* ── ServiceProvider Assignment State ── */}
            {isAccepted && serviceProvider ? (
              /* ── CONFIRMED & ACCEPTED STATE ── */
              <div className="bg-white rounded-2xl md:rounded-3xl shadow-md border-2 border-emerald-500/30 p-5 md:p-6 relative overflow-hidden transition-all duration-500">
                {/* Top Badge */}
                <div className="flex items-center justify-between border-b border-slate-100 pb-3.5 mb-4">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                    <span className="text-xs md:text-sm font-black text-emerald-700 uppercase tracking-wide">
                      {instantStatus === "EN_ROUTE"
                        ? "Service Provider On The Way"
                        : "Service Provider Booked for Your Service"}
                    </span>
                  </div>
                  <span className="text-[10px] md:text-xs bg-emerald-50 text-emerald-700 font-extrabold px-3 py-1 rounded-full border border-emerald-200 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    Accepted Service
                  </span>
                </div>

                <div className="flex items-center gap-4">
                  <div className="w-16 h-16 rounded-2xl bg-linear-to-br from-brand-blue to-[#1E88E5] flex items-center justify-center shrink-0 text-white text-2xl font-black shadow-lg shadow-blue-500/20 ring-4 ring-blue-50">
                    {(serviceProvider.name || "T").charAt(0).toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-base md:text-lg font-black text-slate-900 truncate">
                        {serviceProvider.name || "Certified Service Provider"}
                      </p>
                      <span className="text-[10px] bg-blue-50 text-brand-blue font-extrabold px-2 py-0.5 rounded-full border border-blue-200 shrink-0">
                        Verified Pro
                      </span>
                    </div>
                    <div className="flex items-center gap-2.5 mt-1">
                      <div className="flex items-center gap-1 bg-amber-50 px-2 py-0.5 rounded-lg border border-amber-200/60">
                        <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                        <span className="text-xs font-black text-amber-900">
                          {serviceProvider.rating || "4.8"}
                        </span>
                      </div>
                      <span className="text-xs text-slate-500 font-medium truncate">
                        {serviceProvider.specs?.[0] ||
                          categoryParam ||
                          "Appliance"}{" "}
                        Specialist
                      </span>
                    </div>
                  </div>
                  <button
                    onClick={handleCallServiceProvider}
                    disabled={callLoading}
                    title="Call Service Provider"
                    className="h-12 px-4 rounded-2xl bg-brand-blue text-white flex items-center gap-2 shrink-0 active:scale-95 transition-all shadow-md shadow-blue-900/20 hover:bg-[#1565C0] cursor-pointer">
                    <Phone className="w-4 h-4" />
                    <span className="hidden sm:inline text-xs font-bold">
                      Call
                    </span>
                  </button>
                </div>

                <div className="mt-4 pt-3.5 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <span className="text-slate-500 font-medium flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                    This serviceProvider is booked for your service and on the
                    way to your doorstep.
                  </span>
                  <span className="text-brand-blue font-black shrink-0">
                    {instantStatus === "EN_ROUTE"
                      ? "Driving to Location"
                      : "On the way"}
                  </span>
                </div>
              </div>
            ) : (
              /* ── SEARCHING PROMPT CARD ── */
              <div
                onClick={handleSearchNow}
                className="bg-linear-to-r from-blue-50 to-indigo-50 hover:from-blue-100 hover:to-indigo-100 rounded-2xl md:rounded-3xl border border-blue-200/80 p-5 md:p-6 text-left relative overflow-hidden transition-all cursor-pointer shadow-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <div className="relative flex items-center justify-center w-12 h-12 rounded-2xl bg-white border border-blue-200 shadow-xs shrink-0">
                      <span className="absolute w-full h-full rounded-2xl bg-blue-400/20 animate-ping" />
                      <Radio className="w-6 h-6 text-brand-blue animate-pulse" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping" />
                        <h3 className="text-sm md:text-base font-black text-slate-900">
                          Searching for Service Partner...
                        </h3>
                      </div>
                      <p className="text-xs text-slate-500 font-medium mt-0.5">
                        Redirecting to live partner radar in {countdown}s, or
                        tap here to view now.
                      </p>
                    </div>
                  </div>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleSearchNow();
                    }}
                    className="shrink-0 bg-brand-blue text-white px-4 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs hover:bg-[#1565C0] active:scale-95 transition-all cursor-pointer">
                    <span>View Search Radar</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Mobile Actions */}
            <div className="flex flex-col gap-3 md:hidden mt-2">
              <button
                onClick={handleSearchNow}
                className="w-full bg-brand-blue text-white font-extrabold py-4 rounded-2xl text-[15px] shadow-md shadow-brand-blue/25 hover:bg-[#1565C0] active:scale-[0.98] transition-all flex items-center justify-center gap-2 cursor-pointer">
                <Radio className="w-4 h-4 animate-pulse" />
                <span>Go to Search Screen</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                onClick={() => navigate("/my-bookings")}
                className="w-full bg-white text-slate-700 font-extrabold py-3.5 rounded-2xl text-[14px] border border-slate-200 hover:bg-slate-50 active:scale-[0.98] transition-all flex items-center justify-center gap-2 cursor-pointer">
                View My Bookings
              </button>

              <button
                onClick={() => navigate("/dashboard")}
                className="w-full text-center text-[13px] font-extrabold text-slate-600 hover:text-slate-900 transition-colors py-1 cursor-pointer">
                Go to Home
              </button>
            </div>

            {/* Mobile Bottom Trust Bar */}
            <div className="bg-white rounded-2xl shadow-xs border border-slate-100 px-4 py-3 md:hidden">
              <div className="grid grid-cols-4 gap-2">
                {[
                  { icon: UserCheck, label: "Verified\nService Partners" },
                  { icon: Wrench, label: "Genuine\nSpare Parts" },
                  { icon: ShieldCheck, label: "7-Day\nWarranty" },
                  { icon: Home, label: "Doorstep\nService" },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="flex flex-col items-center gap-1.5 text-center">
                    <item.icon className="w-5 h-5 text-brand-blue" aria-hidden="true" />
                    <span className="text-[9px] text-slate-500 font-semibold leading-tight whitespace-pre-line">
                      {item.label}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right Column: Desktop Actions & Trust Badges */}
          <div className="w-full md:col-span-5 lg:col-span-4 hidden md:flex flex-col gap-6 sticky top-24 text-left">
            {/* Desktop Actions Card */}
            <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-sm flex flex-col gap-4">
              <h2 className="text-sm font-black text-slate-900 border-b border-slate-100 pb-3">
                Next Steps
              </h2>

              <button
                onClick={handleSearchNow}
                className="w-full bg-brand-blue text-white font-black py-4 rounded-2xl text-sm shadow-md shadow-brand-blue/20 hover:bg-[#1565C0] active:scale-[0.98] transition-all flex items-center justify-center gap-2 cursor-pointer">
                <Radio className="w-4 h-4 animate-pulse" />
                <span>Go to Search Screen</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                onClick={() => navigate("/my-bookings")}
                className="w-full bg-white text-slate-700 font-bold py-3.5 rounded-2xl text-xs border border-slate-200 hover:bg-slate-50 active:scale-[0.98] transition-all flex items-center justify-center gap-2 cursor-pointer">
                View My Bookings
              </button>

              <button
                onClick={() => navigate("/dashboard")}
                className="w-full text-center text-xs font-bold text-slate-600 hover:text-slate-900 transition-colors py-2 rounded-xl hover:bg-slate-50 cursor-pointer">
                Go to Home
              </button>
            </div>

            {/* Desktop Trust Card */}
            <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-sm flex flex-col gap-4">
              <h3 className="text-xs font-black text-slate-400 uppercase tracking-wider">
                Service Assurances
              </h3>
              <div className="grid grid-cols-2 gap-4">
                {[
                  { icon: UserCheck, title: "Verified", sub: "Certified Experts" },
                  { icon: Wrench, title: "Genuine", sub: "Spare Parts" },
                  { icon: ShieldCheck, title: "7-Day", sub: "Job Warranty" },
                  { icon: Home, title: "Doorstep", sub: "Service Delivery" },
                ].map((item) => (
                  <div
                    key={item.title}
                    className="flex flex-col gap-1 p-3 bg-slate-50 rounded-2xl border border-slate-100">
                    <item.icon className="w-6 h-6 text-brand-blue" aria-hidden="true" />
                    <span className="text-xs font-black text-slate-900">
                      {item.title}
                    </span>
                    <span className="text-[10px] font-semibold text-slate-400 leading-tight">
                      {item.sub}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default BookingSuccess;
