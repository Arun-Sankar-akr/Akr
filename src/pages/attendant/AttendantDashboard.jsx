import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  ArrowUpRight,
  Banknote,
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  Clock,
  CreditCard,
  Eye,
  EyeOff,
  Hourglass,
  LogOut,
  Moon,
  Plus,
  ReceiptText,
  RefreshCw,
  Search,
  Smartphone,
  Sun,
  Target,
  Trophy,
  WalletCards,
  Zap,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from "firebase/firestore";
import { db } from "../../services/firebase";
import { useAuth } from "../../context/AuthContext";
import { useTransactions } from "../../hooks/useTransactions";
import { formatCurrency } from "../../utils/currency";
import { useRegisterProfit } from "../../utils/registerProfit";
import FloatingCalculator from "./FloatingCalculator";
import "./AttendantDashboard.css";

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

function getDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

/* How many past days are checked for a missing cash session. */
const GAP_LOOKBACK_DAYS = 30;

function parseDateKey(key) {
  const [year, month, day] = String(key).split("-").map(Number);
  return new Date(year, month - 1, day);
}

function formatGapDate(key) {
  return parseDateKey(key).toLocaleDateString("en-IN", {
    weekday: "long",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatTime(timestamp) {
  if (!timestamp) return "Just now";

  try {
    const date =
      typeof timestamp?.toDate === "function"
        ? timestamp.toDate()
        : new Date(timestamp);

    if (Number.isNaN(date.getTime())) {
      return "Recently";
    }

    return date.toLocaleTimeString("en-IN", {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "Recently";
  }
}

function getTransactionDate(transaction) {
  if (transaction?.createdAt) {
    if (typeof transaction.createdAt.toDate === "function") {
      return transaction.createdAt.toDate();
    }

    const parsed = new Date(transaction.createdAt);

    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }

  if (transaction?.dateKey) {
    const parsed = new Date(`${transaction.dateKey}T00:00:00`);

    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }

  return null;
}

function getTransactionTotal(transaction) {
  return Number(
    transaction?.total ??
      transaction?.amount ??
      transaction?.grandTotal ??
      0
  );
}

function getTransactionProfit(transaction) {
  return Number(transaction?.profit ?? transaction?.grossProfit ?? 0);
}

function getPaymentLabel(method) {
  const value = String(method || "cash").toLowerCase();

  if (value.includes("upi")) return "UPI";
  if (value.includes("card")) return "Card";
  if (value.includes("cash")) return "Cash";
  if (value.includes("bank")) return "Bank";
  if (value.includes("wallet")) return "Wallet";

  return method || "Cash";
}

function getPaymentIcon(method) {
  const label = getPaymentLabel(method);

  if (label === "UPI") return Smartphone;
  if (label === "Card") return CreditCard;
  if (label === "Bank") return Banknote;

  return WalletCards;
}

function getPaymentTone(method) {
  const label = getPaymentLabel(method);

  if (label === "UPI") return "upi";
  if (label === "Card") return "card";
  if (label === "Bank") return "bank";

  return "cash";
}

function getStatusKey(status) {
  const value = String(status || "completed").toLowerCase();

  if (value === "pending") return "pending";
  if (value === "cancelled" || value === "canceled") return "cancelled";

  return "completed";
}

function getGreeting() {
  const hour = new Date().getHours();

  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function formatAmount(value) {
  return Math.round(Number(value) || 0).toLocaleString("en-IN");
}

function formatCompact(value) {
  const number = Number(value) || 0;

  if (number >= 100000) return `₹${+(number / 100000).toFixed(1)}L`;
  if (number >= 1000) return `₹${+(number / 1000).toFixed(1)}K`;

  return `₹${Math.round(number)}`;
}

/* Round axis ceiling (1 / 2 / 2.5 / 5 / 10 x 10^n) so the top label is
 * always a clean number like the reference video (e.g. max 2.8K -> 5K). */
function getNiceMax(value) {
  const v = Math.max(Number(value) || 0, 1);
  const pow = Math.pow(10, Math.floor(Math.log10(v)));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * pow >= v) || 10;

  return step * pow;
}

const HOUR_START = 8;
const HOUR_END = 21;

function formatHour(hour) {
  const h = hour % 12 || 12;

  return `${h} ${hour < 12 ? "AM" : "PM"}`;
}

function formatSigned(value) {
  const number = Math.round(Number(value) || 0);
  const text = Math.abs(number).toLocaleString("en-IN");

  return number < 0 ? `-₹${text}` : `₹${text}`;
}

/*
 * Odometer-style number: every digit sits in a 0-9 strip and slides
 * to its value (like the reference video). Digits are keyed from the
 * right so a digit keeps its column when the number gets longer.
 */
function RollingNumber({ value, masked }) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const id = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(id);
  }, []);

  if (masked) return <span className="att-roll-mask">••••</span>;

  const chars = Math.abs(Math.round(Number(value) || 0))
    .toLocaleString("en-IN")
    .split("");

  return (
    <span className="att-roll" aria-label={String(Math.round(value || 0))}>
      {chars.map((char, index) => {
        const fromRight = chars.length - 1 - index;

        if (!/\d/.test(char)) {
          return (
            <span className="att-roll-sep" key={`s${fromRight}`} aria-hidden="true">
              {char}
            </span>
          );
        }

        const digit = ready ? Number(char) : 0;

        return (
          <span className="att-roll-digit" key={`d${fromRight}`} aria-hidden="true">
            <span
              className="att-roll-strip"
              style={{
                transform: `translateY(calc(var(--roll-h) * -${digit}))`,
                transitionDelay: `${Math.min(fromRight, 6) * 55}ms`,
              }}
            >
              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
                <span key={n}>{n}</span>
              ))}
            </span>
          </span>
        );
      })}
    </span>
  );
}

const WEEK_LABELS = ["M", "T", "W", "T", "F", "S", "S"];

