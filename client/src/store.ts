// Local data layer for the standalone build.
//
// In the hosted Muse Space this tool runs on, the tracker records are
// stored server-side per user. This standalone package has no server, so
// the same records are kept in the browser's localStorage instead — same
// fields, same validation limits, same flows (categories, certifications,
// PBQs, renew, log attempt). Data never leaves the device; clearing the
// browser's site data clears the tracker.
//
// Renewal status is computed from dates, exactly like the hosted version's
// refresh: days remaining until expiry, bucketed as current (more than 90
// days left), due soon (90 days or fewer, but not yet expired), or expired
// (expiry date has passed). A certification with no expiry date is reported
// as "no expiry". The "last checked" stamp records when the user last ran
// the refresh; the hosted version also refreshes on a daily schedule,
// which a static page cannot do — the computation itself is live on every
// view either way.

export const WORKFLOWS = ["active", "renewing", "renewed", "lapsed", "retired"] as const;
export const PBQ_STATUSES = ["not_started", "practicing", "confident", "mastered"] as const;
export const DIFFICULTIES = ["", "easy", "medium", "hard"] as const;

export type Workflow = (typeof WORKFLOWS)[number];
export type PbqStatus = (typeof PBQ_STATUSES)[number];
export type Difficulty = (typeof DIFFICULTIES)[number];
export type RenewalStatus = "current" | "due_soon" | "expired" | "no_expiry";

export interface Category {
  id: number;
  name: string;
  isDemo: boolean;
}

export interface CertificationInput {
  name: string;
  issuer: string;
  credentialId: string;
  issuedDate: string | null;
  expiryDate: string | null;
  creditsEarned: number | null;
  creditsRequired: number | null;
  creditLabel: string;
  renewalFee: string;
  portalUrl: string;
  renewalWindow: string;
  renewalSteps: string;
  categoryId: number | null;
  notes: string;
  workflow: Workflow;
}

export interface Certification extends CertificationInput {
  id: number;
  isDemo: boolean;
  createdAt: string;
}

export interface CertificationView extends Certification {
  daysRemaining: number | null;
  renewalStatus: RenewalStatus;
}

export interface PbqInput {
  title: string;
  certification: string;
  category: string;
  difficulty: Difficulty;
  status: PbqStatus;
  attempts: number;
  lastScore: number | null;
  bestScore: number | null;
  lastPracticed: string | null;
  nextReview: string | null;
  resourceUrl: string;
  retakePlan: string;
  notes: string;
}

export interface Pbq extends PbqInput {
  id: number;
  isDemo: boolean;
  createdAt: string;
}

export interface TrackerState {
  categories: Category[];
  certifications: CertificationView[];
  pbqs: Pbq[];
  lastCheckedAt: string | null;
}

// --- Renewal status model ---------------------------------------------------

export const DUE_SOON_DAYS = 90;

function parseDateOnly(value: string): Date {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y!, (m ?? 1) - 1, d ?? 1);
}

function todayOnly(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

export function daysRemaining(expiryDate: string | null, now: Date = new Date()): number | null {
  if (!expiryDate) return null;
  const ms = parseDateOnly(expiryDate).getTime() - todayOnly(now).getTime();
  return Math.round(ms / 86_400_000);
}

export function renewalStatusFor(expiryDate: string | null, now: Date = new Date()): RenewalStatus {
  const days = daysRemaining(expiryDate, now);
  if (days === null) return "no_expiry";
  if (days < 0) return "expired";
  if (days <= DUE_SOON_DAYS) return "due_soon";
  return "current";
}

function toView(row: Certification): CertificationView {
  return { ...row, daysRemaining: daysRemaining(row.expiryDate), renewalStatus: renewalStatusFor(row.expiryDate) };
}

// --- Persistence --------------------------------------------------------------

const STORAGE_KEY = "certification-tracker:v1";

interface Persisted {
  categories: Category[];
  certifications: Certification[];
  pbqs: Pbq[];
  lastCheckedAt: string | null;
  nextCategoryId: number;
  nextCertId: number;
  nextPbqId: number;
}

const EMPTY: Persisted = {
  categories: [],
  certifications: [],
  pbqs: [],
  lastCheckedAt: null,
  nextCategoryId: 1,
  nextCertId: 1,
  nextPbqId: 1,
};

function load(): Persisted {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(EMPTY);
    const parsed = JSON.parse(raw) as Partial<Persisted>;
    return {
      categories: Array.isArray(parsed.categories) ? parsed.categories : [],
      certifications: Array.isArray(parsed.certifications) ? parsed.certifications : [],
      pbqs: Array.isArray(parsed.pbqs) ? parsed.pbqs : [],
      lastCheckedAt: typeof parsed.lastCheckedAt === "string" ? parsed.lastCheckedAt : null,
      nextCategoryId: typeof parsed.nextCategoryId === "number" && parsed.nextCategoryId > 0 ? parsed.nextCategoryId : 1,
      nextCertId: typeof parsed.nextCertId === "number" && parsed.nextCertId > 0 ? parsed.nextCertId : 1,
      nextPbqId: typeof parsed.nextPbqId === "number" && parsed.nextPbqId > 0 ? parsed.nextPbqId : 1,
    };
  } catch {
    return structuredClone(EMPTY);
  }
}

