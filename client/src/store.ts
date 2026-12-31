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

// A certificate file (PDF, JPEG or PNG) kept for a certification. The bytes
// live in IndexedDB (see files.ts); the record only keeps this description.
export interface CertificateMeta {
  name: string;
  type: CertificateType;
  size: number;
  addedAt: string;
}

export const CERTIFICATE_TYPES = ["application/pdf", "image/jpeg", "image/png"] as const;
export type CertificateType = (typeof CERTIFICATE_TYPES)[number];
export const MAX_CERTIFICATE_BYTES = 10 * 1024 * 1024;

/** Works out the file type from its first bytes, never from its name. */
export function sniffCertificateType(bytes: Uint8Array): CertificateType | null {
  const b = bytes;
  if (b.length >= 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d) return "application/pdf";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return "image/png";
  return null;
}

/** A safe display name: no folders, no control characters, 120 characters at most. */
export function cleanFileName(name: string, type: CertificateType): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  // eslint-disable-next-line no-control-regex
  let clean = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "").trim();
  if (!clean) clean = "certificate";
  const ext = type === "application/pdf" ? ".pdf" : type === "image/png" ? ".png" : ".jpg";
  if (!/\.(pdf|jpe?g|png)$/i.test(clean)) clean += ext;
  return clean.length > 120 ? clean.slice(0, 120 - ext.length) + ext : clean;
}

export interface Certification extends CertificationInput {
  certificate?: CertificateMeta | null;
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
  lastBackupAt: string | null;
  lastChangedAt: string | null;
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
  lastBackupAt: string | null;
  lastChangedAt: string | null;
}

const EMPTY: Persisted = {
  categories: [],
  certifications: [],
  pbqs: [],
  lastCheckedAt: null,
  nextCategoryId: 1,
  nextCertId: 1,
  nextPbqId: 1,
  lastBackupAt: null,
  lastChangedAt: null,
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
      lastBackupAt: typeof parsed.lastBackupAt === "string" ? parsed.lastBackupAt : null,
      lastChangedAt: typeof parsed.lastChangedAt === "string" ? parsed.lastChangedAt : null,
    };
  } catch {
    return structuredClone(EMPTY);
  }
}

// Every save is a change to the records except the status refresh and the
// backup stamp, which pass markChanged = false.
function save(data: Persisted, markChanged = true) {
  if (markChanged) data.lastChangedAt = new Date().toISOString();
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
      lastBackupAt: data.lastBackupAt,
      lastChangedAt: data.lastChangedAt,
    };
  },

  refreshRenewalStatus(): string {
    const data = load();
    data.lastCheckedAt = new Date().toISOString();
    save(data, false);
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

  /** Records (or with null, clears) the certificate file kept for a certification. */
  setCertificate(id: number, meta: CertificateMeta | null): CertificationView {
    const data = load();
    const row = data.certifications.find((c) => c.id === id);
    if (!row) throw new Error("No certification with that id.");
    row.certificate = meta;
    save(data);
    return toView(row);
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

// --- Backup, restore and spreadsheet export ------------------------------------
//
// A backup is one JSON file holding every category, certification and PBQ
// (sample rows included, still flagged as samples). Restoring never trusts the
// file: every record goes through the same validation as the forms, unknown
// fields are dropped, and ids are handed out fresh so a file can't clash with
// what is already here. Before a restore changes anything, the current data is
// kept in a second localStorage key so the last restore can be undone.

export const BACKUP_FORMAT = "certification-renewal-pbq-tracker-backup";
export const BACKUP_VERSION = 2; // 2 added certificate files; 1 still restores
export const MAX_BACKUP_BYTES = 300 * 1024 * 1024;
const UNDO_KEY = `${STORAGE_KEY}:before-restore`;

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  categories: Category[];
  certifications: Certification[];
  pbqs: Pbq[];
  files: BackupFileEntry[];
}

/** A certificate file inside a backup, its bytes as base64. */
export interface BackupFileEntry {
  certificationId: number;
  name: string;
  type: CertificateType;
  addedAt: string;
  data: string;
}

/** A certificate file read back out of a backup, ready to store. */
export interface RestoredFile {
  certificationId: number;
  meta: CertificateMeta;
  bytes: Uint8Array;
}

export interface BackupPreview {
  exportedAt: string | null;
  categories: number;
  certifications: number;
  pbqs: number;
  samples: number;
  files: number;
}

interface CleanBackup {
  exportedAt: string | null;
  categories: { oldId: number | null; name: string; isDemo: boolean }[];
  certifications: (CertificationInput & { oldId: number | null; oldCategoryId: number | null; isDemo: boolean; createdAt: string })[];
  pbqs: (PbqInput & { isDemo: boolean; createdAt: string })[];
  files: Map<number, { meta: CertificateMeta; bytes: Uint8Array }>;
}

function decodeBase64(text: string): Uint8Array {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(text) || text.length % 4 !== 0) throw new Error("its file data is damaged");
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function encodeBase64(bytes: Uint8Array): string {
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(bin);
}

function stampDate(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const strOrNull = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const numOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const idOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null);
const isoOrNow = (v: unknown): string => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : new Date().toISOString());

