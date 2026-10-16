import { useEffect, useState } from "react";
import { CreditCard, ListChecks, Store } from "lucide-react";
import { moduleManifest, nav } from "../utils.js";

export const adminNav = [
  ["Businesses", Store],
  ["Revenue", CreditCard],
  ["Feature requests", ListChecks],
];

const adminPages = ["Businesses", "Revenue", "Feature requests"];

export function savedWorkspacePage(user, isAdmin, availableFeatures) {
  const defaultPage = isAdmin ? "Businesses" : "Overview";
  const key = `unipos:last-page:${isAdmin ? "admin" : user.id}`;
  const savedPage = localStorage.getItem(key);
  const availablePages = isAdmin
    ? adminPages
    : [
        ...nav.map(([name]) => name),
        ...availableFeatures
          .filter((feature) => feature.enabled)
          .map((feature) => moduleManifest[feature.module_key]?.page)
          .filter(Boolean),
      ];
  return availablePages.includes(savedPage) ? savedPage : defaultPage;
}

export function useNavigation(isAdmin, user) {
  const [page, setPage] = useState(isAdmin ? "Businesses" : "Overview");
  const [pageReady, setPageReady] = useState(false);
  const [mobile, setMobile] = useState(false);

  useEffect(() => {
    if (!pageReady || !user) return;
    localStorage.setItem(
      `unipos:last-page:${isAdmin ? "admin" : user.id}`,
      page,
    );
  }, [isAdmin, page, pageReady, user?.id]);

  function restorePage(account, features) {
    setPage(savedWorkspacePage(account, isAdmin, features));
    setPageReady(true);
  }

  function selectPage(nextPage) {
    setPage(nextPage);
    setMobile(false);
  }

  return {
    page,
    setPage,
    setPageReady,
    mobile,
    setMobile,
    restorePage,
    selectPage,
  };
}