function save(data: Persisted) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Storage full or blocked (private mode): the in-memory change still
    // applied for this session; nothing else sensible to do here.
  }
}

// --- Validation (mirrors the hosted version's input limits) -------------------

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isRealDate(value: string): boolean {
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m! - 1 && dt.getUTCDate() === d;
}

// Links are opened in a new tab, so only web addresses are kept. A bare
// address such as "example.com/renew" gets https:// in front; anything with
// another scheme (javascript:, data:, file: and so on) is dropped.
export function safeLink(value: string | null | undefined): string {
  const raw = (value ?? "").trim();
  if (!raw) return "";
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw.replace(/^\/+/, "")}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "https:" && url.protocol !== "http:") return "";
    if (!url.hostname.includes(".") && url.hostname !== "localhost") return "";
    return url.href;
  } catch {
    return "";
  }
}

function cleanLink(value: string | null | undefined, field: string): string {
  const text = cleanText(value, 500, "");
  if (!text) return "";
  const link = safeLink(text);
  if (!link) throw new Error(`${field} must be a web address (https://…).`);
  if (link.length > 500) throw new Error(`${field} is too long (max 500 characters).`);
  return link;
}

function cleanText(value: string | null | undefined, max: number, fallback: string): string {
  if (value == null) return fallback;
  const trimmed = value.trim();
  if (trimmed.length > max) throw new Error(`Text is too long (max ${max} characters).`);
  return trimmed;
}

function cleanDate(value: string | null | undefined, field: string): string | null {
  if (value == null || value === "") return null;
  if (!DATE_RE.test(value) || !isRealDate(value)) throw new Error(`${field} must be a real date (YYYY-MM-DD).`);
  return value;
}

function cleanCredits(value: number | null | undefined, field: string): number | null {
  if (value == null) return null;
  if (typeof value !== "number" || Number.isNaN(value) || value < 0 || value > 100000) {
    throw new Error(`${field} must be a number between 0 and 100000.`);
  }
  return value;
}

function cleanScore(value: number | null | undefined, field: string): number | null {
  if (value == null) return null;
  if (typeof value !== "number" || Number.isNaN(value) || value < 0 || value > 100) {
    throw new Error(`${field} must be a number between 0 and 100.`);
  }
  return value;
}

function validateCertification(input: CertificationInput, data: Persisted): CertificationInput {
  const name = cleanText(input.name, 120, "");
  if (!name) throw new Error("Give the certification a name first.");
  const creditLabel = cleanText(input.creditLabel, 30, "");
  if (!creditLabel) throw new Error("Give the CE credits a label (for example “CE credits” or “CPEs”).");
  if (!(WORKFLOWS as readonly string[]).includes(input.workflow)) {
    throw new Error("Pick a workflow status from the list.");
  }
  if (input.categoryId != null && !data.categories.some((c) => c.id === input.categoryId)) {
    throw new Error("That category no longer exists — pick another or leave it uncategorized.");
  }
  const issuedDate = cleanDate(input.issuedDate, "Issued date");
  const expiryDate = cleanDate(input.expiryDate, "Expiry date");
  if (issuedDate && expiryDate && expiryDate < issuedDate) {
    throw new Error("The expiry date can't be before the issued date.");
  }
  return {
    name,
    issuer: cleanText(input.issuer, 120, ""),
    credentialId: cleanText(input.credentialId, 120, ""),
    issuedDate,
    expiryDate,
    creditsEarned: cleanCredits(input.creditsEarned, "Credits earned"),
    creditsRequired: cleanCredits(input.creditsRequired, "Credits required"),
    creditLabel,
    renewalFee: cleanText(input.renewalFee, 60, ""),
    portalUrl: cleanLink(input.portalUrl, "Issuer portal"),
    renewalWindow: cleanText(input.renewalWindow, 300, ""),
    renewalSteps: cleanText(input.renewalSteps, 3000, ""),
    categoryId: input.categoryId,
    notes: cleanText(input.notes, 2000, ""),
    workflow: input.workflow,
  };
}