function parseBackupText(text: string): CleanBackup {
  if (text.length > MAX_BACKUP_BYTES) throw new Error("That file is too big to be a tracker backup (over 5 MB).");
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("That file isn't a tracker backup: it isn't valid JSON.");
  }
  if (!isObj(raw) || raw.format !== BACKUP_FORMAT) {
    throw new Error("That file isn't a backup from this tracker.");
  }
  if (raw.version !== 1 && raw.version !== BACKUP_VERSION) {
    throw new Error(`This backup is format version ${String(raw.version)}, and this tracker reads version ${BACKUP_VERSION}.`);
  }
  for (const key of ["categories", "certifications", "pbqs"] as const) {
    if (!Array.isArray(raw[key])) throw new Error(`The backup is missing its ${key} list.`);
  }
  const rawCats = raw.categories as unknown[];
  const rawCerts = raw.certifications as unknown[];
  const rawPbqs = raw.pbqs as unknown[];
  if (rawCats.length + rawCerts.length + rawPbqs.length > 20000) throw new Error("The backup holds more records than this tracker can take (20,000).");

  const where = (kind: string, i: number) => `${kind} ${i + 1} in the backup`;
  const categories = rawCats.map((c, i) => {
    if (!isObj(c)) throw new Error(`${where("Category", i)} isn't readable.`);
    const name = cleanText(str(c.name), 60, "");
    if (!name) throw new Error(`${where("Category", i)} has no name.`);
    return { oldId: idOrNull(c.id), name, isDemo: c.isDemo === true };
  });
  const knownCatIds = new Set(categories.map((c) => c.oldId).filter((id): id is number => id !== null));
  const empty: Persisted = structuredClone(EMPTY);

  const certifications = rawCerts.map((c, i) => {
    if (!isObj(c)) throw new Error(`${where("Certification", i)} isn't readable.`);
    const workflow = (WORKFLOWS as readonly string[]).includes(str(c.workflow)) ? (str(c.workflow) as Workflow) : "active";
    try {
      const clean = validateCertification(
        {
          name: str(c.name),
          issuer: str(c.issuer),
          credentialId: str(c.credentialId),
          issuedDate: strOrNull(c.issuedDate),
          expiryDate: strOrNull(c.expiryDate),
          creditsEarned: numOrNull(c.creditsEarned),
          creditsRequired: numOrNull(c.creditsRequired),
          creditLabel: str(c.creditLabel) || "CE credits",
          renewalFee: str(c.renewalFee),
          portalUrl: str(c.portalUrl),
          renewalWindow: str(c.renewalWindow),
          renewalSteps: str(c.renewalSteps),
          categoryId: null,
          notes: str(c.notes),
          workflow,
        },
        empty,
      );
      const oldCategoryId = idOrNull(c.categoryId);
      return {
        ...clean,
        oldId: idOrNull(c.id),
        oldCategoryId: oldCategoryId !== null && knownCatIds.has(oldCategoryId) ? oldCategoryId : null,
        isDemo: c.isDemo === true,
        createdAt: isoOrNow(c.createdAt),
      };
    } catch (e) {
      throw new Error(`${where("Certification", i)} (${str(c.name) || "no name"}): ${(e as Error).message}`);
    }
  });

  const pbqs = rawPbqs.map((p, i) => {
    if (!isObj(p)) throw new Error(`${where("PBQ", i)} isn't readable.`);
    try {
      const clean = validatePbq({
        title: str(p.title),
        certification: str(p.certification),
        category: str(p.category),
        difficulty: ((DIFFICULTIES as readonly string[]).includes(str(p.difficulty)) ? str(p.difficulty) : "") as Difficulty,
        status: ((PBQ_STATUSES as readonly string[]).includes(str(p.status)) ? str(p.status) : "not_started") as PbqStatus,
        attempts: typeof p.attempts === "number" && Number.isInteger(p.attempts) ? p.attempts : 0,
        lastScore: numOrNull(p.lastScore),
        bestScore: numOrNull(p.bestScore),
        lastPracticed: strOrNull(p.lastPracticed),
        nextReview: strOrNull(p.nextReview),
        resourceUrl: str(p.resourceUrl),
        retakePlan: str(p.retakePlan),
        notes: str(p.notes),
      });
      return { ...clean, isDemo: p.isDemo === true, createdAt: isoOrNow(p.createdAt) };
    } catch (e) {
      throw new Error(`${where("PBQ", i)} (${str(p.title) || "no title"}): ${(e as Error).message}`);
    }
  });

  const files = new Map<number, { meta: CertificateMeta; bytes: Uint8Array }>();
  const rawFiles = raw.version >= 2 && Array.isArray(raw.files) ? (raw.files as unknown[]) : [];
  const certIds = new Set(certifications.map((c) => c.oldId).filter((id): id is number => id !== null));
  rawFiles.forEach((f, i) => {
    if (!isObj(f)) throw new Error(`${where("File", i)} isn't readable.`);
    const certId = idOrNull(f.certificationId);
    if (certId === null || !certIds.has(certId)) throw new Error(`${where("File", i)} doesn't belong to any certification in the backup.`);
    if (files.has(certId)) throw new Error(`${where("File", i)} is a second file for the same certification.`);
    let bytes: Uint8Array;
    try {
      bytes = decodeBase64(str(f.data));
    } catch {
      throw new Error(`${where("File", i)} (${str(f.name) || "no name"}): its file data is damaged.`);
    }
    if (bytes.length === 0) throw new Error(`${where("File", i)} is empty.`);
    if (bytes.length > MAX_CERTIFICATE_BYTES) throw new Error(`${where("File", i)} is over 10 MB.`);
    const type = sniffCertificateType(bytes);
    if (!type) throw new Error(`${where("File", i)} isn't a PDF, JPEG or PNG.`);
    files.set(certId, { meta: { name: cleanFileName(str(f.name), type), type, size: bytes.length, addedAt: isoOrNow(f.addedAt) }, bytes });
  });

  return { exportedAt: typeof raw.exportedAt === "string" ? raw.exportedAt : null, categories, certifications, pbqs, files };
}