const PAYMENT_ROWS = [
  { key: "cash", label: "Cash" },
  { key: "upi", label: "UPI" },
  { key: "card", label: "Card" },
];

const PAYMENT_FILTERS = [
  { key: "all", label: "All" },
  { key: "cash", label: "Cash" },
  { key: "upi", label: "UPI" },
  { key: "card", label: "Card" },
];

const QUICK_ACTIONS = [
  ["New bill", "/attendant/new-transaction", Plus],
  ["EB bill", "/attendant/eb", Zap],
  ["Transfer", "/attendant/money-transfer", ArrowLeftRight],
  ["Cash", "/attendant/cash", Banknote],
];

/* ------------------------------------------------------------------ */
/* component                                                           */
/* ------------------------------------------------------------------ */

export default function AttendantDashboard() {
  const { user, profile, logout, signOut } = useAuth();

  const {
    transactions: rawTransactions,
    loading,
    error,
  } = useTransactions(100);

  const navigate = useNavigate();

  const [search, setSearch] = useState("");
  const [paymentFilter, setPaymentFilter] = useState("all");
  const [hideAmounts, setHideAmounts] = useState(false);
  const [range, setRange] = useState("week"); // "week" | "month"

  // Profit = "Diff Without Credit" of the closed cash registers.
  const registerProfit = useRegisterProfit(user?.uid);

  const money = (value) => (hideAmounts ? "₹ ••••" : formatCurrency(value));

  /* ---- missing cash-session popup ----
   * A past day with NO cash session and NO holiday mark means the register
   * was not opened / closed that day. The attendant answers:
   *   1. Holiday -> saved in `cashHolidays`, never asked again for that day
   *   2. Forgot  -> opens Cash Register > Add Entry for that day
   * Only days from the first-ever session up to yesterday are checked
   * (max GAP_LOOKBACK_DAYS back), so a new account is never nagged. */
  const [sessionDays, setSessionDays] = useState(null); // string[] | null
  const [holidayDays, setHolidayDays] = useState(null); // string[] | null
  const [gapSaving, setGapSaving] = useState(false);
  const [gapSkipped, setGapSkipped] = useState([]);
  const [gapError, setGapError] = useState("");

  useEffect(() => {
    if (!user?.uid) return undefined;

    const sessionsQuery = query(
      collection(db, "cashRegisters"),
      where("attendantId", "==", user.uid)
    );
    const holidaysQuery = query(
      collection(db, "cashHolidays"),
      where("attendantId", "==", user.uid)
    );

    const stopSessions = onSnapshot(
      sessionsQuery,
      (snap) =>
        setSessionDays(
          snap.docs.map((item) => item.data().dateKey).filter(Boolean)
        ),
      (err) => {
        console.error("Cash session check failed:", err);
        setSessionDays([]);
      }
    );

    const stopHolidays = onSnapshot(
      holidaysQuery,
      (snap) =>
        setHolidayDays(
          snap.docs.map((item) => item.data().dateKey).filter(Boolean)
        ),
      (err) => {
        console.error("Holiday check failed:", err);
        setHolidayDays([]);
      }
    );

    return () => {
      stopSessions();
      stopHolidays();
    };
  }, [user?.uid]);

  const missingDays = useMemo(() => {
    if (!sessionDays || !holidayDays || sessionDays.length === 0) return [];

    const known = new Set([...sessionDays, ...holidayDays]);
    const first = [...sessionDays].sort()[0];

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const floor = new Date(today);
    floor.setDate(floor.getDate() - GAP_LOOKBACK_DAYS);

    const cursor = parseDateKey(first);
    if (cursor < floor) cursor.setTime(floor.getTime());

    const days = [];

    while (cursor < today) {
      const key = getDateKey(cursor);
      if (!known.has(key)) days.push(key);
      cursor.setDate(cursor.getDate() + 1);
    }

    return days;
  }, [sessionDays, holidayDays]);

  const pendingGaps = missingDays.filter((key) => !gapSkipped.includes(key));
  const gapDate = pendingGaps[0] || null;

  const handleGapHoliday = async () => {
    if (!gapDate || !user?.uid) return;

    setGapSaving(true);
    setGapError("");

    try {
      await setDoc(doc(db, "cashHolidays", `${user.uid}_${gapDate}`), {
        dateKey: gapDate,
        monthKey: gapDate.slice(0, 7),
        yearKey: gapDate.slice(0, 4),
        attendantId: user.uid,
        attendantName:
          profile?.name || profile?.displayName || user?.displayName || "Attendant",
        type: "holiday",
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      console.error("Save holiday failed:", err);
      setGapError(
        err?.code === "permission-denied"
          ? "You don't have permission to save this. Please contact the admin."
          : err?.message || "Unable to save the holiday."
      );
    } finally {
      setGapSaving(false);
    }
  };

  const handleGapForgot = () => {
    if (!gapDate) return;

    const target = gapDate;
    setGapError("");
    setGapSkipped((list) => [...list, target]);
    navigate("/attendant/cash", { state: { addEntryDate: target } });
  };

  const transactions = Array.isArray(rawTransactions) ? rawTransactions : [];

  /*
   * Filter by the logged-in attendant.
   * Supports both the new `attendantId` field and the older
   * `staffId` field so existing records continue to work.
   */
  const myTransactions = useMemo(() => {
    if (!user?.uid) return [];

    return transactions.filter((transaction) => {
      const transactionAttendant =
        transaction.attendantId || transaction.staffId;

      return transactionAttendant === user.uid;
    });
  }, [transactions, user?.uid]);

  const todayTransactions = useMemo(() => {
    const todayKey = getDateKey();

    return myTransactions.filter((transaction) => {
      if (transaction.dateKey) {
        return transaction.dateKey === todayKey;
      }

      const transactionDate = getTransactionDate(transaction);

      return transactionDate && getDateKey(transactionDate) === todayKey;
    });
  }, [myTransactions]);

  const totals = useMemo(() => {
    return todayTransactions.reduce(
      (acc, transaction) => {
        const total = getTransactionTotal(transaction);
        const profit = getTransactionProfit(transaction);
        const payment = getPaymentLabel(transaction.paymentMethod);

        acc.sales += total;
        acc.profit += profit;
        acc.transactions += 1;

        if (payment === "Cash") acc.cash += total;
        if (payment === "UPI") acc.upi += total;
        if (payment === "Card") acc.card += total;

        return acc;
      },
      {
        sales: 0,
        profit: 0,
        transactions: 0,
        cash: 0,
        upi: 0,
        card: 0,
      }
    );
  }, [todayTransactions]);

  /* ---------- week / month chart ---------- */
  const chart = useMemo(() => {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    let buckets = [];
    let bucketDays = 1;
    let elapsedDays = 1;

    if (range === "week") {
      const mondayOffset = (today.getDay() + 6) % 7;
      const start = new Date(today);
      start.setDate(today.getDate() - mondayOffset);

      buckets = WEEK_LABELS.map((label, index) => {
        const day = new Date(start);
        day.setDate(start.getDate() + index);

        return {
          label,
          fullLabel: day.toLocaleDateString("en-IN", {
            weekday: "short",
            day: "numeric",
            month: "short",
          }),
          showLabel: true,
          key: getDateKey(day),
          total: 0,
          future: day > today,
          current: index === mondayOffset,
        };
      });

      bucketDays = 1;
      elapsedDays = mondayOffset + 1;

      registerProfit.forEach((entry) => {
        const bucket = buckets.find((item) => item.key === entry.dateKey);

        if (bucket) bucket.total += entry.profit;
      });
    } else {
      const year = today.getFullYear();
      const month = today.getMonth();
      const daysInMonth = new Date(year, month + 1, 0).getDate();
      const todayDate = today.getDate();

      // one thin bar per day, labels on 1 / 8 / 15 / 22 / 29
      buckets = Array.from({ length: daysInMonth }, (_, index) => ({
        label: String(index + 1),
        fullLabel: new Date(year, month, index + 1).toLocaleDateString(
          "en-IN",
          { weekday: "short", day: "numeric", month: "short" }
        ),
        showLabel: index % 7 === 0,
        total: 0,
        future: index + 1 > todayDate,
        current: index + 1 === todayDate,
      }));

      bucketDays = 1;
      elapsedDays = todayDate;

      registerProfit.forEach((entry) => {
        const date = new Date(`${entry.dateKey}T00:00:00`);

        if (Number.isNaN(date.getTime())) return;
        if (date.getFullYear() !== year || date.getMonth() !== month) return;

        const bucket = buckets[date.getDate() - 1];

        if (bucket) bucket.total += entry.profit;
      });
    }

    const total = buckets.reduce((sum, bucket) => sum + bucket.total, 0);
    const dailyAverage = elapsedDays > 0 ? total / elapsedDays : 0;
    const limit = dailyAverage * bucketDays;
    const max = Math.max(...buckets.map((bucket) => bucket.total), 1);
    const axisMax = getNiceMax(max);

    const bars = buckets.map((bucket) => {
      const over =
        !bucket.current && limit > 0 && bucket.total > limit
          ? bucket.total - limit
          : 0;

      return {
        ...bucket,
        over,
        base: Math.max(bucket.total - over, 0),
        height: (Math.max(bucket.total, 0) / axisMax) * 100,
        loss: bucket.total < 0,
      };
    });

    return { bars, total, dailyAverage, max, axisMax, range };
  }, [registerProfit, range]);

  /* Bars collapse, then regrow when switching week <-> month (like the
   * reference video). Plain data updates swap in immediately. */
  const [plot, setPlot] = useState(chart);
  const [collapsing, setCollapsing] = useState(false);
  const plotRangeRef = useRef(range);

  useEffect(() => {
    if (plotRangeRef.current === range) {
      setPlot(chart);
      setCollapsing(false);
      return undefined;
    }

    plotRangeRef.current = range;
    setCollapsing(true);

    const timer = setTimeout(() => {
      setPlot(chart);
      setCollapsing(false);
    }, 280);

    return () => clearTimeout(timer);
  }, [chart, range]);

  /* ---- bar tooltip (hover on desktop, tap on touch) ---- */
  const [activeBar, setActiveBar] = useState(null);
  const pointerTypeRef = useRef("mouse");
  const plotRef = useRef(null);

  useEffect(() => {
    setActiveBar(null);
  }, [range]);

  useEffect(() => {
    if (activeBar === null) return undefined;

    const close = (event) => {
      if (plotRef.current && !plotRef.current.contains(event.target)) {
        setActiveBar(null);
      }
    };

    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [activeBar]);

  const handleBarClick = (index) => {
    if (pointerTypeRef.current === "mouse") {
      setActiveBar(index);
    } else {
      setActiveBar((current) => (current === index ? null : index));
    }
  };

  /* ---- light / dark mode (styles key off <html data-theme>) ---- */
  const [theme, setTheme] = useState(() => {
    if (typeof window === "undefined") return "light";

    const current = document.documentElement.getAttribute("data-theme");
    if (current === "dark" || current === "light") return current;

    try {
      const saved = localStorage.getItem("theme");
      if (saved === "dark" || saved === "light") return saved;
    } catch {
      /* storage unavailable */
    }

    return window.matchMedia?.("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  });

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);

    try {
      localStorage.setItem("theme", theme);
    } catch {
      /* storage unavailable */
    }
  }, [theme]);

  /* ---- profile menu (logout) ---- */
  const [menuOpen, setMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const profileRef = useRef(null);

  useEffect(() => {
    if (!menuOpen) return undefined;

    const close = (event) => {
      if (profileRef.current && !profileRef.current.contains(event.target)) {
        setMenuOpen(false);
      }
    };
    const onKey = (event) => {
      if (event.key === "Escape") setMenuOpen(false);
    };

    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const handleLogout = async () => {
    const doLogout = logout || signOut;

    if (typeof doLogout !== "function") {
      console.warn("useAuth() must expose logout() or signOut()");
      return;
    }

    try {
      setLoggingOut(true);
      await doLogout();
    } catch (err) {
      console.error("Logout failed", err);
      setLoggingOut(false);
    }
  };

  const todayProfit = useMemo(() => {
    const todayKey = getDateKey();

    return registerProfit
      .filter((entry) => entry.dateKey === todayKey)
      .reduce((sum, entry) => sum + entry.profit, 0);
  }, [registerProfit]);

  const filteredTransactions = useMemo(() => {
    const query = search.trim().toLowerCase();

    return [...todayTransactions]
      .sort((a, b) => {
        const dateA = getTransactionDate(a)?.getTime() || 0;
        const dateB = getTransactionDate(b)?.getTime() || 0;

        return dateB - dateA;
      })
      .filter((transaction) => {
        const payment = getPaymentLabel(transaction.paymentMethod);

        const matchesPayment =
          paymentFilter === "all" ||
          payment.toLowerCase() === paymentFilter.toLowerCase();

        if (!matchesPayment) return false;
        if (!query) return true;

        const invoice =
          transaction.invoiceNo ||
          transaction.invoiceNumber ||
          transaction.id ||
          "";

        const serviceText = Array.isArray(transaction.items)
          ? transaction.items
              .map((item) => item.serviceName || item.name || "")
              .join(" ")
          : "";

        return `${invoice} ${payment} ${serviceText}`
          .toLowerCase()
          .includes(query);
      });
  }, [todayTransactions, search, paymentFilter]);

  const paymentTotal = totals.cash + totals.upi + totals.card;

  /* ---------- today's insights ---------- */
  const insights = useMemo(() => {
    const hours = Array.from(
      { length: HOUR_END - HOUR_START + 1 },
      (_, index) => ({ hour: HOUR_START + index, count: 0 })
    );
    let pending = 0;

    todayTransactions.forEach((transaction) => {
      if (getStatusKey(transaction.status) === "pending") pending += 1;

      const date = getTransactionDate(transaction);

      if (!date || !transaction.createdAt) return;

      const hour = Math.min(Math.max(date.getHours(), HOUR_START), HOUR_END);

      hours[hour - HOUR_START].count += 1;
    });

    const peak = hours.reduce(
      (best, item) => (item.count > best.count ? item : best),
      { hour: null, count: 0 }
    );

    const best = chart.bars.reduce(
      (top, bar) => (!bar.future && bar.total > top.total ? bar : top),
      { total: 0 }
    );

    const average = chart.dailyAverage;
    const goalPercent =
      average > 0 ? Math.max(Math.round((todayProfit / average) * 100), 0) : 0;

    return {
      hours,
      pending,
      peak,
      best,
      maxCount: Math.max(peak.count, 1),
      avgBill:
        totals.transactions > 0 ? totals.sales / totals.transactions : 0,
      goalPercent,
    };
  }, [todayTransactions, chart, todayProfit, totals]);

  const currentHour = new Date().getHours();

  /* ---------- profit calendar ---------- */
  const [calMonth, setCalMonth] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [calSelected, setCalSelected] = useState(() => getDateKey());
  // slide direction for the month change animation: 1 next, -1 prev, 0 fade
  const [calDir, setCalDir] = useState(0);

  const calendar = useMemo(() => {
    const { year, month } = calMonth;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const lead = (new Date(year, month, 1).getDay() + 6) % 7; // Monday first
    const todayKey = getDateKey();

    const byDay = {};
    registerProfit.forEach((entry) => {
      byDay[entry.dateKey] = (byDay[entry.dateKey] || 0) + entry.profit;
    });

    const holidaySet = new Set(holidayDays || []);

    const days = Array.from({ length: daysInMonth }, (_, index) => {
      const date = new Date(year, month, index + 1);
      const key = getDateKey(date);

      return {
        key,
        day: index + 1,
        total: byDay[key] || 0,
        has: key in byDay,
        today: key === todayKey,
        future: key > todayKey,
        holiday: holidaySet.has(key),
        label: date.toLocaleDateString("en-IN", {
          weekday: "short",
          day: "numeric",
          month: "short",
        }),
      };
    });

    const max = Math.max(...days.map((d) => Math.abs(d.total)), 1);
    const total = days.reduce((sum, d) => sum + d.total, 0);
    const active = days.filter((d) => d.has && d.total !== 0).length;

    return {
      lead,
      trail: Math.max(42 - lead - daysInMonth, 0),
      days,
      max,
      total,
      active,
      title: new Date(year, month, 1).toLocaleDateString("en-IN", {
        month: "long",
        year: "numeric",
      }),
      isCurrent:
        year === new Date().getFullYear() && month === new Date().getMonth(),
    };
  }, [calMonth, registerProfit, holidayDays]);

  const shiftMonth = (delta) => {
    setCalDir(delta > 0 ? 1 : -1);
    setCalMonth(({ year, month }) => {
      const next = new Date(year, month + delta, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
    setCalSelected(null);
  };

  /* month / year picker: jump to any month of any year */
  const [calPickerOpen, setCalPickerOpen] = useState(false);
  const [calPickerYear, setCalPickerYear] = useState(() =>
    new Date().getFullYear()
  );

  const monthTotals = useMemo(() => {
    const map = {};

    registerProfit.forEach((entry) => {
      const key = String(entry.dateKey || "").slice(0, 7);

      if (key) map[key] = (map[key] || 0) + entry.profit;
    });

    return map;
  }, [registerProfit]);

  const togglePicker = () => {
    setCalDir(0);
    setCalPickerYear(calMonth.year);
    setCalPickerOpen((open) => !open);
  };

  const pickMonth = (month) => {
    setCalDir(
      calPickerYear * 12 + month >= calMonth.year * 12 + calMonth.month ? 1 : -1
    );
    setCalMonth({ year: calPickerYear, month });
    setCalSelected(null);
    setCalPickerOpen(false);
  };

  const goToday = () => {
    const now = new Date();

    setCalDir(
      now.getFullYear() * 12 + now.getMonth() >=
        calMonth.year * 12 + calMonth.month
        ? 1
        : -1
    );
    setCalMonth({ year: now.getFullYear(), month: now.getMonth() });
    setCalPickerYear(now.getFullYear());
    setCalSelected(getDateKey());
    setCalPickerOpen(false);
  };

  const calPicked = calendar.days.find((d) => d.key === calSelected) || null;

  const attendantName =
    profile?.name ||
    profile?.displayName ||
    user?.displayName ||
    "Attendant";

  const initials = attendantName
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();

  const hasFilters = Boolean(search) || paymentFilter !== "all";

  const heroLabel = range === "week" ? "Profit this week" : "Profit this month";

  return (
    <div className="attendant-dashboard">
      {/* ============ TOP BAR ============ */}
      <header className="att-top">
        <div className="att-brand">
          <span>{getGreeting()}</span>
          <strong>
            {attendantName}
            <i className="att-brand-dot" />
          </strong>
        </div>

        <div className="att-top-right">
          <button
            type="button"
            className="att-pill att-icon-pill"
            onClick={() => setHideAmounts((value) => !value)}
            aria-label={hideAmounts ? "Show amounts" : "Hide amounts"}
          >
            {hideAmounts ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>

          <button
            type="button"
            className="att-pill att-icon-pill att-theme-btn"
            onClick={() => setTheme((value) => (value === "dark" ? "light" : "dark"))}
            aria-label={
              theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
            }
            title={theme === "dark" ? "Light mode" : "Dark mode"}
          >
            <span className="att-theme-icon" key={theme}>
              {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
            </span>
          </button>

          <span className="att-pill att-date-pill">
            <span className="att-live-pulse" />
            {new Date().toLocaleDateString("en-IN", {
              day: "2-digit",
              month: "short",
            })}
          </span>

          <div className="att-profile" ref={profileRef}>
            <button
              type="button"
              className="att-avatar"
              aria-label="Account menu"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
            >
              {initials || "A"}
              <span className="att-online" />
            </button>

            {menuOpen && (
              <div className="att-menu" role="menu">
                <div className="att-menu-user">
                  <span className="att-menu-avatar">{initials || "A"}</span>
                  <div>
                    <strong>{attendantName}</strong>
                    <span>{user?.email || "Signed in"}</span>
                  </div>
                </div>

                <button
                  type="button"
                  role="menuitem"
                  className="att-menu-logout"
                  onClick={handleLogout}
                  disabled={loggingOut}
                >
                  <LogOut size={16} />
                  {loggingOut ? "Logging out…" : "Logout"}
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* ============ ERROR ============ */}
      {error && (
        <div className="att-alert error">
          <div className="att-alert-icon">!</div>

          <div>
            <strong>Unable to load transactions</strong>
            <span>Check your Firebase connection and Firestore permissions.</span>
          </div>
        </div>
      )}

      <div className="att-grid">
        {/* ---- left column ---- */}
        <div className="att-col att-col-left">
        {/* ============ HERO ============ */}
        <section className="att-card att-hero">
          <div className="att-hero-head">
            <span className="att-hero-label">{heroLabel}</span>

            <div
              className="att-toggle"
              role="tablist"
              aria-label="Range"
              data-range={range}
            >
              <span className="att-toggle-thumb" aria-hidden="true" />
              {["week", "month"].map((item) => (
                <button
                  key={item}
                  type="button"
                  role="tab"
                  aria-selected={range === item}
                  className={range === item ? "active" : ""}
                  onClick={() => setRange(item)}
                >
                  {item === "week" ? "Week" : "Month"}
                </button>
              ))}
            </div>
          </div>

          <div
            className={`att-hero-value${chart.total < 0 ? " neg" : ""}`}
          >
            {!hideAmounts && chart.total < 0 && (
              <span className="att-hero-sign">-</span>
            )}
            <span className="att-hero-cur">₹</span>
            <RollingNumber value={chart.total} masked={hideAmounts} />
          </div>

          <div className="att-hero-avg">
            Daily average{" "}
            <strong>
              {hideAmounts ? "₹ ••••" : formatSigned(chart.dailyAverage)}
            </strong>
          </div>

          {/* chart */}
          <div className="att-chart">
            <div className="att-chart-main">
              <div className="att-chart-grid" aria-hidden="true">
                <i />
                <i />
                <i />
              </div>

              <div
                ref={plotRef}
                className={`att-chart-plot ${plot.range}${
                  collapsing ? " collapsing" : ""
                }${activeBar !== null ? " has-active" : ""}`}
                key={plot.range}
              >
                {plot.bars.map((bar, index) => {
                  const ratio = index / Math.max(plot.bars.length - 1, 1);
                  const edge =
                    ratio < 0.18 ? " edge-start" : ratio > 0.82 ? " edge-end" : "";

                  return (
                  <div
                    className={`att-bar-col${
                      activeBar === index ? " active" : ""
                    }${edge}`}
                    key={`${bar.label}-${index}`}
                    style={{
                      "--i": index,
                      "--h": bar.total > 0 ? bar.height : 0,
                    }}
                    role="button"
                    tabIndex={0}
                    aria-label={`${bar.fullLabel}: ${
                      hideAmounts ? "hidden" : formatSigned(bar.total)
                    }`}
                    onPointerDown={(event) => {
                      pointerTypeRef.current = event.pointerType;
                    }}
                    onPointerEnter={(event) => {
                      if (event.pointerType === "mouse") setActiveBar(index);
                    }}
                    onPointerLeave={(event) => {
                      if (event.pointerType === "mouse") setActiveBar(null);
                    }}
                    onClick={() => handleBarClick(index)}
                    onFocus={() => setActiveBar(index)}
                    onBlur={() => setActiveBar(null)}
                  >
                    {activeBar === index && (
                      <div className="att-tip" role="tooltip">
                        <span className="att-tip-date">{bar.fullLabel}</span>
                        <strong
                          className={bar.total < 0 ? "neg" : ""}
                        >
                          {hideAmounts
                            ? "₹ ••••"
                            : bar.future
                              ? "No data yet"
                              : formatSigned(bar.total)}
                        </strong>
                        {!hideAmounts && !bar.future && bar.over > 0 && (
                          <span className="att-tip-note">Above daily average</span>
                        )}
                      </div>
                    )}

                    <div className="att-bar-track">
                      <div
                        className={`att-bar${bar.current ? " current" : ""}${
                          bar.total <= 0 ? " empty" : ""
                        }${bar.loss ? " loss" : ""}`}
                        style={{
                          height: bar.total > 0 ? `${bar.height}%` : undefined,
                        }}
                      >
                        {bar.base > 0 && (
                          <span
                            className="att-bar-base"
                            style={{ flexGrow: bar.base }}
                          />
                        )}
                        {bar.over > 0 && (
                          <span
                            className="att-bar-over"
                            style={{ flexGrow: bar.over }}
                          />
                        )}
                      </div>
                    </div>

                    {bar.showLabel && (
                      <span
                        className={`att-bar-label${
                          bar.current ? " current" : ""
                        }`}
                      >
                        {bar.label}
                      </span>
                    )}
                  </div>
                  );
                })}
              </div>
            </div>

            <div className="att-chart-axis" aria-hidden="true">
              <span>{hideAmounts ? "••" : formatCompact(plot.axisMax)}</span>
              <span>{hideAmounts ? "••" : formatCompact(plot.axisMax / 2)}</span>
              <span>0</span>
            </div>
          </div>

          <div className="att-legend">
            <span className="att-legend-swatch" />
            Striped part is above your daily average profit
          </div>

          <div className="att-stats">
            <div>
              <span>Today's profit</span>
              <strong className={todayProfit < 0 ? "neg" : "pos"}>
                {hideAmounts ? "₹ ••••" : formatSigned(todayProfit)}
              </strong>
            </div>

            <div>
              <span>Sales</span>
              <strong>{money(totals.sales)}</strong>
            </div>

            <div>
              <span>Bills</span>
              <strong>{totals.transactions}</strong>
            </div>
          </div>
        </section>

        {/* ============ QUICK ACTIONS ============ */}
        <section className="att-quick">
          {QUICK_ACTIONS.map(([label, to, Icon]) => (
            <Link to={to} className="att-quick-tile" key={to}>
              <span className="att-quick-icon">
                <Icon size={19} />
              </span>
              <span>{label}</span>
            </Link>
          ))}
        </section>

        {/* ============ TODAY'S INSIGHTS ============ */}
        <section className="att-card att-insights">
          <div className="att-payment-head">
            <h2>Today's insights</h2>
            <span>Live</span>
          </div>

          <div className="att-goal">
            <div className="att-goal-row">
              <span>
                <Target size={15} />
                Goal: daily average profit
              </span>
              <strong>
                {hideAmounts || chart.dailyAverage <= 0
                  ? "—"
                  : `${insights.goalPercent}%`}
              </strong>
            </div>

            <div className="att-goal-track" aria-hidden="true">
              <span
                className={insights.goalPercent >= 100 ? "done" : ""}
                style={{
                  width: `${hideAmounts ? 0 : Math.min(insights.goalPercent, 100)}%`,
                }}
              />
            </div>

            <p className="att-goal-note">
              {hideAmounts
                ? "Amounts hidden"
                : chart.dailyAverage <= 0
                  ? "Close a register to start tracking your goal"
                  : insights.goalPercent >= 100
                    ? "You've beaten your daily average"
                    : `${formatSigned(
                        Math.max(chart.dailyAverage - todayProfit, 0)
                      )} more to reach your daily average`}
            </p>
          </div>

          <div className="att-insight-grid">
            <div className="att-insight">
              <span className="att-insight-icon">
                <ReceiptText size={16} />
              </span>
              <span>Avg bill</span>
              <strong>{money(insights.avgBill)}</strong>
            </div>

            <div className="att-insight">
              <span className="att-insight-icon">
                <Hourglass size={16} />
              </span>
              <span>Pending bills</span>
              <strong>{insights.pending}</strong>
            </div>

            <div className="att-insight">
              <span className="att-insight-icon">
                <Clock size={16} />
              </span>
              <span>Peak hour</span>
              <strong>
                {insights.peak.hour === null
                  ? "—"
                  : formatHour(insights.peak.hour)}
              </strong>
            </div>

            <div className="att-insight">
              <span className="att-insight-icon">
                <Trophy size={16} />
              </span>
              <span>Best {range === "week" ? "day this week" : "day this month"}</span>
              <strong>
                {insights.best.total > 0
                  ? hideAmounts
                    ? "₹ ••••"
                    : formatSigned(insights.best.total)
                  : "—"}
              </strong>
              {insights.best.total > 0 && (
                <em>{insights.best.fullLabel}</em>
              )}
            </div>
          </div>

          <div className="att-hours">
            <div className="att-hours-bars">
              {insights.peak.count === 0 && (
                <span className="att-hours-empty">No bills yet today</span>
              )}
              {insights.hours.map((item) => (
                <span
                  key={item.hour}
                  className={`att-hours-bar${
                    item.hour === currentHour ? " now" : ""
                  }${item.count === 0 ? " empty" : ""}`}
                  style={{
                    height:
                      item.count > 0
                        ? `${Math.max((item.count / insights.maxCount) * 100, 16)}%`
                        : undefined,
                  }}
                  title={`${formatHour(item.hour)} · ${item.count} bill${
                    item.count === 1 ? "" : "s"
                  }`}
                />
              ))}
            </div>
            <div className="att-hours-axis">
              <span>{formatHour(HOUR_START)}</span>
              <span>Bills by hour</span>
              <span>{formatHour(HOUR_END)}</span>
            </div>
          </div>
        </section>

        </div>

        {/* ---- right column ---- */}
        <div className="att-col att-col-right">
        {/* ============ LATEST ============ */}
        <section className="att-card att-latest">
          <div className="att-latest-head">
            <h2>Latest</h2>

            <Link to="/attendant/transactions" className="att-text-link">
              All transactions
              <ArrowUpRight size={14} />
            </Link>
          </div>

          <div className="att-toolbar">
            <div className="att-search">
              <Search size={16} />

              <input
                type="text"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search invoice or service"
              />

              {search && (
                <button
                  type="button"
                  className="att-search-clear"
                  onClick={() => setSearch("")}
                  aria-label="Clear search"
                >
                  ×
                </button>
              )}
            </div>

            <div className="att-chips">
              {PAYMENT_FILTERS.map(({ key, label }) => (
                <button
                  key={key}
                  type="button"
                  className={paymentFilter === key ? "active" : ""}
                  onClick={() => setPaymentFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="att-day-row">
            <span>Today</span>
            <em>
              {hideAmounts ? "₹ ••••" : formatCurrency(totals.sales)} collected
            </em>
          </div>

          {loading && (
            <div className="att-loading">
              <div className="att-spinner">
                <RefreshCw size={18} />
              </div>

              <div>
                <strong>Loading activity</strong>
                <span>Syncing with Firebase...</span>
              </div>
            </div>
          )}

          {!loading && !error && filteredTransactions.length === 0 && (
            <div className="att-empty">
              <div className="att-empty-icon">
                <ReceiptText size={22} />
              </div>

              <h3>
                {hasFilters ? "No matching transactions" : "No transactions yet"}
              </h3>

              <p>
                {hasFilters
                  ? "Try changing your search or payment filter."
                  : "Your completed bills will appear here automatically."}
              </p>

              {!hasFilters && (
                <Link to="/attendant/new-transaction" className="att-empty-btn">
                  <Plus size={16} />
                  Create first bill
                </Link>
              )}
            </div>
          )}

          {!loading && filteredTransactions.length > 0 && (
            <div className="att-transaction-list">
              {filteredTransactions.slice(0, 8).map((transaction) => {
                const total = getTransactionTotal(transaction);
                const payment = getPaymentLabel(transaction.paymentMethod);
                const PaymentIcon = getPaymentIcon(payment);
                const tone = getPaymentTone(payment);
                const status = getStatusKey(transaction.status);

                const invoice =
                  transaction.invoiceNo ||
                  transaction.invoiceNumber ||
                  `#${String(transaction.id || "").slice(0, 8)}`;

                const serviceNames = Array.isArray(transaction.items)
                  ? transaction.items
                      .slice(0, 2)
                      .map((item) => item.serviceName || item.name || "Service")
                      .join(", ")
                  : "Shop service";

                return (
                  <div className="att-transaction-row" key={transaction.id}>
                    <div className={`att-tx-icon ${tone}`}>
                      <PaymentIcon size={18} />
                    </div>

                    <div className="att-tx-main">
                      <strong className="att-tx-name">
                        {serviceNames || "Shop service"}
                      </strong>

                      <span className="att-tx-sub">
                        {payment} · {invoice} · {formatTime(transaction.createdAt)}
                      </span>
                    </div>

                    <div className="att-tx-right">
                      <strong className={`att-tx-amount ${status}`}>
                        {hideAmounts ? "₹ ••••" : `+${formatCurrency(total)}`}
                      </strong>

                      {status !== "completed" && (
                        <span className={`att-tx-status ${status}`}>
                          {status === "pending" ? "Pending" : "Cancelled"}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {!loading && filteredTransactions.length > 8 && (
            <Link to="/attendant/transactions" className="att-view-more">
              View all today's transactions
              <ArrowUpRight size={15} />
            </Link>
          )}
        </section>

        {/* ============ PAYMENT OVERVIEW ============ */}
        <section className="att-card att-payment">
          <div className="att-payment-head">
            <h2>Payment overview</h2>
            <span>Today</span>
          </div>

          <div className="att-payment-total">{money(totals.sales)}</div>

          <div className="att-payment-split" aria-hidden="true">
            {PAYMENT_ROWS.map(({ key }) => (
              <span
                key={key}
                className={key}
                style={{
                  width:
                    paymentTotal > 0
                      ? `${(totals[key] / paymentTotal) * 100}%`
                      : "0%",
                }}
              />
            ))}
          </div>

          <div className="att-payment-items">
            {PAYMENT_ROWS.map(({ key, label }) => {
              const percent =
                paymentTotal > 0
                  ? Math.round((totals[key] / paymentTotal) * 100)
                  : 0;

              return (
                <div className="att-payment-item" key={key}>
                  <span className={`att-payment-dot ${key}`} />
                  <span className="att-payment-name">
                    {label}
                    <em>{percent}%</em>
                  </span>
                  <strong>{money(totals[key])}</strong>
                </div>
              );
            })}
          </div>
        </section>
        {/* ============ PROFIT CALENDAR ============ */}
        <section
          className="att-card att-calendar"
          data-dir={calDir > 0 ? "next" : calDir < 0 ? "prev" : "none"}
        >
          <div className="att-payment-head">
            <h2>Profit calendar</h2>

            <div className="att-cal-nav">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                aria-label="Previous month"
              >
                <ChevronLeft size={16} />
              </button>

              <button
                type="button"
                className="att-cal-title"
                onClick={togglePicker}
                aria-expanded={calPickerOpen}
                aria-label="Choose month and year"
              >
                <span className="att-cal-title-text" key={calendar.title}>
                  {calendar.title}
                </span>
              </button>

              <button
                type="button"
                onClick={() => shiftMonth(1)}
                aria-label="Next month"
              >
                <ChevronRight size={16} />
              </button>
            </div>

            {!calendar.isCurrent && (
              <button type="button" className="att-cal-today" onClick={goToday}>
                Today
              </button>
            )}
          </div>

          {calPickerOpen ? (
            <div className="att-cal-picker">
              <div className="att-cal-year">
                <button
                  type="button"
                  onClick={() => setCalPickerYear((y) => y - 1)}
                  aria-label="Previous year"
                >
                  <ChevronLeft size={16} />
                </button>
                <strong>{calPickerYear}</strong>
                <button
                  type="button"
                  onClick={() => setCalPickerYear((y) => y + 1)}
                  aria-label="Next year"
                >
                  <ChevronRight size={16} />
                </button>
              </div>

              <div className="att-cal-months">
                {Array.from({ length: 12 }, (_, month) => {
                  const key = `${calPickerYear}-${String(month + 1).padStart(2, "0")}`;
                  const total = monthTotals[key];
                  const now = new Date();

                  return (
                    <button
                      type="button"
                      key={key}
                      className={`att-cal-month${
                        calMonth.year === calPickerYear && calMonth.month === month
                          ? " selected"
                          : ""
                      }${
                        now.getFullYear() === calPickerYear &&
                        now.getMonth() === month
                          ? " today"
                          : ""
                      }${total !== undefined ? " has" : ""}`}
                      onClick={() => pickMonth(month)}
                    >
                      <span>
                        {new Date(calPickerYear, month, 1).toLocaleDateString(
                          "en-IN",
                          { month: "short" }
                        )}
                      </span>
                      {total !== undefined && (
                        <em className={total < 0 ? "neg" : ""}>
                          {hideAmounts ? "••" : formatCompact(total)}
                        </em>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div
              className="att-cal-body"
              key={`${calMonth.year}-${calMonth.month}`}
            >
          <div className="att-cal-week" aria-hidden="true">
            {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
              <span key={i}>{d}</span>
            ))}
          </div>

          <div className="att-cal-grid">
            {Array.from({ length: calendar.lead }, (_, i) => (
              <span key={`b${i}`} className="att-cal-blank" />
            ))}

            {calendar.days.map((d, dayIndex) => (
              <button
                type="button"
                key={d.key}
                className={`att-cal-day${d.today ? " today" : ""}${
                  d.key === calSelected ? " selected" : ""
                }${d.total < 0 ? " loss" : ""}${d.future ? " future" : ""}${
                  d.has && d.total !== 0 ? " has" : ""
                }${d.holiday ? " holiday" : ""}`}
                style={{
                  "--lvl": Math.abs(d.total) / calendar.max,
                  "--d": dayIndex,
                }}
                onClick={() =>
                  setCalSelected((cur) => (cur === d.key ? null : d.key))
                }
                title={d.holiday ? "Holiday - shop closed" : undefined}
                aria-label={`${d.label}: ${
                  d.holiday
                    ? "holiday"
                    : hideAmounts
                      ? "hidden"
                      : formatSigned(d.total)
                }`}
              >
                {d.day}
              </button>
            ))}

            {Array.from({ length: calendar.trail }, (_, i) => (
              <span key={`t${i}`} className="att-cal-blank" />
            ))}
          </div>

          <div className="att-cal-foot">
            <div>
              <span>{calPicked ? calPicked.label : "Month total"}</span>
              <strong
                className={
                  (calPicked ? calPicked.total : calendar.total) < 0 ? "neg" : ""
                }
              >
                {hideAmounts
                  ? "₹ ••••"
                  : calPicked
                    ? calPicked.holiday && calPicked.total === 0
                      ? "Holiday"
                      : calPicked.future
                      ? "No data yet"
                      : formatSigned(calPicked.total)
                    : formatSigned(calendar.total)}
              </strong>
            </div>

            <div>
              <span>Active days</span>
              <strong>{calendar.active}</strong>
            </div>
          </div>
            </div>
          )}
        </section>

        </div>
      </div>

      {/* MISSING CASH SESSION POPUP */}
      {gapDate && (
        <div className="att-gap-overlay" role="dialog" aria-modal="true" aria-labelledby="att-gap-title">
          <div className="att-gap-modal">
            <div className="att-gap-icon">
              <CalendarDays size={24} />
            </div>

            {pendingGaps.length > 1 && (
              <span className="att-gap-count">
                {pendingGaps.length} days to check
              </span>
            )}

            <h3 id="att-gap-title">Cash history not entered</h3>

            <p>
              The cash register was not opened / closed on{" "}
              <strong>{formatGapDate(gapDate)}</strong>.
              <br />
              Did you forget?
            </p>

            {gapError && (
              <p className="att-gap-error" role="alert">
                {gapError}
              </p>
            )}

            <div className="att-gap-actions">
              <button
                type="button"
                className="att-gap-btn holiday"
                onClick={handleGapHoliday}
                disabled={gapSaving}
              >
                <Sun size={17} />
                <span>
                  <b>1. Holiday</b>
                  <small>Shop was closed</small>
                </span>
              </button>

              <button
                type="button"
                className="att-gap-btn forgot"
                onClick={handleGapForgot}
                disabled={gapSaving}
              >
                <Clock size={17} />
                <span>
                  <b>2. Forgot</b>
                  <small>Add the entry now</small>
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* FLOATING CALCULATOR */}
      <FloatingCalculator />
    </div>
  );
}