function validatePbq(input: PbqInput): PbqInput {
  const title = cleanText(input.title, 160, "");
  if (!title) throw new Error("Give the PBQ a title first.");
  if (!(PBQ_STATUSES as readonly string[]).includes(input.status)) {
    throw new Error("Pick a practice status from the list.");
  }
  if (!(DIFFICULTIES as readonly string[]).includes(input.difficulty)) {
    throw new Error("Pick a difficulty from the list.");
  }
  if (!Number.isInteger(input.attempts) || input.attempts < 0 || input.attempts > 100000) {
    throw new Error("Attempts must be a whole number between 0 and 100000.");
  }
  return {
    title,
    certification: cleanText(input.certification, 120, ""),
    category: cleanText(input.category, 80, ""),
    difficulty: input.difficulty,
    status: input.status,
    attempts: input.attempts,
    lastScore: cleanScore(input.lastScore, "Last score"),
    bestScore: cleanScore(input.bestScore, "Best score"),
    lastPracticed: cleanDate(input.lastPracticed, "Last practiced"),
    nextReview: cleanDate(input.nextReview, "Next review"),
    resourceUrl: cleanLink(input.resourceUrl, "Practice resource"),
    retakePlan: cleanText(input.retakePlan, 3000, ""),
    notes: cleanText(input.notes, 2000, ""),
  };
}

// --- Sample data (fictional; loaded only on explicit request) -----------------
//
// Dates are computed relative to today so the samples always land in the
// status buckets they are meant to show: one due soon, one current, one
// expired. Every sample row is flagged isDemo and says so in its notes;
// clearing sample data never touches real entries.

