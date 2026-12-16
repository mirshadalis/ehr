"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createWalletClient, custom, getAddress, isAddressEqual } from "viem";
import type { Address, EIP1193Provider, Hex } from "viem";
import { baseSepolia } from "viem/chains";
import { toast } from "sonner";
import { ApiError, apiJson, jsonRequest } from "@/lib/ehr/api-url";
import { normalizeTag, type ActivityLogEntry } from "@/lib/ehr/activity-logs";
import { AppointmentWallet } from "@/lib/ehr/appointment-wallet";
import { DEMO_CREDENTIALS, DemoSandboxStore } from "@/lib/ehr/demo-store";
import type { DemoRole } from "@/lib/ehr/demo-store";
import { OwnerRecords } from "@/lib/ehr/owner-records";
import { BASE_SEPOLIA_CHAIN_ID } from "@/lib/ehr/wallet-encryption";
import { DEMO_COOKIE, isDemoRole } from "@/lib/ehr/route-access";

export type UserRole = "PATIENT" | "DOCTOR" | "ADMIN";
export type UserStatus = "PENDING" | "ACTIVE" | "SUSPENDED";

export type TrackedTxStatus = "submitted" | "mined" | "synced" | "failed";
export type TrackedTx = {
  hash: Hex;
  label: string;
  status: TrackedTxStatus;
  createdAt: number;
};

export type UserProfile = {
  wallet: Address;
  role: UserRole;
  name: string;
  status: UserStatus;
  publicKey?: string | null;
  registrationNumber?: string | null;
};

type MeResponse = {
  wallet: string;
  profile: UserProfile | null;
};

type EthereumProvider = EIP1193Provider & {
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, listener: (...args: unknown[]) => void) => void;
};

function readDemoCookie(): DemoRole | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(new RegExp(`(?:^|; )${DEMO_COOKIE}=([^;]*)`));
  const value = match ? decodeURIComponent(match[1]) : null;
  return isDemoRole(value) ? value : null;
}

function writeDemoCookie(role: DemoRole | null) {
  if (typeof document === "undefined") return;
  const secureAttr =
    typeof window !== "undefined" && window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = role
    ? `${DEMO_COOKIE}=${role}; path=/; SameSite=Lax${secureAttr}`
    : `${DEMO_COOKIE}=; path=/; Max-Age=0; SameSite=Lax${secureAttr}`;
}

function parseSafeTagOverrides(raw: string | null): Record<string, string[]> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const safe: Record<string, string[]> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
      if (Array.isArray(value)) {
        safe[key] = value
          .filter((item): item is string => typeof item === "string")
          .map((item) => normalizeTag(item))
          .filter(Boolean)
          .slice(0, 20);
      }
    }
    return safe;
  } catch {
    return {};
  }
}

interface EhrContextValue {
  isDemo: boolean;
  walletAvailable: boolean;
  provider: EIP1193Provider | null;
  connectedWallet: Address | null;
  sessionWallet: Address | null;
  walletMismatch: boolean;
  chainId: number | null;
  isBaseSepolia: boolean;
  profile: UserProfile | null;
  needsProfile: boolean;
  authenticated: boolean;
  canWriteChain: boolean;
  isActivePatient: boolean;
  isActiveDoctor: boolean;
  isActiveAdmin: boolean;
  loading: boolean;
  busy: boolean;
  authStep: string | null;
  error: string | null;
  sessionVersion: number;
  logVersion: number;
  transactions: TrackedTx[];
  trackTx: (hash: Hex, label: string, status?: TrackedTxStatus) => void;
  updateTxStatus: (hash: Hex, status: TrackedTxStatus) => void;
  clearTransactions: () => void;
  getDemoLogs: () => ActivityLogEntry[];
  addLogTag: (logId: string, tag: string) => string | null;
  removeLogTag: (logId: string, tag: string) => void;
  liveTagOverrides: Record<string, string[]>;
  ownerClient: OwnerRecords | null;
  appointmentWallet: AppointmentWallet | null;
  requestJson: <T = unknown>(path: string, init?: RequestInit) => Promise<T>;
  signInDemo: (email: string, password: string) => UserRole;
  switchDemoRole: (role: DemoRole) => void;
  resetDemo: () => void;
  connectAndSignIn: () => Promise<void>;
  switchToBaseSepolia: () => Promise<boolean>;
  refreshSession: () => Promise<void>;
  signOut: () => Promise<void>;
  registerProfile: (input: {
    role: "PATIENT" | "DOCTOR";
    name: string;
    registrationNumber?: string;
  }) => Promise<{ profile: UserProfile; txHash?: Hex | null; chainError?: string }>;
  retryDoctorOnChain: () => Promise<Hex | null>;
  clearError: () => void;
  handleApiError: (err: unknown) => string;
}

