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
};
export const navForFeatures = (features = []) => {
  const featureIndex = nav.findIndex(([name]) => name === "Features");
  const enabled = features
    .filter((feature) => feature.enabled)
    .map((feature) => moduleManifest[feature.module_key])
    .filter(Boolean);
  return [
    ...nav.slice(0, featureIndex),
    ...enabled.map((module) => [module.label, module.icon]),
    ...nav.slice(featureIndex),
  ];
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