function offsetDate(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

const SAMPLE_NOTE = "Sample data — fictional, shown only so you can try the tracker.";

function demoContent() {
  const categories: Omit<Category, "id">[] = [
    { name: "Cloud (sample)", isDemo: true },
    { name: "Security (sample)", isDemo: true },
  ];
  const certifications: (CertificationInput & { sampleCategory: string | null })[] = [
    {
      name: "Sample Cloud Architect Associate",
      issuer: "Example Certification Authority",
      credentialId: "SAMPLE-0001",
      issuedDate: offsetDate(-320),
      expiryDate: offsetDate(45),
      creditsEarned: 18,
      creditsRequired: 30,
      creditLabel: "CE credits",
      renewalFee: "$60 (sample)",
      portalUrl: "",
      renewalWindow: "Renewal opens 90 days before expiry (sample).",
      renewalSteps: "1. Finish the remaining sample CE credits.\n2. Pay the sample renewal fee in the portal.\n3. Submit the renewal application.",
      categoryId: null,
      sampleCategory: "Cloud (sample)",
      notes: SAMPLE_NOTE,
      workflow: "active",
    },
    {
      name: "Sample Security Operations Certificate",
      issuer: "Example Certification Authority",
      credentialId: "SAMPLE-0002",
      issuedDate: offsetDate(-100),
      expiryDate: offsetDate(630),
      creditsEarned: 50,
      creditsRequired: 50,
      creditLabel: "CPEs",
      renewalFee: "$85 (sample)",
      portalUrl: "",
      renewalWindow: "",
      renewalSteps: "",
      categoryId: null,
      sampleCategory: "Security (sample)",
      notes: SAMPLE_NOTE,
      workflow: "active",
    },
    {
      name: "Sample Networking Fundamentals",
      issuer: "Example Certification Authority",
      credentialId: "SAMPLE-0003",
      issuedDate: offsetDate(-760),
      expiryDate: offsetDate(-20),
      creditsEarned: 5,
      creditsRequired: 40,
      creditLabel: "CE credits",
      renewalFee: "$45 (sample)",
      portalUrl: "",
      renewalWindow: "",
      renewalSteps: "",
      categoryId: null,
      sampleCategory: null,
      notes: SAMPLE_NOTE,
      workflow: "lapsed",
    },
  ];
  const pbqs: PbqInput[] = [
    {
      title: "Configure a site-to-site VPN (sample lab)",
      certification: "Sample Security Operations Certificate",
      category: "Networking",
      difficulty: "hard",
      status: "practicing",
      attempts: 3,
      lastScore: 72,
      bestScore: 85,
      lastPracticed: offsetDate(-5),
      nextReview: offsetDate(2),
      resourceUrl: "",
      retakePlan: "Re-run the sample lab focusing on phase-2 settings.",
      notes: SAMPLE_NOTE,
    },
    {
      title: "Restore a database from backup (sample lab)",
      certification: "Sample Cloud Architect Associate",
      category: "Cloud operations",
      difficulty: "medium",
      status: "confident",
      attempts: 2,
      lastScore: 90,
      bestScore: 95,
      lastPracticed: offsetDate(-12),
      nextReview: offsetDate(18),
      resourceUrl: "",
      retakePlan: "",
      notes: SAMPLE_NOTE,
    },
    {
      title: "Subnetting speed drill (sample)",
      certification: "Sample Networking Fundamentals",
      category: "Networking",
      difficulty: "easy",
      status: "not_started",
      attempts: 0,
      lastScore: null,
      bestScore: null,
      lastPracticed: null,
      nextReview: null,
      resourceUrl: "",
      retakePlan: "",
      notes: SAMPLE_NOTE,
    },
  ];
  return { categories, certifications, pbqs };
}

// --- Store ----------------------------------------------------------------------

export const store = {
  getState(): TrackerState {
    const data = load();
    const certifications = data.certifications
      .map(toView)
      .sort((a, b) => {
        const da = a.daysRemaining ?? Number.POSITIVE_INFINITY;
        const db = b.daysRemaining ?? Number.POSITIVE_INFINITY;
        return da - db || a.name.localeCompare(b.name);
      });
    const pbqs = [...data.pbqs].sort((a, b) => a.title.localeCompare(b.title));
    return {
      categories: [...data.categories].sort((a, b) => a.name.localeCompare(b.name)),
      certifications,
      pbqs,
      lastCheckedAt: data.lastCheckedAt,
    };
  },

  refreshRenewalStatus(): string {
    const data = load();
    data.lastCheckedAt = new Date().toISOString();
    save(data);
    return data.lastCheckedAt;
  },

  // Categories ---------------------------------------------------------------

  createCategory(name: string): Category {
    const clean = cleanText(name, 60, "");
    if (!clean) throw new Error("Give the category a name first.");
    const data = load();
    const row: Category = { id: data.nextCategoryId, name: clean, isDemo: false };
    data.nextCategoryId += 1;
    data.categories.push(row);
    save(data);
    return row;
  },

  renameCategory(id: number, name: string): Category {
    const clean = cleanText(name, 60, "");
    if (!clean) throw new Error("Give the category a name first.");
    const data = load();
    const row = data.categories.find((c) => c.id === id);
    if (!row) throw new Error("No category with that id.");
    row.name = clean;
    save(data);
    return row;
  },

  // Deleting a category leaves its certifications uncategorized; they are
  // not deleted (same behaviour as the hosted version).
  deleteCategory(id: number): void {
    const data = load();
    data.categories = data.categories.filter((c) => c.id !== id);
    for (const cert of data.certifications) {
      if (cert.categoryId === id) cert.categoryId = null;
    }
    save(data);
  },

  // Certifications -------------------------------------------------------------

  createCertification(input: CertificationInput): CertificationView {
    const data = load();
    const clean = validateCertification(input, data);
    const row: Certification = {
      ...clean,
      id: data.nextCertId,
      isDemo: false,
      createdAt: new Date().toISOString(),
    };
    data.nextCertId += 1;
    data.certifications.push(row);
    save(data);
    return toView(row);
  },

  updateCertification(id: number, input: CertificationInput): CertificationView {
    const data = load();
    const idx = data.certifications.findIndex((c) => c.id === id);
    const existing = data.certifications[idx];
    if (idx < 0 || !existing) throw new Error("No certification with that id.");
    const clean = validateCertification(input, data);
    const updated: Certification = { ...existing, ...clean, id: existing.id, isDemo: existing.isDemo, createdAt: existing.createdAt };
    data.certifications[idx] = updated;
    save(data);
    return toView(updated);
  },

  deleteCertification(id: number): void {
    const data = load();
    data.certifications = data.certifications.filter((c) => c.id !== id);
    save(data);
  },

  renewCertification(id: number, args: { issuedDate: string | null; expiryDate: string; resetCredits: boolean }): CertificationView {
    const data = load();
    const row = data.certifications.find((c) => c.id === id);
    if (!row) throw new Error("No certification with that id.");
    const expiry = cleanDate(args.expiryDate, "New expiry date");
    if (!expiry) throw new Error("Give the new cycle an expiry date.");
    const issued = cleanDate(args.issuedDate, "New issued date");
    if (issued && expiry < issued) throw new Error("The new expiry date can't be before the new issued date.");
    row.issuedDate = issued;
    row.expiryDate = expiry;
    if (args.resetCredits) row.creditsEarned = 0;
    row.workflow = "renewed";
    save(data);
    return toView(row);
  },

  // PBQs -----------------------------------------------------------------------

  createPbq(input: PbqInput): Pbq {
    const clean = validatePbq(input);
    const data = load();
    const row: Pbq = { ...clean, id: data.nextPbqId, isDemo: false, createdAt: new Date().toISOString() };
    data.nextPbqId += 1;
    data.pbqs.push(row);
    save(data);
    return row;
  },

  updatePbq(id: number, input: PbqInput): Pbq {
    const clean = validatePbq(input);
    const data = load();
    const idx = data.pbqs.findIndex((p) => p.id === id);
    const existing = data.pbqs[idx];
    if (idx < 0 || !existing) throw new Error("No PBQ with that id.");
    const updated: Pbq = { ...existing, ...clean, id: existing.id, isDemo: existing.isDemo, createdAt: existing.createdAt };
    data.pbqs[idx] = updated;
    save(data);
    return updated;
  },

  deletePbq(id: number): void {
    const data = load();
    data.pbqs = data.pbqs.filter((p) => p.id !== id);
    save(data);
  },

  logPbqAttempt(id: number, args: { score: number | null; date: string; nextReview: string | null }): Pbq {
    const data = load();
    const row = data.pbqs.find((p) => p.id === id);
    if (!row) throw new Error("No PBQ with that id.");
    const date = cleanDate(args.date, "Attempt date");
    if (!date) throw new Error("Give the attempt a date.");
    const score = cleanScore(args.score, "Score");
    row.attempts += 1;
    if (score != null) {
      row.lastScore = score;
      row.bestScore = row.bestScore == null ? score : Math.max(row.bestScore, score);
    }
    row.lastPracticed = date;
    const next = cleanDate(args.nextReview, "Next review");
    if (next != null) row.nextReview = next;
    if (row.status === "not_started") row.status = "practicing";
    save(data);
    return row;
  },

  // Sample data ------------------------------------------------------------------

  // Idempotent: clears previous sample rows first, never touches real entries.
  loadDemoData(): { certifications: number; pbqs: number } {
    const data = load();
    data.categories = data.categories.filter((c) => !c.isDemo);
    data.certifications = data.certifications.filter((c) => !c.isDemo);
    data.pbqs = data.pbqs.filter((p) => !p.isDemo);
    const demo = demoContent();
    const categoryIds = new Map<string, number>();
    for (const cat of demo.categories) {
      const row: Category = { ...cat, id: data.nextCategoryId };
      data.nextCategoryId += 1;
      data.categories.push(row);
      categoryIds.set(cat.name, row.id);
    }
    for (const cert of demo.certifications) {
      const { sampleCategory, ...input } = cert;
      data.certifications.push({
        ...input,
        categoryId: sampleCategory ? (categoryIds.get(sampleCategory) ?? null) : null,
        id: data.nextCertId,
        isDemo: true,
        createdAt: new Date().toISOString(),
      });
      data.nextCertId += 1;
    }
    for (const pbq of demo.pbqs) {
      data.pbqs.push({ ...pbq, id: data.nextPbqId, isDemo: true, createdAt: new Date().toISOString() });
      data.nextPbqId += 1;
    }
    save(data);
    return { certifications: demo.certifications.length, pbqs: demo.pbqs.length };
  },

  clearDemoData(): void {
    const data = load();
    const demoCategoryIds = new Set(data.categories.filter((c) => c.isDemo).map((c) => c.id));
    data.categories = data.categories.filter((c) => !c.isDemo);
    data.certifications = data.certifications.filter((c) => !c.isDemo);
    for (const cert of data.certifications) {
      if (cert.categoryId != null && demoCategoryIds.has(cert.categoryId)) cert.categoryId = null;
    }
    data.pbqs = data.pbqs.filter((p) => !p.isDemo);
    save(data);
  },
};
