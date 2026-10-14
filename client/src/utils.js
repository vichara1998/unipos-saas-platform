import {
  LayoutDashboard,
  ShoppingBag,
  Package,
  Tag,
  Receipt,
  Layers,
  Settings,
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
