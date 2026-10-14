import {
  LayoutDashboard,
  ShoppingBag,
  Package,
  Tag,
  Receipt,
  Layers,
  Settings,
  Hotel,
  Utensils,
  Plane,
  Pill,
  Wrench,
  Dumbbell,
  Sparkles,
  Users,
  Store,
  MapPin,
} from "lucide-react";
export const nav = [
  ["Overview", LayoutDashboard],
  ["Point of sale", ShoppingBag],
  ["Products", Package],
  ["Promotions", Tag],
  ["Orders", Receipt],
  ["Features", Layers],
  ["Account", Settings],
];
export const moduleManifest = {
  hotel: { page: "Hotel", label: "Hotel", icon: Hotel },
  restaurant: { page: "Restaurant", label: "Restaurant", icon: Utensils },
  travel: { page: "Travel", label: "Travel", icon: Plane },
  pharmacy: { page: "Pharmacy", label: "Pharmacy", icon: Pill },
  repair: { page: "Repair", label: "Repair", icon: Wrench },
  fitness: { page: "Fitness", label: "Fitness", icon: Dumbbell },
  grocery_tools: {
    page: "Grocery operations",
    label: "Grocery operations",
    icon: Store,
  },
  salon: { page: "Salon", label: "Salon", icon: Sparkles },
  extra_users: { page: "Additional users", label: "Additional users", icon: Users },
  multi_location: {
    page: "Multiple locations",
    label: "Multiple locations",
    icon: MapPin,
  },
};
export const navForFeatures = (features = []) => {
  const seen = new Set();
  const services = features
    .filter((feature) => feature.enabled)
    .map((feature) => moduleManifest[feature.module_key])
    .filter(Boolean)
    .filter((module) => {
      if (seen.has(module.label)) return false;
      seen.add(module.label);
      return true;
    })
    .sort((a, b) => a.label.localeCompare(b.label));
  return {
    workspace: nav.filter(([name]) =>
      [
        "Overview",
        "Point of sale",
        "Products",
        "Promotions",
        "Orders",
      ].includes(name),
    ),
    services: services.map((module) => [module.label, module.icon]),
    management: nav.filter(([name]) => ["Features", "Account"].includes(name)),
  };
};
export const money = (n, c = "LKR") =>
  new Intl.NumberFormat("en", { style: "currency", currency: c }).format(
    n / 100,
  );
export const date = (d) =>
  d
    ? new Date(d).toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
      })
    : "—";
const licenseSessionKey = (userId) => `license-remaining:${userId}`;
export const syncLicenseClock = (u, usePersistedRemaining = false) => {
  let remaining = u.license_remaining_ms;
  if (usePersistedRemaining) {
    const persisted = Number(sessionStorage.getItem(licenseSessionKey(u.id)));
    if (Number.isFinite(persisted))
      remaining = Math.min(remaining, Math.max(0, persisted));
  }
  return {
    ...u,
    license_remaining_ms: remaining,
    license_clock_started_at: performance.now(),
  };
};
export const licenseRemainingMs = (u) => {
  if (
    !Number.isFinite(u?.license_remaining_ms) ||
    !Number.isFinite(u?.license_clock_started_at)
  )
    return 0;
  return Math.max(
    0,
    u.license_remaining_ms -
      Math.max(0, performance.now() - u.license_clock_started_at),
  );
};
export const persistLicenseRemaining = (u) => {
  if (!u?.id) return;
  sessionStorage.setItem(
    licenseSessionKey(u.id),
    String(Math.floor(licenseRemainingMs(u))),
  );
};
export const licenseRemaining = (u) => {
  const remaining = licenseRemainingMs(u);
  if (!remaining) return "Expired";
  const days = Math.floor(remaining / 86400000);
  const hours = Math.floor((remaining % 86400000) / 3600000);
  const minutes = Math.floor((remaining % 3600000) / 60000);
  return days
    ? `${days}d ${hours}h remaining`
    : `${hours}h ${minutes}m remaining`;
};
export const active = (u) =>
  u?.status === "active" && licenseRemainingMs(u) > 0;
