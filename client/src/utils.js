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
export const active = (u) =>
  u?.status === "active" && new Date(u.license_expiry) > new Date();
