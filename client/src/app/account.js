import { syncLicenseClock } from "../utils.js";

export async function saveCachedAccount(cache, account) {
  const cachedAccount = { ...account };
  delete cachedAccount.license_clock_started_at;
  await cache.set(`account:${account.id}`, cachedAccount);
  await cache.set("active-account-id", account.id);
  await cache.set("account", cachedAccount);
}

export async function getCachedAccount(cache) {
  const accountId = await cache.get("active-account-id");
  if (accountId != null) {
    const account = await cache.get(`account:${accountId}`);
    if (account) return account;
  }
  // Read the pre-account-scoped cache key for existing installations.
  return cache.get("account");
}

export async function restoreCachedAccount(cache) {
  const account = await getCachedAccount(cache);
  return account ? syncLicenseClock(account, true) : null;
}

export async function logoutAccount({ isAdmin, api, cache }) {
  await api(isAdmin ? "/admin/logout" : "/auth/logout", {});
  // cache.clear() deliberately leaves queued orders intact.
  await cache.clear();
}