const EhrContext = createContext<EhrContextValue | null>(null);

function getInjectedProvider(): EthereumProvider | null {
  if (typeof window === "undefined") return null;
  const eth = (window as Window & { ethereum?: EthereumProvider }).ethereum;
  return eth ?? null;
}

function parseChainId(raw: unknown): number | null {
  if (typeof raw === "number") return raw;
  if (typeof raw === "string") {
    const parsed = raw.startsWith("0x") ? Number.parseInt(raw, 16) : Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function formatError(err: unknown): string {
  if (err instanceof Error) {
    const firstLine = err.message.split("\n")[0]?.trim();
    return firstLine || "Request failed";
  }
  return "Request failed";
}

export function EhrProvider({ children }: { children: React.ReactNode }) {
  const [provider, setProvider] = useState<EthereumProvider | null>(null);
  const [connectedWallet, setConnectedWallet] = useState<Address | null>(null);
  const [sessionWallet, setSessionWallet] = useState<Address | null>(null);
  const [chainId, setChainId] = useState<number | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [demoRole, setDemoRole] = useState<DemoRole | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [authStep, setAuthStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sessionVersion, setSessionVersion] = useState(0);
  const [logVersion, setLogVersion] = useState(0);
  const [transactions, setTransactions] = useState<TrackedTx[]>([]);
  const [demoStore, setDemoStore] = useState(() => new DemoSandboxStore());
  const [demoNameOverrides, setDemoNameOverrides] = useState<Partial<Record<DemoRole, string>>>({});
  const [liveTagOverrides, setLiveTagOverrides] = useState<Record<string, string[]>>(() => {
    if (typeof window === "undefined") return {};
    try {
      return parseSafeTagOverrides(window.localStorage.getItem("ehr_log_tags_v1"));
    } catch {
      return {};
    }
  });
  const mountedRef = useRef(true);

  const isDemo = demoRole !== null;
  const demoAccount = useMemo(
    () => (demoRole ? DEMO_CREDENTIALS.find((c) => c.role === demoRole) ?? null : null),
    [demoRole],
  );

  const effectiveSessionWallet = isDemo ? (demoAccount?.wallet ?? null) : sessionWallet;
  const effectiveProfile: UserProfile | null = useMemo(() => {
    if (isDemo && demoAccount) {
      return {
        wallet: demoAccount.wallet,
        role: demoAccount.role,
        name: demoNameOverrides[demoAccount.role] ?? demoAccount.name,
        status: "ACTIVE",
        registrationNumber: demoAccount.registrationNumber ?? null,
      };
    }
    return profile;
  }, [isDemo, demoAccount, demoNameOverrides, profile]);

  const walletAvailable = Boolean(provider);
  const isBaseSepolia = isDemo ? true : chainId === BASE_SEPOLIA_CHAIN_ID;
  const walletMismatch = isDemo
    ? false
    : Boolean(connectedWallet && sessionWallet && !isAddressEqual(connectedWallet, sessionWallet));
  const authenticated = isDemo ? true : Boolean(sessionWallet && !walletMismatch);
  const needsProfile = !isDemo && authenticated && profile === null;
  const canWriteChain = isDemo
    ? true
    : Boolean(authenticated && isBaseSepolia && provider && connectedWallet);
  const isActivePatient =
    authenticated && effectiveProfile?.role === "PATIENT" && effectiveProfile.status === "ACTIVE";
  const isActiveDoctor =
    authenticated && effectiveProfile?.role === "DOCTOR" && effectiveProfile.status === "ACTIVE";
  const isActiveAdmin =
    authenticated && effectiveProfile?.role === "ADMIN" && effectiveProfile.status === "ACTIVE";

  const clearError = useCallback(() => setError(null), []);
  const bumpSessionVersion = useCallback(() => {
    setTransactions([]);
    setSessionVersion((v) => v + 1);
  }, []);

  const trackTx = useCallback((hash: Hex, label: string, status: TrackedTxStatus = "mined") => {
    setTransactions((prev) => [
      { hash, label, status, createdAt: Date.now() },
      ...prev.filter((tx) => tx.hash.toLowerCase() !== hash.toLowerCase()),
    ].slice(0, 12));
  }, []);

  const updateTxStatus = useCallback((hash: Hex, status: TrackedTxStatus) => {
    setTransactions((prev) =>
      prev.map((tx) => (tx.hash.toLowerCase() === hash.toLowerCase() ? { ...tx, status } : tx)),
    );
  }, []);

  const clearTransactions = useCallback(() => setTransactions([]), []);

  const getDemoLogs = useCallback(() => [...demoStore.activityLogs], [demoStore]);

  const addLogTag = useCallback(
    (logId: string, rawTag: string): string | null => {
      const tag = normalizeTag(rawTag);
      if (!tag) return null;
      if (isDemo) {
        const added = demoStore.addLogTag(logId, tag);
        if (added) setLogVersion((v) => v + 1);
        return added;
      }
      setLiveTagOverrides((prev) => {
        const existing = prev[logId] ?? [];
        if (existing.includes(tag)) return prev;
        const next = { ...prev, [logId]: [...existing, tag] };
        try {
          window.localStorage.setItem("ehr_log_tags_v1", JSON.stringify(next));
        } catch {
          // Ignore storage quota errors
        }
        return next;
      });
      setLogVersion((v) => v + 1);
      return tag;
    },
    [isDemo, demoStore],
  );

  const removeLogTag = useCallback(
    (logId: string, tag: string) => {
      if (isDemo) {
        demoStore.removeLogTag(logId, tag);
        setLogVersion((v) => v + 1);
        return;
      }
      setLiveTagOverrides((prev) => {
        const existing = prev[logId] ?? [];
        const next = { ...prev, [logId]: existing.filter((t) => t !== tag) };
        try {
          window.localStorage.setItem("ehr_log_tags_v1", JSON.stringify(next));
        } catch {
          // Ignore storage quota errors
        }
        return next;
      });
      setLogVersion((v) => v + 1);
    },
    [isDemo, demoStore],
  );

  const refreshSession = useCallback(async () => {
    try {
      const me = await apiJson<MeResponse>("/me", { signal: AbortSignal.timeout(10_000) });
      if (!mountedRef.current) return;
      const checksummed = getAddress(me.wallet);
      setSessionWallet(checksummed);
      setProfile(
        me.profile
          ? {
              ...me.profile,
              wallet: getAddress(me.profile.wallet),
            }
          : null,
      );
    } catch (err) {
      if (!mountedRef.current) return;
      if (err instanceof ApiError && err.status === 401) {
        setSessionWallet(null);
        setProfile(null);
      }
    }
  }, []);

  const handleApiError = useCallback(
    (err: unknown): string => {
      if (!isDemo && err instanceof ApiError && err.status === 401) {
        setSessionWallet(null);
        setProfile(null);
        bumpSessionVersion();
        const message = "Session expired. Please sign in again.";
        setError(message);
        toast.error(message);
        return message;
      }
      return formatError(err);
    },
    [isDemo, bumpSessionVersion],
  );

  useEffect(() => {
    mountedRef.current = true;
    const eth = getInjectedProvider();

    async function init() {
      try {
        await Promise.resolve();
        const savedDemo = readDemoCookie();
        if (savedDemo && mountedRef.current) {
          // Demo sessions never wait on the staging API
          setDemoRole(savedDemo);
          setLoading(false);
        }
        if (eth) {
          const [accountsRes, chainRes] = await Promise.allSettled([
            eth.request({ method: "eth_accounts" }) as Promise<string[]>,
            eth.request({ method: "eth_chainId" }) as Promise<string>,
          ]);
          if (mountedRef.current) {
            setProvider(eth);
            if (accountsRes.status === "fulfilled" && accountsRes.value?.[0]) {
              setConnectedWallet(getAddress(accountsRes.value[0]));
            }
            if (chainRes.status === "fulfilled") {
              setChainId(parseChainId(chainRes.value));
            }
          }
        }
        if (!savedDemo) {
          const onOfflineRoute =
            typeof window !== "undefined" && window.location.pathname.startsWith("/test");
          if (!onOfflineRoute) {
            await refreshSession();
          }
        }
      } finally {
        if (mountedRef.current) setLoading(false);
      }
    }

    void init();
    return () => {
      mountedRef.current = false;
    };
  }, [refreshSession]);

  useEffect(() => {
    if (isDemo || !provider?.on || !provider?.removeListener) return;

    const onAccountsChanged = (accountsRaw: unknown) => {
      const accounts = Array.isArray(accountsRaw) ? (accountsRaw as string[]) : [];
      const next = accounts[0] ? getAddress(accounts[0]) : null;
      setConnectedWallet(next);
      bumpSessionVersion();
      setError(next ? null : "Wallet disconnected.");
    };

    const onChainChanged = (chainRaw: unknown) => {
      const nextChain = parseChainId(chainRaw);
      setChainId(nextChain);
      if (nextChain !== BASE_SEPOLIA_CHAIN_ID) {
        toast.warning("Switch to Base Sepolia for on-chain actions.");
      }
    };

    provider.on("accountsChanged", onAccountsChanged);
    provider.on("chainChanged", onChainChanged);
    return () => {
      provider.removeListener?.("accountsChanged", onAccountsChanged);
      provider.removeListener?.("chainChanged", onChainChanged);
    };
  }, [isDemo, provider, bumpSessionVersion]);

  const signInDemo = useCallback(
    (email: string, password: string): UserRole => {
      const match = DEMO_CREDENTIALS.find(
        (c) => c.email.toLowerCase() === email.trim().toLowerCase() && c.password === password,
      );
      if (!match) {
        throw new Error("Invalid demo email or password.");
      }
      writeDemoCookie(match.role);
      setDemoRole(match.role);
      setLoading(false);
      setError(null);
      bumpSessionVersion();
      toast.success(`Signed in as ${match.name}`);
      return match.role;
    },
    [bumpSessionVersion],
  );

  const switchDemoRole = useCallback(
    (role: DemoRole) => {
      writeDemoCookie(role);
      setDemoRole(role);
      bumpSessionVersion();
    },
    [bumpSessionVersion],
  );

  const resetDemo = useCallback(() => {
    setDemoStore(new DemoSandboxStore());
    setDemoNameOverrides({});
    setLogVersion((v) => v + 1);
    bumpSessionVersion();
    toast.success("Practice session reset");
  }, [bumpSessionVersion]);

  const switchToBaseSepolia = useCallback(async (): Promise<boolean> => {
    if (isDemo) return true;
    const eth = provider ?? getInjectedProvider();
    if (!eth) {
      setError("No wallet detected.");
      return false;
    }
    setBusy(true);
    setAuthStep("Switching network to Base Sepolia…");
    setError(null);
    try {
      const walletClient = createWalletClient({ chain: baseSepolia, transport: custom(eth) });
      try {
        await walletClient.switchChain({ id: BASE_SEPOLIA_CHAIN_ID });
      } catch (switchErr) {
        const code =
          (switchErr as { code?: number; cause?: { code?: number } })?.code ??
          (switchErr as { cause?: { code?: number } })?.cause?.code;
        if (code === 4902) {
          await walletClient.addChain({ chain: baseSepolia });
          await walletClient.switchChain({ id: BASE_SEPOLIA_CHAIN_ID });
        } else {
          throw switchErr;
        }
      }
      setChainId(BASE_SEPOLIA_CHAIN_ID);
      toast.success("Connected to Base Sepolia");
      return true;
    } catch {
      setError("Network switch declined. On-chain actions stay disabled until you switch.");
      return false;
    } finally {
      setBusy(false);
      setAuthStep(null);
    }
  }, [isDemo, provider]);

  const connectAndSignIn = useCallback(async () => {
    const eth = provider ?? getInjectedProvider();
    if (!eth) {
      const msg = "Install MetaMask or another browser wallet to sign in.";
      setError(msg);
      toast.error(msg);
      return;
    }
    setProvider(eth);
    setBusy(true);
    setError(null);
    try {
      setAuthStep("Connecting wallet…");
      const walletClient = createWalletClient({ chain: baseSepolia, transport: custom(eth) });
      const [accountRaw] = await walletClient.requestAddresses();
      if (!accountRaw) throw new Error("Select a wallet account.");
      const account = getAddress(accountRaw);
      setConnectedWallet(account);

      const currentChain = await walletClient.getChainId();
      setChainId(currentChain);
      if (currentChain !== BASE_SEPOLIA_CHAIN_ID) {
        try {
          await walletClient.switchChain({ id: BASE_SEPOLIA_CHAIN_ID });
          setChainId(BASE_SEPOLIA_CHAIN_ID);
        } catch (switchErr) {
          const code =
            (switchErr as { code?: number; cause?: { code?: number } })?.code ??
            (switchErr as { cause?: { code?: number } })?.cause?.code;
          if (code === 4902) {
            try {
              await walletClient.addChain({ chain: baseSepolia });
              await walletClient.switchChain({ id: BASE_SEPOLIA_CHAIN_ID });
              setChainId(BASE_SEPOLIA_CHAIN_ID);
            } catch {
              // Allow sign-in even if network switch was declined
            }
          }
        }
      }

      setAuthStep("Approve the sign-in message in your wallet (no gas fee)…");
      const { message } = await apiJson<{ message: string }>(
        `/auth/nonce?wallet=${encodeURIComponent(account)}`,
      );
      const signature = await walletClient.signMessage({ account, message });
      await apiJson("/auth/verify", jsonRequest("POST", { message, signature }));

      const me = await apiJson<MeResponse>("/me");
      writeDemoCookie(null);
      setDemoRole(null);
      setSessionWallet(getAddress(me.wallet));
      setProfile(
        me.profile
          ? {
              ...me.profile,
              wallet: getAddress(me.profile.wallet),
            }
          : null,
      );
      bumpSessionVersion();
      toast.success("Signed in");
    } catch (err) {
      const msg = formatError(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
      setAuthStep(null);
    }
  }, [provider, bumpSessionVersion]);

  const signOut = useCallback(async () => {
    if (isDemo) {
      writeDemoCookie(null);
      setDemoRole(null);
      bumpSessionVersion();
      toast.success("Exited demo session");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await apiJson("/auth/logout", jsonRequest("POST", {}));
    } catch {
      // Ignore already-expired session
    } finally {
      setSessionWallet(null);
      setProfile(null);
      bumpSessionVersion();
      setBusy(false);
      toast.success("Signed out");
    }
  }, [isDemo, bumpSessionVersion]);

  const ownerClient = useMemo(() => {
    if (isDemo && demoAccount) {
      return demoStore.createOwnerClient(demoAccount.wallet) as unknown as OwnerRecords;
    }
    if (!authenticated || !provider || !sessionWallet) return null;
    return new OwnerRecords(provider, sessionWallet);
  }, [isDemo, demoAccount, demoStore, authenticated, provider, sessionWallet]);

  const appointmentWallet = useMemo(() => {
    if (isDemo && demoAccount) {
      return demoStore.createAppointmentWallet(
        demoAccount.wallet,
      ) as unknown as AppointmentWallet;
    }
    if (!authenticated || !provider || !sessionWallet) return null;
    return new AppointmentWallet(provider, sessionWallet);
  }, [isDemo, demoAccount, demoStore, authenticated, provider, sessionWallet]);

  const requestJson = useCallback(
    async <T = unknown,>(path: string, init?: RequestInit): Promise<T> => {
      if (isDemo) {
        if (path === "/me" && init?.method === "PATCH" && demoRole && typeof init.body === "string") {
          try {
            const parsed = JSON.parse(init.body) as { name?: unknown };
            if (typeof parsed.name === "string" && parsed.name.trim()) {
              const nextName = parsed.name.trim();
              setDemoNameOverrides((prev) => ({ ...prev, [demoRole]: nextName }));
              if (demoAccount) {
                const doc = demoStore.doctors.find(
                  (d) => d.wallet.toLowerCase() === demoAccount.wallet.toLowerCase(),
                );
                if (doc) doc.name = nextName;
                demoStore.recordProfileUpdate(demoRole, demoAccount.wallet, nextName);
                setLogVersion((v) => v + 1);
              }
            }
          } catch {
            // Ignore non-JSON body
          }
        }
        const res = demoStore.handleApiJson<T>(path, init, demoAccount?.wallet);
        if (init?.method && init.method.toUpperCase() !== "GET") {
          setLogVersion((v) => v + 1);
        }
        return res;
      }
      return apiJson<T>(path, init);
    },
    [isDemo, demoRole, demoAccount, demoStore],
  );

  const registerProfile = useCallback(
    async (input: { role: "PATIENT" | "DOCTOR"; name: string; registrationNumber?: string }) => {
      setBusy(true);
      setError(null);
      try {
        const trimmedName = input.name.trim();
        if (!trimmedName || trimmedName.length > 120) {
          throw new Error("Name must be 1 to 120 characters.");
        }
        const payload: Record<string, string> = {
          role: input.role,
          name: trimmedName,
        };
        if (input.role === "DOCTOR") {
          const reg = input.registrationNumber?.trim() ?? "";
          if (!reg || reg.length > 80) {
            throw new Error("Registration number must be 1 to 80 characters.");
          }
          payload.registrationNumber = reg;
        }
        setAuthStep("Saving profile…");
        const created = await apiJson<UserProfile>("/me", jsonRequest("PATCH", payload));
        const normalized: UserProfile = {
          ...created,
          wallet: getAddress(created.wallet),
        };
        setProfile(normalized);

        if (normalized.role === "DOCTOR" && ownerClient) {
          setAuthStep("Confirm doctor application transaction in your wallet…");
          try {
            const txHash = await ownerClient.applyDoctor();
            toast.success("Application submitted. Approval updates after chain finality.");
            return { profile: normalized, txHash };
          } catch (chainErr) {
            const chainError = formatError(chainErr);
            toast.warning("Profile created, but transaction was declined. You can retry anytime.");
            return { profile: normalized, chainError };
          }
        }

        toast.success("Profile created");
        return { profile: normalized };
      } catch (err) {
        const msg = handleApiError(err);
        setError(msg);
        throw err;
      } finally {
        setBusy(false);
        setAuthStep(null);
      }
    },
    [ownerClient, handleApiError],
  );

  const retryDoctorOnChain = useCallback(async () => {
    if (!ownerClient) throw new Error("Sign in first.");
    setBusy(true);
    setError(null);
    setAuthStep("Confirm doctor application transaction in your wallet…");
    try {
      const txHash = await ownerClient.applyDoctor();
      toast.success(
        txHash ? "Application submitted on-chain." : "Already submitted on the registry.",
      );
      return txHash;
    } catch (err) {
      const msg = formatError(err);
      setError(msg);
      toast.error(msg);
      throw err;
    } finally {
      setBusy(false);
      setAuthStep(null);
    }
  }, [ownerClient]);

  const value = useMemo<EhrContextValue>(
    () => ({
      isDemo,
      walletAvailable,
      provider,
      connectedWallet,
      sessionWallet: effectiveSessionWallet,
      walletMismatch,
      chainId: isDemo ? BASE_SEPOLIA_CHAIN_ID : chainId,
      isBaseSepolia,
      profile: effectiveProfile,
      needsProfile,
      authenticated,
      canWriteChain,
      isActivePatient,
      isActiveDoctor,
      isActiveAdmin,
      loading,
      busy,
      authStep,
      error,
      sessionVersion,
      logVersion,
      transactions,
      trackTx,
      updateTxStatus,
      clearTransactions,
      getDemoLogs,
      addLogTag,
      removeLogTag,
      liveTagOverrides,
      ownerClient,
      appointmentWallet,
      requestJson,
      signInDemo,
      switchDemoRole,
      resetDemo,
      connectAndSignIn,
      switchToBaseSepolia,
      refreshSession: isDemo ? async () => {} : refreshSession,
      signOut,
      registerProfile,
      retryDoctorOnChain,
      clearError,
      handleApiError,
    }),
    [
      isDemo,
      walletAvailable,
      provider,
      connectedWallet,
      effectiveSessionWallet,
      walletMismatch,
      chainId,
      isBaseSepolia,
      effectiveProfile,
      needsProfile,
      authenticated,
      canWriteChain,
      isActivePatient,
      isActiveDoctor,
      isActiveAdmin,
      loading,
      busy,
      authStep,
      error,
      sessionVersion,
      logVersion,
      transactions,
      trackTx,
      updateTxStatus,
      clearTransactions,
      getDemoLogs,
      addLogTag,
      removeLogTag,
      liveTagOverrides,
      ownerClient,
      appointmentWallet,
      requestJson,
      signInDemo,
      switchDemoRole,
      resetDemo,
      connectAndSignIn,
      switchToBaseSepolia,
      refreshSession,
      signOut,
      registerProfile,
      retryDoctorOnChain,
      clearError,
      handleApiError,
    ],
  );

  return <EhrContext.Provider value={value}>{children}</EhrContext.Provider>;
}

export function useEhr() {
  const ctx = useContext(EhrContext);
  if (!ctx) throw new Error("useEhr must be used inside <EhrProvider>");
  return ctx;
}