const certKey = (c: { name: string; issuer: string; credentialId: string; expiryDate: string | null }) =>
  [c.name, c.issuer, c.credentialId, c.expiryDate ?? ""].map((x) => x.toLowerCase()).join("\u0000");
const pbqKey = (p: { title: string; certification: string }) => [p.title, p.certification].map((x) => x.toLowerCase()).join("\u0000");

export interface RestoreResult {
  added: { categories: number; certifications: number; pbqs: number; files: number };
  skipped: { certifications: number; pbqs: number };
  /** Certificate files to write to file storage, under their new certification ids. */
  files: RestoredFile[];
}

export const backup = {
  /** The whole tracker as backup JSON. Stamps the backup time. */
  exportBackup(files: BackupFileEntry[] = [], now = new Date()): { filename: string; text: string } {
    const data = load();
    const ids = new Set(data.certifications.map((c) => c.id));
    const file: BackupFile = {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt: now.toISOString(),
      categories: data.categories,
      certifications: data.certifications,
      pbqs: data.pbqs,
      files: files.filter((f) => ids.has(f.certificationId)),
    };
    data.lastBackupAt = now.toISOString();
    save(data, false);
    return { filename: `pbq-tracker-backup-${stampDate(now)}.json`, text: JSON.stringify(file, null, 2) + "\n" };
  },

  /** Checks a backup file and says what's in it, without changing anything. */
  previewBackup(text: string): BackupPreview {
    const b = parseBackupText(text);
    return {
      exportedAt: b.exportedAt,
      categories: b.categories.length,
      certifications: b.certifications.length,
      pbqs: b.pbqs.length,
      files: b.files.size,
      samples: b.categories.filter((c) => c.isDemo).length + b.certifications.filter((c) => c.isDemo).length + b.pbqs.filter((p) => p.isDemo).length,
    };
  },

  /**
   * replace: the backup becomes the whole tracker.
   * merge: backup records are added; a certification with the same name,
   * issuer, credential ID and expiry, or a PBQ with the same title and
   * certification, is skipped; categories with the same name are shared.
   */
  restoreBackup(text: string, mode: "replace" | "merge"): RestoreResult {
    const b = parseBackupText(text);
    const current = load();
    try {
      localStorage.setItem(UNDO_KEY, JSON.stringify(current));
    } catch {
      throw new Error("There isn't room in this browser's storage to keep an undo copy, so nothing was restored.");
    }
    const data: Persisted =
      mode === "replace"
        ? { ...structuredClone(EMPTY), lastCheckedAt: current.lastCheckedAt, lastBackupAt: current.lastBackupAt }
        : structuredClone(current);
    const result: RestoreResult = { added: { categories: 0, certifications: 0, pbqs: 0, files: 0 }, skipped: { certifications: 0, pbqs: 0 }, files: [] };

    const catByName = new Map(data.categories.map((c) => [c.name.toLowerCase(), c.id]));
    const catIdMap = new Map<number, number>();
    for (const c of b.categories) {
      let id = catByName.get(c.name.toLowerCase());
      if (id === undefined) {
        id = data.nextCategoryId++;
        data.categories.push({ id, name: c.name, isDemo: c.isDemo });
        catByName.set(c.name.toLowerCase(), id);
        result.added.categories++;
      }
      if (c.oldId !== null) catIdMap.set(c.oldId, id);
    }

    const certKeys = new Set(data.certifications.map(certKey));
    for (const c of b.certifications) {
      const key = certKey(c);
      if (certKeys.has(key)) {
        result.skipped.certifications++;
        continue;
      }
      certKeys.add(key);
      const { oldCategoryId, oldId, ...rest } = c;
      const id = data.nextCertId++;
      const file = oldId !== null ? b.files.get(oldId) : undefined;
      data.certifications.push({
        ...rest,
        categoryId: oldCategoryId !== null ? (catIdMap.get(oldCategoryId) ?? null) : null,
        certificate: file ? file.meta : null,
        id,
      });
      if (file) {
        result.files.push({ certificationId: id, meta: file.meta, bytes: file.bytes });
        result.added.files++;
      }
      result.added.certifications++;
    }

    const pbqKeys = new Set(data.pbqs.map(pbqKey));
    for (const p of b.pbqs) {
      const key = pbqKey(p);
      if (pbqKeys.has(key)) {
        result.skipped.pbqs++;
        continue;
      }
      pbqKeys.add(key);
      data.pbqs.push({ ...p, id: data.nextPbqId++ });
      result.added.pbqs++;
    }

    save(data);
    return result;
  },

  canUndoRestore(): boolean {
    try {
      return localStorage.getItem(UNDO_KEY) !== null;
    } catch {
      return false;
    }
  },

  /** Puts back the data as it was just before the last restore. */
  undoRestore(): void {
    const raw = localStorage.getItem(UNDO_KEY);
    if (raw === null) throw new Error("There's no restore to undo.");
    localStorage.setItem(STORAGE_KEY, raw);
    localStorage.removeItem(UNDO_KEY);
    const data = load();
    save(data);
  },

  /** Certifications as a spreadsheet (CSV, opens in Excel, Sheets, Numbers). */
  certificationsCsv(now = new Date()): { filename: string; text: string } {
    const data = load();
    const catName = new Map(data.categories.map((c) => [c.id, c.name]));
    const header = [
      "Name", "Issuer", "Credential ID", "Category", "Issued", "Expires", "Days remaining", "Renewal status",
      "Workflow", "Credits earned", "Credits required", "Credit label", "Renewal fee", "Issuer portal",
      "Renewal window", "Renewal steps", "Certificate file", "Notes", "Sample",
    ];
    const rows = data.certifications.map(toView).map((c) => [
      c.name, c.issuer, c.credentialId, c.categoryId !== null ? (catName.get(c.categoryId) ?? "") : "",
      c.issuedDate ?? "", c.expiryDate ?? "", c.daysRemaining ?? "", c.renewalStatus.replace("_", " "),
      c.workflow, c.creditsEarned ?? "", c.creditsRequired ?? "", c.creditLabel, c.renewalFee, c.portalUrl,
      c.renewalWindow, c.renewalSteps, c.certificate?.name ?? "", c.notes, c.isDemo ? "yes" : "",
    ]);
    return { filename: `pbq-tracker-certifications-${stampDate(now)}.csv`, text: toCsv([header, ...rows]) };
  },

  /** PBQs as a spreadsheet (CSV). */
  pbqsCsv(now = new Date()): { filename: string; text: string } {
    const data = load();
    const header = [
      "Title", "Certification", "Topic area", "Difficulty", "Status", "Attempts", "Last score", "Best score",
      "Last practised", "Next review", "Resource", "Retake plan", "Notes", "Sample",
    ];
    const rows = data.pbqs.map((p) => [
      p.title, p.certification, p.category, p.difficulty, p.status.replace("_", " "), p.attempts,
      p.lastScore ?? "", p.bestScore ?? "", p.lastPracticed ?? "", p.nextReview ?? "", p.resourceUrl,
      p.retakePlan, p.notes, p.isDemo ? "yes" : "",
    ]);
    return { filename: `pbq-tracker-pbqs-${stampDate(now)}.csv`, text: toCsv([header, ...rows]) };
  },
};

// RFC 4180 quoting, CRLF line ends and a byte-order mark so Excel reads UTF-8.
// A text cell that starts with = + - @ (or a tab or carriage return) gets a
// leading apostrophe, so a spreadsheet shows it as text instead of running it
// as a formula.
export function csvCell(value: string | number): string {
  if (typeof value === "number") return String(value);
  let v = value;
  if (/^[=+\-@\t\r]/.test(v)) v = `'${v}`;
  return /[",\r\n]/.test(v) || v !== v.trim() ? `"${v.replace(/"/g, '""')}"` : v;
}

export function toCsv(rows: (string | number)[][]): string {
  return "\uFEFF" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
