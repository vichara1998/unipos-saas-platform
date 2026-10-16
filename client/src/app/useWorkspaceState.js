import { useState } from "react";
import { active, syncLicenseClock } from "../utils.js";
import { api, cache, queue } from "../storage.js";
import { saveCachedAccount } from "./account.js";

export function useWorkspaceState(isAdmin, notify) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [products, setProducts] = useState([]);
  const [promos, setPromos] = useState([]);
  const [orders, setOrders] = useState([]);
  const [businesses, setBusinesses] = useState([]);
  const [stats, setStats] = useState(null);
  const [pending, setPending] = useState([]);
  const [features, setFeatures] = useState([]);

  async function load(account = user) {
    if (!account) return [];
    try {
      if (isAdmin) {
        const [loadedBusinesses, loadedStats] = await Promise.all([
          api("/admin/businesses"),
          api("/admin/revenue"),
        ]);
        setBusinesses(loadedBusinesses);
        setStats(loadedStats);
        return [];
      }

      const refreshedAccount = syncLicenseClock(await api("/account"));
      setUser(refreshedAccount);
      setFeatures([]);
      await saveCachedAccount(cache, refreshedAccount);
      let loadedFeatures = [];
      if (active(refreshedAccount)) {
        const [loadedProducts, loadedPromos, loadedOrders, featureResult] =
          await Promise.all([
            api("/products"),
            api("/promotions"),
            api("/orders"),
            api("/features"),
          ]);
        setProducts(loadedProducts);
        setPromos(loadedPromos);
        setOrders(loadedOrders);
        setFeatures(featureResult.modules);
        loadedFeatures = featureResult.modules;
        await cache.set(`catalog:${refreshedAccount.id}`, {
          products: loadedProducts,
          promos: loadedPromos,
        });
      }
      setPending(await queue.all(refreshedAccount.id));
      return loadedFeatures;
    } catch (error) {
      if (error.status === 401) {
        setUser(null);
        await cache.clear();
      }
      notify(error.message);
      return [];
    }
  }

  return {
    user,
    setUser,
    loading,
    setLoading,
    products,
    setProducts,
    promos,
    setPromos,
    orders,
    setOrders,
    businesses,
    stats,
    pending,
    setPending,
    features,
    setFeatures,
    load,
  };
}
