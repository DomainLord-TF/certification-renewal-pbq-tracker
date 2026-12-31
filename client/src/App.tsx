import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  Archive,
  Award,
  Download,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Paperclip,
  Undo2,
  Upload,
  BookOpenCheck,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Clock3,
  ExternalLink,
  FlaskConical,
  FolderPlus,
  History,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import {
  store,
  type Category,
  type CertificationInput,
  type CertificationView,
  type Difficulty,
  type Pbq,
  type PbqInput,
  type PbqStatus,
  type RenewalStatus,
  type TrackerState,
  type Workflow,
  safeLink,
  backup,
  type BackupPreview,
  type CertificateMeta,
} from "./store";
import {
  backupEntries,
  deleteCertificateFile,
  formatBytes,
  getCertificateFile,
  prepareCertificateFile,
  pruneCertificateFiles,
  restoreUndoSnapshot,
  saveCertificateFile,
  snapshotForUndo,
  writeRestoredFiles,
  type PreparedFile,
} from "./files";

function downloadText(filename: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export type FileChange = { kind: "keep" } | { kind: "set"; file: PreparedFile } | { kind: "remove" };

// ---------------------------------------------------------------------------
// Labels and small helpers
// ---------------------------------------------------------------------------

const WORKFLOW_LABELS: Record<Workflow, string> = {
  active: "Active",
  renewing: "Renewing",
  renewed: "Renewed",
  lapsed: "Lapsed",
  retired: "Retired",
};

const PBQ_STATUS_LABELS: Record<PbqStatus, string> = {
  not_started: "Not started",
  practicing: "Practicing",
  confident: "Confident",
  mastered: "Mastered",
};

const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  "": "—",
  easy: "Easy",
  medium: "Medium",
  hard: "Hard",
};

const RENEWAL_LABELS: Record<RenewalStatus, string> = {
  current: "Current",
  due_soon: "Due soon",
  expired: "Expired",
  no_expiry: "No expiry date",
};

function fmtDate(value: string | null): string {
  if (!value) return "—";
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
  return date.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}

function fmtStamp(iso: string | null): string {
  if (!iso) return "never";
  return new Date(iso).toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function todayStr(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function daysText(cert: CertificationView): string {
  if (cert.daysRemaining === null) return "No expiry date set";
  if (cert.daysRemaining < 0) return `${Math.abs(cert.daysRemaining)} days past expiry`;
  if (cert.daysRemaining === 0) return "Expires today";
  if (cert.daysRemaining === 1) return "1 day remaining";
  return `${cert.daysRemaining} days remaining`;
}

const inputCls =
  "w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]";
const labelCls = "block text-xs font-medium uppercase tracking-wide text-[var(--dim)] mb-1";
const btnPrimary =
  "inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-sm font-semibold text-[var(--on-accent)] hover:opacity-90";
const btnGhost =
  "inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)] hover:border-[var(--accent)]";
const btnDanger =
  "inline-flex items-center gap-1.5 rounded-lg border border-[var(--danger)] px-3 py-2 text-sm text-[var(--danger)] hover:bg-[var(--danger)] hover:text-white";
const iconBtn =
  "inline-flex items-center justify-center rounded-lg border border-[var(--border)] p-2 text-[var(--dim)] hover:text-[var(--text)] hover:border-[var(--accent)]";

function Pill({ tone, children, testId }: { tone: "ok" | "warn" | "danger" | "dim" | "violet" | "cyan"; children: ReactNode; testId?: string }) {
  const tones: Record<string, string> = {
    ok: "bg-emerald-400/10 text-emerald-300 border-emerald-400/30",
    warn: "bg-amber-400/10 text-amber-300 border-amber-400/30",
    danger: "bg-red-400/10 text-red-300 border-red-400/30",
    dim: "bg-white/5 text-[var(--dim)] border-[var(--border)]",
    violet: "bg-violet-400/10 text-violet-300 border-violet-400/30",
    cyan: "bg-cyan-400/10 text-cyan-300 border-cyan-400/30",
  };
  return (
    <span data-testid={testId} className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${tones[tone]}`}>
      {children}
    </span>
  );
}

function renewalTone(status: RenewalStatus): "ok" | "warn" | "danger" | "dim" {
  return status === "current" ? "ok" : status === "due_soon" ? "warn" : status === "expired" ? "danger" : "dim";
}

function Modal({ title, onClose, children, testId }: { title: string; onClose: () => void; children: ReactNode; testId?: string }) {
  // Escape closes the dialog, like the Close button.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div data-testid={testId} className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-2xl sm:rounded-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button type="button" onClick={onClose} className={iconBtn} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

// Small preview for image certificates; a PDF shows a document icon.
function CertificateThumb({ certId, meta }: { certId: number; meta: CertificateMeta }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (meta.type === "application/pdf") return;
    let made: string | null = null;
    let live = true;
    getCertificateFile(certId)
      .then((f) => {
        if (f && live) {
          made = URL.createObjectURL(f.blob);
          setUrl(made);
        }
      })
      .catch(() => {});
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [certId, meta.addedAt, meta.type]);
  if (meta.type === "application/pdf" || !url) {
    return (
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] text-[var(--violet)]">
        {meta.type === "application/pdf" ? <FileText size={18} /> : <ImageIcon size={18} />}
      </span>
    );
  }
  return <img src={url} alt="" className="h-10 w-10 shrink-0 rounded-lg border border-[var(--border)] object-cover" />;
}

// Shows a stored certificate file in a dialog, with a download link.
function CertificateViewer({ cert, onClose }: { cert: CertificationView; onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let made: string | null = null;
    let live = true;
    getCertificateFile(cert.id)
      .then((f) => {
        if (!live) return;
        if (!f) {
          setError("The file isn't in this browser's storage any more. Edit the certification to add it again.");
          return;
        }
        made = URL.createObjectURL(f.blob);
        setUrl(made);
      })
      .catch((e) => live && setError(e instanceof Error ? e.message : "The file couldn't be opened."));
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [cert.id]);
  const meta = cert.certificate;
  return (
    <Modal title={`Certificate: ${cert.name}`} onClose={onClose} testId="file-viewer">
      {error && <FormError error={error} />}
      {url && meta && (
        <>
          {meta.type === "application/pdf" ? (
            <iframe src={url} title={meta.name} className="h-[65vh] w-full rounded-lg border border-[var(--border)] bg-white" />
          ) : (
            <img src={url} alt={`Certificate for ${cert.name}`} data-testid="file-viewer-image" className="max-h-[65vh] w-full rounded-lg border border-[var(--border)] object-contain" />
          )}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm text-[var(--dim)]">
            <span>
              {meta.name} · {formatBytes(meta.size)} · added {fmtStamp(meta.addedAt)}
            </span>
            <a href={url} download={meta.name} data-testid="file-viewer-download" className={btnPrimary}>
              <Download size={15} /> Download
            </a>
          </div>
        </>
      )}
    </Modal>
  );
}

function FormError({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <p className="mt-3 flex items-start gap-2 rounded-lg border border-red-400/30 bg-red-400/10 px-3 py-2 text-sm text-red-200">
      <CircleAlert size={16} className="mt-0.5 shrink-0" /> {error}
    </p>
  );
}

// ---------------------------------------------------------------------------
// Certification form (add / edit)
// ---------------------------------------------------------------------------

interface CertFormState {
  name: string;
  issuer: string;
  credentialId: string;
  issuedDate: string;
  expiryDate: string;
  creditsEarned: string;
  creditsRequired: string;
  creditLabel: string;
  renewalFee: string;
  portalUrl: string;
  renewalWindow: string;
  renewalSteps: string;
  categoryId: string;
  notes: string;
  workflow: Workflow;
}

const EMPTY_CERT_FORM: CertFormState = {
  name: "",
  issuer: "",
  credentialId: "",
  issuedDate: "",
  expiryDate: "",
  creditsEarned: "",
  creditsRequired: "",
  creditLabel: "CE credits",
  renewalFee: "",
  portalUrl: "",
  renewalWindow: "",
  renewalSteps: "",
  categoryId: "",
  notes: "",
  workflow: "active",
};

function certToForm(cert: CertificationView): CertFormState {
  return {
    name: cert.name,
    issuer: cert.issuer,
    credentialId: cert.credentialId,
    issuedDate: cert.issuedDate ?? "",
    expiryDate: cert.expiryDate ?? "",
    creditsEarned: cert.creditsEarned == null ? "" : String(cert.creditsEarned),
    creditsRequired: cert.creditsRequired == null ? "" : String(cert.creditsRequired),
    creditLabel: cert.creditLabel,
    renewalFee: cert.renewalFee,
    portalUrl: cert.portalUrl,
    renewalWindow: cert.renewalWindow,
    renewalSteps: cert.renewalSteps,
    categoryId: cert.categoryId == null ? "" : String(cert.categoryId),
    notes: cert.notes,
    workflow: cert.workflow,
  };
}

function formToCert(form: CertFormState): CertificationInput {
  const num = (v: string) => (v.trim() === "" ? null : Number(v));
  return {
    name: form.name,
    issuer: form.issuer,
    credentialId: form.credentialId,
    issuedDate: form.issuedDate || null,
    expiryDate: form.expiryDate || null,
    creditsEarned: num(form.creditsEarned),
    creditsRequired: num(form.creditsRequired),
    creditLabel: form.creditLabel,
    renewalFee: form.renewalFee,
    portalUrl: form.portalUrl,
    renewalWindow: form.renewalWindow,
    renewalSteps: form.renewalSteps,
    categoryId: form.categoryId === "" ? null : Number(form.categoryId),
    notes: form.notes,
    workflow: form.workflow,
  };
}

function CertForm({
  initial,
  categories,
  currentFile,
  onSubmit,
  onCancel,
}: {
  initial: CertFormState;
  categories: Category[];
  currentFile?: CertificateMeta | null;
  onSubmit: (input: CertificationInput, fileChange: FileChange) => Promise<void> | void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState<CertFormState>(initial);
  const [error, setError] = useState<string | null>(null);
  const [fileChange, setFileChange] = useState<FileChange>({ kind: "keep" });
  const [fileError, setFileError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<CertFormState>) => setForm((f) => ({ ...f, ...patch }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSubmit(formToCert(form), fileChange);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the certification.");
    } finally {
      setSaving(false);
    }
  };

  const shownFile: CertificateMeta | null =
    fileChange.kind === "set" ? fileChange.file.meta : fileChange.kind === "remove" ? null : (currentFile ?? null);

  return (
    <form onSubmit={submit} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <label className={labelCls} htmlFor="cert-name">Certification name *</label>
        <input id="cert-name" data-testid="cert-name" className={inputCls} value={form.name} onChange={(e) => set({ name: e.target.value })} required maxLength={120} />
      </div>
      <div>
        <label className={labelCls} htmlFor="cert-issuer">Issuer</label>
        <input id="cert-issuer" data-testid="cert-issuer" className={inputCls} value={form.issuer} onChange={(e) => set({ issuer: e.target.value })} maxLength={120} />
      </div>
      <div>
        <label className={labelCls} htmlFor="cert-credential-id">Credential ID</label>
        <input id="cert-credential-id" data-testid="cert-credential-id" className={inputCls} value={form.credentialId} onChange={(e) => set({ credentialId: e.target.value })} maxLength={120} />
      </div>
      <div>
        <label className={labelCls} htmlFor="cert-issued">Issued date</label>
        <input id="cert-issued" data-testid="cert-issued" type="date" className={inputCls} value={form.issuedDate} onChange={(e) => set({ issuedDate: e.target.value })} />
      </div>
      <div>
        <label className={labelCls} htmlFor="cert-expiry">Expiry date</label>
        <input id="cert-expiry" data-testid="cert-expiry" type="date" className={inputCls} value={form.expiryDate} onChange={(e) => set({ expiryDate: e.target.value })} />
      </div>
      <div>
        <label className={labelCls} htmlFor="cert-credit-label">Credit label *</label>
        <input id="cert-credit-label" data-testid="cert-credit-label" className={inputCls} value={form.creditLabel} onChange={(e) => set({ creditLabel: e.target.value })} required maxLength={30} placeholder="CE credits, CPEs, PDUs…" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={labelCls} htmlFor="cert-credits-earned">Credits earned</label>
          <input id="cert-credits-earned" data-testid="cert-credits-earned" type="number" min={0} max={100000} className={inputCls} value={form.creditsEarned} onChange={(e) => set({ creditsEarned: e.target.value })} />
        </div>
        <div>
          <label className={labelCls} htmlFor="cert-credits-required">Credits required</label>
          <input id="cert-credits-required" data-testid="cert-credits-required" type="number" min={0} max={100000} className={inputCls} value={form.creditsRequired} onChange={(e) => set({ creditsRequired: e.target.value })} />
        </div>
      </div>
      <div>
        <label className={labelCls} htmlFor="cert-fee">Renewal fee</label>
        <input id="cert-fee" data-testid="cert-fee" className={inputCls} value={form.renewalFee} onChange={(e) => set({ renewalFee: e.target.value })} maxLength={60} placeholder="$150" />
      </div>
      <div>
        <label className={labelCls} htmlFor="cert-category">Category</label>
        <select id="cert-category" data-testid="cert-category" className={inputCls} value={form.categoryId} onChange={(e) => set({ categoryId: e.target.value })}>
          <option value="">Uncategorized</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </div>
      <div>
        <label className={labelCls} htmlFor="cert-workflow">Workflow status</label>
        <select id="cert-workflow" data-testid="cert-workflow" className={inputCls} value={form.workflow} onChange={(e) => set({ workflow: e.target.value as Workflow })}>
          {(Object.keys(WORKFLOW_LABELS) as Workflow[]).map((w) => (
            <option key={w} value={w}>{WORKFLOW_LABELS[w]}</option>
          ))}
        </select>
      </div>
      <div>
        <label className={labelCls} htmlFor="cert-portal">Issuer portal URL</label>
        <input id="cert-portal" data-testid="cert-portal" className={inputCls} value={form.portalUrl} onChange={(e) => set({ portalUrl: e.target.value })} maxLength={500} placeholder="https://…" />
      </div>
      <div className="sm:col-span-2">
        <label className={labelCls} htmlFor="cert-window">Renewal window</label>
        <input id="cert-window" data-testid="cert-window" className={inputCls} value={form.renewalWindow} onChange={(e) => set({ renewalWindow: e.target.value })} maxLength={300} placeholder="Opens 90 days before expiry" />
      </div>
      <div className="sm:col-span-2">
        <label className={labelCls} htmlFor="cert-steps">Renewal steps</label>
        <textarea id="cert-steps" data-testid="cert-steps" className={inputCls} rows={3} value={form.renewalSteps} onChange={(e) => set({ renewalSteps: e.target.value })} maxLength={3000} />
      </div>
      <div className="sm:col-span-2">
        <label className={labelCls} htmlFor="cert-notes">Notes</label>
        <textarea id="cert-notes" data-testid="cert-notes" className={inputCls} rows={3} value={form.notes} onChange={(e) => set({ notes: e.target.value })} maxLength={2000} />
      </div>
      <div className="sm:col-span-2">
        <span className={labelCls}>Certificate file</span>
        <div className="rounded-lg border border-dashed border-[var(--border)] bg-[var(--bg)] p-3">
          {shownFile ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm" data-testid="cert-file-current">
              <span className="flex min-w-0 items-center gap-2">
                {shownFile.type === "application/pdf" ? <FileText size={16} className="shrink-0 text-[var(--violet)]" /> : <ImageIcon size={16} className="shrink-0 text-[var(--violet)]" />}
                <span className="truncate">{shownFile.name}</span>
                <span className="shrink-0 text-xs text-[var(--dim)]">{formatBytes(shownFile.size)}</span>
              </span>
              <button type="button" data-testid="cert-file-remove" className={btnGhost} onClick={() => setFileChange({ kind: "remove" })}>
                <Trash2 size={14} /> Remove
              </button>
            </div>
          ) : (
            <p className="text-sm text-[var(--dim)]">No file yet. Add the PDF, JPEG or PNG of your certificate (up to 10 MB).</p>
          )}
          <label className={`${btnGhost} mt-2 cursor-pointer`}>
            <Upload size={14} /> {shownFile ? "Replace file" : "Choose file"}
            <input
              type="file"
              data-testid="cert-file"
              className="sr-only"
              accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png"
              onChange={async (e) => {
                const chosen = e.target.files?.[0];
                e.target.value = "";
                if (!chosen) return;
                setFileError(null);
                try {
                  setFileChange({ kind: "set", file: await prepareCertificateFile(chosen) });
                } catch (err) {
                  setFileError(err instanceof Error ? err.message : "That file can't be used.");
                }
              }}
            />
          </label>
          <p className="mt-2 text-xs text-[var(--dim)]">Kept in this browser only, and included in backups.</p>
          <FormError error={fileError} />
        </div>
      </div>
      <div className="sm:col-span-2">
        <FormError error={error} />
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className={btnGhost} onClick={onCancel}>Cancel</button>
          <button type="submit" data-testid="cert-save" className={btnPrimary} disabled={saving}>{saving ? "Saving…" : "Save certification"}</button>
        </div>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// PBQ form (add / edit)
// ---------------------------------------------------------------------------

interface PbqFormState {
  title: string;
  certification: string;
  category: string;
  difficulty: Difficulty;
  status: PbqStatus;
  attempts: string;
  lastScore: string;
  bestScore: string;
  lastPracticed: string;
  nextReview: string;
  resourceUrl: string;
  retakePlan: string;
  notes: string;
}

const EMPTY_PBQ_FORM: PbqFormState = {
  title: "",
  certification: "",
  category: "",
  difficulty: "",
  status: "not_started",
  attempts: "0",
  lastScore: "",
  bestScore: "",
  lastPracticed: "",
  nextReview: "",
  resourceUrl: "",
  retakePlan: "",
  notes: "",
};

function pbqToForm(pbq: Pbq): PbqFormState {
  return {
    title: pbq.title,
    certification: pbq.certification,
    category: pbq.category,
    difficulty: pbq.difficulty,
    status: pbq.status,
    attempts: String(pbq.attempts),
    lastScore: pbq.lastScore == null ? "" : String(pbq.lastScore),
    bestScore: pbq.bestScore == null ? "" : String(pbq.bestScore),
    lastPracticed: pbq.lastPracticed ?? "",
    nextReview: pbq.nextReview ?? "",
    resourceUrl: pbq.resourceUrl,
    retakePlan: pbq.retakePlan,
    notes: pbq.notes,
  };
}

function formToPbq(form: PbqFormState): PbqInput {
  const num = (v: string) => (v.trim() === "" ? null : Number(v));
  return {
    title: form.title,
    certification: form.certification,
    category: form.category,
    difficulty: form.difficulty,
    status: form.status,
    attempts: form.attempts.trim() === "" ? 0 : Number(form.attempts),
    lastScore: num(form.lastScore),
    bestScore: num(form.bestScore),
    lastPracticed: form.lastPracticed || null,
    nextReview: form.nextReview || null,
    resourceUrl: form.resourceUrl,
    retakePlan: form.retakePlan,
    notes: form.notes,
  };
}

function PbqForm({
  initial,
  onSubmit,
  onCancel,
}: {
  initial: PbqFormState;
  onSubmit: (input: PbqInput) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState<PbqFormState>(initial);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<PbqFormState>) => setForm((f) => ({ ...f, ...patch }));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    try {
      onSubmit(formToPbq(form));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the PBQ.");
    }
  };

  return (
    <form onSubmit={submit} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <label className={labelCls} htmlFor="pbq-title">PBQ title *</label>
        <input id="pbq-title" data-testid="pbq-title" className={inputCls} value={form.title} onChange={(e) => set({ title: e.target.value })} required maxLength={160} />
      </div>
      <div>
        <label className={labelCls} htmlFor="pbq-certification">For certification</label>
        <input id="pbq-certification" data-testid="pbq-certification" className={inputCls} value={form.certification} onChange={(e) => set({ certification: e.target.value })} maxLength={120} />
      </div>
      <div>
        <label className={labelCls} htmlFor="pbq-category">Topic / category</label>
        <input id="pbq-category" data-testid="pbq-category" className={inputCls} value={form.category} onChange={(e) => set({ category: e.target.value })} maxLength={80} />
      </div>
      <div>
        <label className={labelCls} htmlFor="pbq-difficulty">Difficulty</label>
        <select id="pbq-difficulty" data-testid="pbq-difficulty" className={inputCls} value={form.difficulty} onChange={(e) => set({ difficulty: e.target.value as Difficulty })}>
          <option value="">—</option>
          <option value="easy">Easy</option>
          <option value="medium">Medium</option>
          <option value="hard">Hard</option>
        </select>
      </div>
      <div>
        <label className={labelCls} htmlFor="pbq-status">Practice status</label>
        <select id="pbq-status" data-testid="pbq-status" className={inputCls} value={form.status} onChange={(e) => set({ status: e.target.value as PbqStatus })}>
          {(Object.keys(PBQ_STATUS_LABELS) as PbqStatus[]).map((s) => (
            <option key={s} value={s}>{PBQ_STATUS_LABELS[s]}</option>
          ))}
        </select>
      </div>
      <div>
        <label className={labelCls} htmlFor="pbq-attempts">Attempts</label>
        <input id="pbq-attempts" data-testid="pbq-attempts-input" type="number" min={0} max={100000} className={inputCls} value={form.attempts} onChange={(e) => set({ attempts: e.target.value })} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={labelCls} htmlFor="pbq-last-score">Last score %</label>
          <input id="pbq-last-score" data-testid="pbq-last-score" type="number" min={0} max={100} className={inputCls} value={form.lastScore} onChange={(e) => set({ lastScore: e.target.value })} />
        </div>
        <div>
          <label className={labelCls} htmlFor="pbq-best-score">Best score %</label>
          <input id="pbq-best-score" data-testid="pbq-best-score" type="number" min={0} max={100} className={inputCls} value={form.bestScore} onChange={(e) => set({ bestScore: e.target.value })} />
        </div>
      </div>
      <div>
        <label className={labelCls} htmlFor="pbq-last-practiced">Last practiced</label>
        <input id="pbq-last-practiced" data-testid="pbq-last-practiced" type="date" className={inputCls} value={form.lastPracticed} onChange={(e) => set({ lastPracticed: e.target.value })} />
      </div>
      <div>
        <label className={labelCls} htmlFor="pbq-next-review">Next review</label>
        <input id="pbq-next-review" data-testid="pbq-next-review" type="date" className={inputCls} value={form.nextReview} onChange={(e) => set({ nextReview: e.target.value })} />
      </div>
      <div className="sm:col-span-2">
        <label className={labelCls} htmlFor="pbq-resource">Resource URL</label>
        <input id="pbq-resource" data-testid="pbq-resource" className={inputCls} value={form.resourceUrl} onChange={(e) => set({ resourceUrl: e.target.value })} maxLength={500} placeholder="https://…" />
      </div>
      <div className="sm:col-span-2">
        <label className={labelCls} htmlFor="pbq-retake">Retake plan</label>
        <textarea id="pbq-retake" data-testid="pbq-retake" className={inputCls} rows={3} value={form.retakePlan} onChange={(e) => set({ retakePlan: e.target.value })} maxLength={3000} />
      </div>
      <div className="sm:col-span-2">
        <label className={labelCls} htmlFor="pbq-notes">Notes</label>
        <textarea id="pbq-notes" data-testid="pbq-notes" className={inputCls} rows={3} value={form.notes} onChange={(e) => set({ notes: e.target.value })} maxLength={2000} />
      </div>
      <div className="sm:col-span-2">
        <FormError error={error} />
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className={btnGhost} onClick={onCancel}>Cancel</button>
          <button type="submit" data-testid="pbq-save" className={btnPrimary}>Save PBQ</button>
        </div>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------

function CertCard({
  cert,
  categoryName,
  onEdit,
  onRenew,
  onDelete,
  onViewFile,
}: {
  cert: CertificationView;
  categoryName: string | null;
  onEdit: () => void;
  onRenew: () => void;
  onDelete: () => void;
  onViewFile: () => void;
}) {
  const creditPct =
    cert.creditsEarned != null && cert.creditsRequired != null && cert.creditsRequired > 0
      ? Math.min(100, Math.round((cert.creditsEarned / cert.creditsRequired) * 100))
      : null;
  return (
    <article data-testid={`cert-card-${cert.id}`} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex flex-wrap items-center gap-2 text-base font-semibold sm:text-lg">
            <Award size={18} className="shrink-0 text-[var(--accent)]" />
            <span className="break-words">{cert.name}</span>
            {cert.isDemo && <Pill tone="violet">Sample</Pill>}
          </h3>
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            {[cert.issuer, cert.credentialId ? `ID ${cert.credentialId}` : "", categoryName ?? ""].filter(Boolean).join(" · ") || "—"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" data-testid={`cert-renew-${cert.id}`} className={btnGhost} onClick={onRenew}>
            <RefreshCw size={14} /> Renew
          </button>
          <button type="button" data-testid={`cert-edit-${cert.id}`} className={iconBtn} onClick={onEdit} aria-label={`Edit ${cert.name}`}>
            <Pencil size={15} />
          </button>
          <button type="button" data-testid={`cert-delete-${cert.id}`} className={iconBtn} onClick={onDelete} aria-label={`Delete ${cert.name}`}>
            <Trash2 size={15} />
          </button>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Pill tone={renewalTone(cert.renewalStatus)} testId={`cert-status-${cert.id}`}>
          {cert.renewalStatus === "current" && <CheckCircle2 size={12} />}
          {cert.renewalStatus === "due_soon" && <Clock3 size={12} />}
          {cert.renewalStatus === "expired" && <TriangleAlert size={12} />}
          {RENEWAL_LABELS[cert.renewalStatus]}
        </Pill>
        <Pill tone="dim" testId={`cert-days-${cert.id}`}>{daysText(cert)}</Pill>
        <Pill tone="cyan">{WORKFLOW_LABELS[cert.workflow]}</Pill>
        {cert.renewalFee && <Pill tone="dim">Fee {cert.renewalFee}</Pill>}
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-sm lg:grid-cols-4">
        <div>
          <dt className="text-xs uppercase tracking-wide text-[var(--dim)]">Issued</dt>
          <dd>{fmtDate(cert.issuedDate)}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wide text-[var(--dim)]">Expires</dt>
          <dd>{fmtDate(cert.expiryDate)}</dd>
        </div>
        <div className="col-span-2">
          <dt className="text-xs uppercase tracking-wide text-[var(--dim)]">{cert.creditLabel}</dt>
          <dd data-testid={`cert-credits-${cert.id}`}>
            {cert.creditsEarned == null && cert.creditsRequired == null
              ? "Not tracked"
              : `${cert.creditsEarned ?? 0} of ${cert.creditsRequired ?? "—"} earned${creditPct != null ? ` (${creditPct}%)` : ""}`}
          </dd>
          {creditPct != null && (
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[var(--surface-2)]">
              <div className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-violet-400" style={{ width: `${creditPct}%` }} />
            </div>
          )}
        </div>
      </dl>

      {cert.renewalWindow && (
        <p className="mt-3 flex items-start gap-2 text-sm text-[var(--dim)]">
          <CalendarClock size={15} className="mt-0.5 shrink-0" /> {cert.renewalWindow}
        </p>
      )}
      {cert.renewalSteps && (
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer text-[var(--accent)]">Renewal steps</summary>
          <p className="mt-1 whitespace-pre-line text-[var(--dim)]">{cert.renewalSteps}</p>
        </details>
      )}
      {cert.notes && <p className="mt-2 whitespace-pre-line text-sm text-[var(--dim)]">{cert.notes}</p>}
      {safeLink(cert.portalUrl) && (
        <a className="mt-2 inline-flex items-center gap-1 text-sm text-[var(--accent)] hover:underline" href={safeLink(cert.portalUrl)} target="_blank" rel="noreferrer">
          Issuer portal <ExternalLink size={13} />
        </a>
      )}
      {cert.certificate && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm" data-testid={`cert-file-${cert.id}`}>
          <CertificateThumb certId={cert.id} meta={cert.certificate} />
          <span className="min-w-0 flex-1">
            <span className="block truncate">{cert.certificate.name}</span>
            <span className="block text-xs text-[var(--dim)]">
              Certificate · {cert.certificate.type === "application/pdf" ? "PDF" : cert.certificate.type === "image/png" ? "PNG" : "JPEG"} · {formatBytes(cert.certificate.size)}
            </span>
          </span>
          <button type="button" data-testid={`cert-file-view-${cert.id}`} className={btnGhost} onClick={onViewFile}>
            <Paperclip size={14} /> View
          </button>
        </div>
      )}
    </article>
  );
}

function PbqCard({
  pbq,
  onEdit,
  onLog,
  onDelete,
}: {
  pbq: Pbq;
  onEdit: () => void;
  onLog: () => void;
  onDelete: () => void;
}) {
  const statusTone = pbq.status === "mastered" ? "ok" : pbq.status === "confident" ? "cyan" : pbq.status === "practicing" ? "warn" : "dim";
  return (
    <article data-testid={`pbq-card-${pbq.id}`} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex flex-wrap items-center gap-2 text-base font-semibold sm:text-lg">
            <BookOpenCheck size={18} className="shrink-0 text-[var(--violet)]" />
            <span className="break-words">{pbq.title}</span>
            {pbq.isDemo && <Pill tone="violet">Sample</Pill>}
          </h3>
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            {[pbq.certification, pbq.category].filter(Boolean).join(" · ") || "—"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" data-testid={`pbq-log-${pbq.id}`} className={btnGhost} onClick={onLog}>
            <History size={14} /> Log attempt
          </button>
          <button type="button" data-testid={`pbq-edit-${pbq.id}`} className={iconBtn} onClick={onEdit} aria-label={`Edit ${pbq.title}`}>
            <Pencil size={15} />
          </button>
          <button type="button" data-testid={`pbq-delete-${pbq.id}`} className={iconBtn} onClick={onDelete} aria-label={`Delete ${pbq.title}`}>
            <Trash2 size={15} />
          </button>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Pill tone={statusTone} testId={`pbq-status-${pbq.id}`}>{PBQ_STATUS_LABELS[pbq.status]}</Pill>
        {pbq.difficulty && <Pill tone="dim">{DIFFICULTY_LABELS[pbq.difficulty]}</Pill>}
        <Pill tone="dim" testId={`pbq-attempts-${pbq.id}`}>{pbq.attempts} attempt{pbq.attempts === 1 ? "" : "s"}</Pill>
        {pbq.nextReview && <Pill tone="cyan">Review {fmtDate(pbq.nextReview)}</Pill>}
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-sm lg:grid-cols-4">
        <div>
          <dt className="text-xs uppercase tracking-wide text-[var(--dim)]">Last score</dt>
          <dd data-testid={`pbq-last-${pbq.id}`}>{pbq.lastScore == null ? "—" : `${pbq.lastScore}%`}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wide text-[var(--dim)]">Best score</dt>
          <dd data-testid={`pbq-best-${pbq.id}`}>{pbq.bestScore == null ? "—" : `${pbq.bestScore}%`}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wide text-[var(--dim)]">Last practiced</dt>
          <dd>{fmtDate(pbq.lastPracticed)}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wide text-[var(--dim)]">Next review</dt>
          <dd>{fmtDate(pbq.nextReview)}</dd>
        </div>
      </dl>

      {pbq.retakePlan && (
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer text-[var(--accent)]">Retake plan</summary>
          <p className="mt-1 whitespace-pre-line text-[var(--dim)]">{pbq.retakePlan}</p>
        </details>
      )}
      {pbq.notes && <p className="mt-2 whitespace-pre-line text-sm text-[var(--dim)]">{pbq.notes}</p>}
      {safeLink(pbq.resourceUrl) && (
        <a className="mt-2 inline-flex items-center gap-1 text-sm text-[var(--accent)] hover:underline" href={safeLink(pbq.resourceUrl)} target="_blank" rel="noreferrer">
          Practice resource <ExternalLink size={13} />
        </a>
      )}
    </article>
  );
}

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------

type View = "certs" | "pbqs";
type CategoryFilter = "all" | "none" | number;

type Dialog =
  | { kind: "none" }
  | { kind: "cert-new" }
  | { kind: "cert-edit"; cert: CertificationView }
  | { kind: "cert-renew"; cert: CertificationView }
  | { kind: "cert-delete"; cert: CertificationView }
  | { kind: "category-new" }
  | { kind: "category-rename"; category: Category }
  | { kind: "category-delete"; category: Category }
  | { kind: "pbq-new" }
  | { kind: "pbq-edit"; pbq: Pbq }
  | { kind: "pbq-log"; pbq: Pbq }
  | { kind: "pbq-delete"; pbq: Pbq }
  | { kind: "backup" }
  | { kind: "file-view"; cert: CertificationView };

function daysAgo(iso: string): string {
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return `${days} days ago`;
}

// Backup, restore and spreadsheet export in one dialog.
function BackupDialog({ state, onChanged, onClose }: { state: TrackerState; onChanged: () => void; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState<{ name: string; text: string; preview: BackupPreview } | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [canUndo, setCanUndo] = useState(() => backup.canUndoRestore());

  const ownCount =
    state.certifications.filter((c) => !c.isDemo).length + state.pbqs.filter((p) => !p.isDemo).length;
  const changedSince = !!state.lastChangedAt && (!state.lastBackupAt || state.lastChangedAt > state.lastBackupAt);
  const fileCount = state.certifications.filter((c) => c.certificate).length;

  const guard = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

  const doRestore = (mode: "replace" | "merge") =>
    guard(async () => {
      if (!pending) return;
      await snapshotForUndo();
      const result = backup.restoreBackup(pending.text, mode);
      await writeRestoredFiles(result.files, mode === "replace");
      await pruneCertificateFiles(store.getState().certifications.map((c) => c.id));
      onChanged();
      setPending(null);
      setConfirmReplace(false);
      setCanUndo(true);
      const skipped = result.skipped.certifications + result.skipped.pbqs;
      setMessage(
        `Restored ${plural(result.added.certifications, "certification")}, ${plural(result.added.pbqs, "PBQ")} and ${plural(result.added.files, "certificate file")}.` +
          (skipped ? ` Skipped ${plural(skipped, "duplicate")} already here.` : ""),
      );
    });

  return (
    <Modal title="Backup and export" onClose={onClose} testId="backup-dialog">
      <section>
        <h3 className="flex items-center gap-2 text-sm font-semibold"><Archive size={15} className="text-[var(--accent)]" /> Back up everything</h3>
        <p className="mt-1 text-sm text-[var(--dim)]">
          One file with every category, certification, PBQ and certificate file. Keep it somewhere safe, like your cloud drive, so a cleared
          browser or a new device doesn&apos;t cost you your records.
        </p>
        <p className="mt-2 text-sm" data-testid="backup-status">
          {state.lastBackupAt ? `Last backup ${daysAgo(state.lastBackupAt)}` : "No backup yet"}
          {changedSince && ownCount > 0 ? ", and you've made changes since." : "."}
        </p>
        <button
          type="button"
          data-testid="backup-download"
          className={`${btnPrimary} mt-3`}
          disabled={busy}
          onClick={() =>
            guard(async () => {
              const files = await backupEntries();
              const { filename, text } = backup.exportBackup(files);
              downloadText(filename, text, "application/json");
              onChanged();
              setMessage(`Saved ${filename}${fileCount ? ` with ${plural(fileCount, "certificate file")}` : ""}.`);
            })
          }
        >
          <Download size={15} /> Download backup
        </button>
      </section>

      <section className="mt-6 border-t border-[var(--border)] pt-5">
        <h3 className="flex items-center gap-2 text-sm font-semibold"><Upload size={15} className="text-[var(--accent)]" /> Restore from a backup</h3>
        <p className="mt-1 text-sm text-[var(--dim)]">Pick a backup file. Nothing changes until you choose how to restore it.</p>
        <label className={`${btnGhost} mt-3 cursor-pointer`}>
          <Upload size={14} /> Choose backup file
          <input
            type="file"
            data-testid="restore-file"
            className="sr-only"
            accept="application/json,.json"
            onChange={(e) => {
              const chosen = e.target.files?.[0];
              e.target.value = "";
              if (!chosen) return;
              void guard(async () => {
                setPending(null);
                setConfirmReplace(false);
                const text = await chosen.text();
                setPending({ name: chosen.name, text, preview: backup.previewBackup(text) });
              });
            }}
          />
        </label>
        {pending && (
          <div className="mt-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3 text-sm" data-testid="restore-preview">
            <p>
              <strong>{pending.name}</strong>
              {pending.preview.exportedAt ? `, made ${fmtStamp(pending.preview.exportedAt)}` : ""}, holds{" "}
              {plural(pending.preview.certifications, "certification")}, {plural(pending.preview.pbqs, "PBQ")},{" "}
              {plural(pending.preview.categories, "category", "categories")} and {plural(pending.preview.files, "certificate file")}.
              {pending.preview.samples > 0 ? ` ${plural(pending.preview.samples, "of them is sample data", "of them are sample data")}.` : ""}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" data-testid="restore-merge" className={btnPrimary} disabled={busy} onClick={() => doRestore("merge")}>
                Add to what&apos;s here
              </button>
              {!confirmReplace ? (
                <button type="button" data-testid="restore-replace" className={btnDanger} disabled={busy} onClick={() => setConfirmReplace(true)}>
                  Replace everything
                </button>
              ) : (
                <button type="button" data-testid="restore-replace-confirm" className={btnDanger} disabled={busy} onClick={() => doRestore("replace")}>
                  Yes, replace all {state.certifications.length + state.pbqs.length} current records
                </button>
              )}
            </div>
            <p className="mt-2 text-xs text-[var(--dim)]">
              Adding skips certifications and PBQs you already have. Either way you can undo the restore afterwards.
            </p>
          </div>
        )}
        {canUndo && (
          <button
            type="button"
            data-testid="restore-undo"
            className={`${btnGhost} mt-3`}
            disabled={busy}
            onClick={() =>
              guard(async () => {
                backup.undoRestore();
                await restoreUndoSnapshot();
                await pruneCertificateFiles(store.getState().certifications.map((c) => c.id));
                onChanged();
                setCanUndo(false);
                setMessage("Put things back as they were before the last restore.");
              })
            }
          >
            <Undo2 size={14} /> Undo last restore
          </button>
        )}
      </section>

      <section className="mt-6 border-t border-[var(--border)] pt-5">
        <h3 className="flex items-center gap-2 text-sm font-semibold"><FileSpreadsheet size={15} className="text-[var(--accent)]" /> Export to a spreadsheet</h3>
        <p className="mt-1 text-sm text-[var(--dim)]">CSV files that open in Excel, Google Sheets or Numbers. These are for reading and sharing; restore uses the backup file.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="export-certs-csv"
            className={btnGhost}
            onClick={() => {
              const { filename, text } = backup.certificationsCsv();
              downloadText(filename, text, "text/csv");
              setMessage(`Saved ${filename}.`);
            }}
          >
            <FileSpreadsheet size={14} /> Certifications
          </button>
          <button
            type="button"
            data-testid="export-pbqs-csv"
            className={btnGhost}
            onClick={() => {
              const { filename, text } = backup.pbqsCsv();
              downloadText(filename, text, "text/csv");
              setMessage(`Saved ${filename}.`);
            }}
          >
            <FileSpreadsheet size={14} /> PBQs
          </button>
        </div>
      </section>

      {message && (
        <p className="mt-5 flex items-start gap-2 rounded-lg border border-emerald-400/30 bg-emerald-400/10 px-3 py-2 text-sm text-emerald-200" data-testid="backup-message">
          <CheckCircle2 size={16} className="mt-0.5 shrink-0" /> {message}
        </p>
      )}
      <FormError error={error} />
    </Modal>
  );
}

export function App() {
  const [state, setState] = useState<TrackerState>(() => store.getState());
  const [view, setView] = useState<View>("certs");
  const [filter, setFilter] = useState<CategoryFilter>("all");
  const [dialog, setDialog] = useState<Dialog>({ kind: "none" });
  const [categoryName, setCategoryName] = useState("");
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [renewForm, setRenewForm] = useState({ issuedDate: todayStr(), expiryDate: "", resetCredits: true });
  const [renewError, setRenewError] = useState<string | null>(null);
  const [attemptForm, setAttemptForm] = useState({ score: "", date: todayStr(), nextReview: "" });
  const [attemptError, setAttemptError] = useState<string | null>(null);

  const refresh = () => setState(store.getState());
  const close = () => setDialog({ kind: "none" });

  const counts = useMemo(() => {
    const dueSoon = state.certifications.filter((c) => c.renewalStatus === "due_soon").length;
    const expired = state.certifications.filter((c) => c.renewalStatus === "expired").length;
    const reviewsDue = state.pbqs.filter((p) => p.nextReview && p.nextReview <= todayStr()).length;
    return { total: state.certifications.length, dueSoon, expired, pbqs: state.pbqs.length, reviewsDue };
  }, [state]);

  const ownRecords = state.certifications.some((c) => !c.isDemo) || state.pbqs.some((p) => !p.isDemo);
  const needsBackup =
    ownRecords && !!state.lastChangedAt && (!state.lastBackupAt || state.lastChangedAt > state.lastBackupAt);

  // Clear out any stored files whose certification is gone (for example after
  // the browser's localStorage was cleared but its file storage wasn't).
  useEffect(() => {
    pruneCertificateFiles(store.getState().certifications.map((c) => c.id)).catch(() => {});
  }, []);
  const pruneFiles = () => {
    pruneCertificateFiles(store.getState().certifications.map((c) => c.id)).catch(() => {});
  };

  const applyFileChange = async (certId: number, change: FileChange) => {
    if (change.kind === "set") {
      await saveCertificateFile(certId, change.file);
      store.setCertificate(certId, change.file.meta);
    } else if (change.kind === "remove") {
      store.setCertificate(certId, null);
      await deleteCertificateFile(certId);
    }
  };

  const hasDemo = state.certifications.some((c) => c.isDemo) || state.pbqs.some((p) => p.isDemo);
  const isEmpty = state.certifications.length === 0 && state.pbqs.length === 0 && state.categories.length === 0;

  const visibleCerts = useMemo(() => {
    if (filter === "all") return state.certifications;
    if (filter === "none") return state.certifications.filter((c) => c.categoryId === null);
    return state.certifications.filter((c) => c.categoryId === filter);
  }, [state, filter]);

  const selectedCategory = typeof filter === "number" ? state.categories.find((c) => c.id === filter) ?? null : null;
  const categoryNameOf = (id: number | null) => (id === null ? null : state.categories.find((c) => c.id === id)?.name ?? null);

  const tabCls = (active: boolean) =>
    `rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors ${
      active
        ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
        : "border-[var(--border)] bg-[var(--surface)] text-[var(--dim)] hover:text-[var(--text)]"
    }`;

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <div className="mx-auto w-full max-w-6xl px-4 pb-16 pt-6 sm:px-6">
        {/* Header */}
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="bg-gradient-to-r from-cyan-300 via-sky-400 to-violet-400 bg-clip-text text-2xl font-bold text-transparent sm:text-3xl">
              Certification Renewal &amp; PBQ Tracker
            </h1>
            <p className="mt-1 max-w-xl text-sm text-[var(--dim)]">
              Renewal dates, CE credit progress and PBQ practice in one place. Renewal status is computed from
              expiry dates.{" "}
              {state.lastCheckedAt ? `Last checked ${fmtStamp(state.lastCheckedAt)}.` : "Not checked yet. Press Refresh status to stamp it."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" data-testid="open-backup" className={`${btnGhost} relative`} onClick={() => setDialog({ kind: "backup" })}>
              <Archive size={15} /> Backup &amp; export
              {needsBackup && (
                <span
                  data-testid="backup-nudge"
                  title="You have changes that aren't in a backup yet"
                  className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-[var(--warn)]"
                />
              )}
            </button>
            <button
              type="button"
              data-testid="refresh-status"
              className={btnGhost}
              onClick={() => {
                store.refreshRenewalStatus();
                refresh();
              }}
            >
              <RefreshCw size={15} /> Refresh status
            </button>
          </div>
        </header>

        {/* Summary */}
        <section className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Summary">
          {[
            { label: "Certifications tracked", value: counts.total, icon: Award },
            { label: "Due soon (≤ 90 days)", value: counts.dueSoon, icon: Clock3 },
            { label: "Expired", value: counts.expired, icon: TriangleAlert },
            { label: "PBQs tracked", value: counts.pbqs, icon: BookOpenCheck },
          ].map(({ label, value, icon: Icon }) => (
            <div key={label} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs uppercase tracking-wide text-[var(--dim)]">{label}</p>
                <Icon size={16} className="text-[var(--accent)]" />
              </div>
              <p className="mt-1 text-3xl font-bold" data-testid={`stat-${label}`}>{value}</p>
            </div>
          ))}
        </section>

        {/* View tabs */}
        <nav className="mt-8 flex flex-wrap items-center gap-2" aria-label="Views">
          <button type="button" data-testid="tab-certs" className={tabCls(view === "certs")} onClick={() => setView("certs")}>
            Certifications
          </button>
          <button type="button" data-testid="tab-pbqs" className={tabCls(view === "pbqs")} onClick={() => setView("pbqs")}>
            PBQ practice{counts.reviewsDue > 0 ? ` · ${counts.reviewsDue} review${counts.reviewsDue === 1 ? "" : "s"} due` : ""}
          </button>
          <span className="mx-1 hidden h-5 w-px bg-[var(--border)] sm:block" />
          {isEmpty ? (
            <button
              type="button"
              data-testid="load-sample"
              className={btnGhost}
              onClick={() => {
                store.loadDemoData();
                refresh();
              }}
            >
              <Sparkles size={15} /> Load sample data
            </button>
          ) : hasDemo ? (
            <button
              type="button"
              data-testid="clear-sample"
              className={btnGhost}
              onClick={() => {
                store.clearDemoData();
                pruneFiles();
                refresh();
              }}
            >
              <FlaskConical size={15} /> Clear sample data
            </button>
          ) : null}
        </nav>

        {hasDemo && (
          <p className="mt-3 rounded-lg border border-violet-400/30 bg-violet-400/10 px-3 py-2 text-sm text-violet-200">
            Sample entries are fictional and marked “Sample” — they exist only so you can try the tracker. Your own
            entries are never touched when you clear them.
          </p>
        )}

        {/* Certifications view */}
        {view === "certs" && (
          <section className="mt-5">
            <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Certification categories">
              <button type="button" data-testid="cat-tab-all" className={tabCls(filter === "all")} onClick={() => setFilter("all")}>
                All
              </button>
              {state.categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  data-testid={`cat-tab-${c.id}`}
                  className={tabCls(filter === c.id)}
                  onClick={() => setFilter(c.id)}
                >
                  {c.name}
                </button>
              ))}
              <button type="button" data-testid="cat-tab-none" className={tabCls(filter === "none")} onClick={() => setFilter("none")}>
                Uncategorized
              </button>
              <button
                type="button"
                data-testid="add-category"
                className="inline-flex items-center gap-1 rounded-full border border-dashed border-[var(--border)] px-3 py-1.5 text-sm text-[var(--dim)] hover:border-[var(--accent)] hover:text-[var(--text)]"
                onClick={() => {
                  setCategoryName("");
                  setCategoryError(null);
                  setDialog({ kind: "category-new" });
                }}
              >
                <FolderPlus size={14} /> New category
              </button>
              {selectedCategory && (
                <>
                  <button
                    type="button"
                    data-testid="rename-category"
                    className={btnGhost}
                    onClick={() => {
                      setCategoryName(selectedCategory.name);
                      setCategoryError(null);
                      setDialog({ kind: "category-rename", category: selectedCategory });
                    }}
                  >
                    <Pencil size={14} /> Rename
                  </button>
                  <button
                    type="button"
                    data-testid="delete-category"
                    className={btnDanger}
                    onClick={() => setDialog({ kind: "category-delete", category: selectedCategory })}
                  >
                    <Trash2 size={14} /> Delete category
                  </button>
                </>
              )}
              <span className="flex-1" />
              <button type="button" data-testid="add-cert" className={btnPrimary} onClick={() => setDialog({ kind: "cert-new" })}>
                <Plus size={15} /> Add certification
              </button>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4">
              {visibleCerts.map((cert) => (
                <CertCard
                  key={cert.id}
                  cert={cert}
                  categoryName={categoryNameOf(cert.categoryId)}
                  onEdit={() => setDialog({ kind: "cert-edit", cert })}
                  onRenew={() => {
                    setRenewForm({ issuedDate: todayStr(), expiryDate: "", resetCredits: true });
                    setRenewError(null);
                    setDialog({ kind: "cert-renew", cert });
                  }}
                  onDelete={() => setDialog({ kind: "cert-delete", cert })}
                  onViewFile={() => setDialog({ kind: "file-view", cert })}
                />
              ))}
              {visibleCerts.length === 0 && (
                <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-8 text-center" data-testid="certs-empty">
                  <Award size={28} className="mx-auto text-[var(--dim)]" />
                  <p className="mt-2 font-medium">No certifications tracked here yet</p>
                  <p className="mx-auto mt-1 max-w-md text-sm text-[var(--dim)]">
                    The tracker ships empty — add your first certification with the button above, or load the
                    fictional sample data from the toolbar to see how it looks.
                  </p>
                </div>
              )}
            </div>
          </section>
        )}

        {/* PBQ view */}
        {view === "pbqs" && (
          <section className="mt-5">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm text-[var(--dim)]">
                Performance-based question practice: attempts, scores and review dates per topic.
              </p>
              <span className="flex-1" />
              <button type="button" data-testid="add-pbq" className={btnPrimary} onClick={() => setDialog({ kind: "pbq-new" })}>
                <Plus size={15} /> Add PBQ
              </button>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-4">
              {state.pbqs.map((pbq) => (
                <PbqCard
                  key={pbq.id}
                  pbq={pbq}
                  onEdit={() => setDialog({ kind: "pbq-edit", pbq })}
                  onLog={() => {
                    setAttemptForm({ score: "", date: todayStr(), nextReview: "" });
                    setAttemptError(null);
                    setDialog({ kind: "pbq-log", pbq });
                  }}
                  onDelete={() => setDialog({ kind: "pbq-delete", pbq })}
                />
              ))}
              {state.pbqs.length === 0 && (
                <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-8 text-center" data-testid="pbqs-empty">
                  <BookOpenCheck size={28} className="mx-auto text-[var(--dim)]" />
                  <p className="mt-2 font-medium">No PBQs tracked yet</p>
                  <p className="mx-auto mt-1 max-w-md text-sm text-[var(--dim)]">
                    Add a performance-based question topic to start tracking attempts and scores, or load the
                    fictional sample data from the toolbar.
                  </p>
                </div>
              )}
            </div>
          </section>
        )}

        <footer className="mt-12 border-t border-[var(--border)] pt-4 text-xs text-[var(--dim)]">
          Standalone build: your categories, certifications and PBQs are stored in this browser&apos;s localStorage
          on this device only, with certificate files in its IndexedDB. Nothing is sent anywhere, and there is no
          sync. Clearing the browser&apos;s site data clears the tracker, so keep a backup from Backup &amp; export.
        </footer>
      </div>

      {/* Dialogs */}
      {dialog.kind === "backup" && <BackupDialog state={state} onChanged={refresh} onClose={close} />}
      {dialog.kind === "file-view" && <CertificateViewer cert={dialog.cert} onClose={close} />}
      {dialog.kind === "cert-new" && (
        <Modal title="Add certification" onClose={close} testId="cert-form">
          <CertForm
            initial={EMPTY_CERT_FORM}
            categories={state.categories}
            onCancel={close}
            onSubmit={async (input, fileChange) => {
              const created = store.createCertification(input);
              try {
                await applyFileChange(created.id, fileChange);
              } finally {
                refresh();
              }
              close();
            }}
          />
        </Modal>
      )}
      {dialog.kind === "cert-edit" && (
        <Modal title={`Edit ${dialog.cert.name}`} onClose={close} testId="cert-form">
          <CertForm
            initial={certToForm(dialog.cert)}
            categories={state.categories}
            currentFile={dialog.cert.certificate ?? null}
            onCancel={close}
            onSubmit={async (input, fileChange) => {
              store.updateCertification(dialog.cert.id, input);
              try {
                await applyFileChange(dialog.cert.id, fileChange);
              } finally {
                refresh();
              }
              close();
            }}
          />
        </Modal>
      )}
      {dialog.kind === "cert-renew" && (
        <Modal title={`Mark renewed — ${dialog.cert.name}`} onClose={close} testId="renew-form">
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              try {
                store.renewCertification(dialog.cert.id, {
                  issuedDate: renewForm.issuedDate || null,
                  expiryDate: renewForm.expiryDate,
                  resetCredits: renewForm.resetCredits,
                });
                refresh();
                close();
              } catch (err) {
                setRenewError(err instanceof Error ? err.message : "Could not renew the certification.");
              }
            }}
            className="grid grid-cols-1 gap-3 sm:grid-cols-2"
          >
            <div>
              <label className={labelCls} htmlFor="renew-issued">New issued date</label>
              <input id="renew-issued" data-testid="renew-issued" type="date" className={inputCls} value={renewForm.issuedDate} onChange={(e) => setRenewForm((f) => ({ ...f, issuedDate: e.target.value }))} />
            </div>
            <div>
              <label className={labelCls} htmlFor="renew-expiry">New expiry date *</label>
              <input id="renew-expiry" data-testid="renew-expiry" type="date" className={inputCls} value={renewForm.expiryDate} onChange={(e) => setRenewForm((f) => ({ ...f, expiryDate: e.target.value }))} required />
            </div>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input
                type="checkbox"
                data-testid="renew-reset"
                checked={renewForm.resetCredits}
                onChange={(e) => setRenewForm((f) => ({ ...f, resetCredits: e.target.checked }))}
                className="h-4 w-4 accent-cyan-400"
              />
              Reset {dialog.cert.creditLabel} earned to zero for the new cycle
            </label>
            <div className="sm:col-span-2">
              <FormError error={renewError} />
              <div className="mt-4 flex justify-end gap-2">
                <button type="button" className={btnGhost} onClick={close}>Cancel</button>
                <button type="submit" data-testid="renew-save" className={btnPrimary}>
                  <CheckCircle2 size={15} /> Mark renewed
                </button>
              </div>
            </div>
          </form>
        </Modal>
      )}
      {dialog.kind === "cert-delete" && (
        <Modal title="Delete certification" onClose={close} testId="confirm-dialog">
          <p className="text-sm text-[var(--dim)]">
            Remove <strong className="text-[var(--text)]">{dialog.cert.name}</strong> from the tracker? This cannot
            be undone.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className={btnGhost} onClick={close}>Cancel</button>
            <button
              type="button"
              data-testid="confirm-delete"
              className={btnDanger}
              onClick={() => {
                store.deleteCertification(dialog.cert.id);
                pruneFiles();
                refresh();
                close();
              }}
            >
              <Trash2 size={15} /> Delete
            </button>
          </div>
        </Modal>
      )}
      {(dialog.kind === "category-new" || dialog.kind === "category-rename") && (
        <Modal title={dialog.kind === "category-new" ? "New category" : "Rename category"} onClose={close} testId="category-form">
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              try {
                if (dialog.kind === "category-new") {
                  const created = store.createCategory(categoryName);
                  setFilter(created.id);
                } else {
                  store.renameCategory(dialog.category.id, categoryName);
                }
                refresh();
                close();
              } catch (err) {
                setCategoryError(err instanceof Error ? err.message : "Could not save the category.");
              }
            }}
          >
            <label className={labelCls} htmlFor="category-name">Category name *</label>
            <input id="category-name" data-testid="category-name-input" className={inputCls} value={categoryName} onChange={(e) => setCategoryName(e.target.value)} required maxLength={60} placeholder="e.g. Cloud, Security, Networking" />
            <FormError error={categoryError} />
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className={btnGhost} onClick={close}>Cancel</button>
              <button type="submit" data-testid="category-save" className={btnPrimary}>Save category</button>
            </div>
          </form>
        </Modal>
      )}
      {dialog.kind === "category-delete" && (
        <Modal title="Delete category" onClose={close} testId="confirm-dialog">
          <p className="text-sm text-[var(--dim)]">
            Delete the <strong className="text-[var(--text)]">{dialog.category.name}</strong> category?
            Certifications filed under it are <strong className="text-[var(--text)]">not</strong> deleted — they
            become uncategorized.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className={btnGhost} onClick={close}>Cancel</button>
            <button
              type="button"
              data-testid="confirm-delete"
              className={btnDanger}
              onClick={() => {
                store.deleteCategory(dialog.category.id);
                setFilter("all");
                refresh();
                close();
              }}
            >
              <Trash2 size={15} /> Delete category
            </button>
          </div>
        </Modal>
      )}
      {dialog.kind === "pbq-new" && (
        <Modal title="Add PBQ" onClose={close} testId="pbq-form">
          <PbqForm
            initial={EMPTY_PBQ_FORM}
            onCancel={close}
            onSubmit={(input) => {
              store.createPbq(input);
              refresh();
              close();
            }}
          />
        </Modal>
      )}
      {dialog.kind === "pbq-edit" && (
        <Modal title={`Edit ${dialog.pbq.title}`} onClose={close} testId="pbq-form">
          <PbqForm
            initial={pbqToForm(dialog.pbq)}
            onCancel={close}
            onSubmit={(input) => {
              store.updatePbq(dialog.pbq.id, input);
              refresh();
              close();
            }}
          />
        </Modal>
      )}
      {dialog.kind === "pbq-log" && (
        <Modal title={`Log attempt — ${dialog.pbq.title}`} onClose={close} testId="attempt-form">
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              try {
                store.logPbqAttempt(dialog.pbq.id, {
                  score: attemptForm.score.trim() === "" ? null : Number(attemptForm.score),
                  date: attemptForm.date,
                  nextReview: attemptForm.nextReview || null,
                });
                refresh();
                close();
              } catch (err) {
                setAttemptError(err instanceof Error ? err.message : "Could not log the attempt.");
              }
            }}
            className="grid grid-cols-1 gap-3 sm:grid-cols-2"
          >
            <div>
              <label className={labelCls} htmlFor="attempt-score">Score % (optional)</label>
              <input id="attempt-score" data-testid="attempt-score" type="number" min={0} max={100} className={inputCls} value={attemptForm.score} onChange={(e) => setAttemptForm((f) => ({ ...f, score: e.target.value }))} />
            </div>
            <div>
              <label className={labelCls} htmlFor="attempt-date">Attempt date *</label>
              <input id="attempt-date" data-testid="attempt-date" type="date" className={inputCls} value={attemptForm.date} onChange={(e) => setAttemptForm((f) => ({ ...f, date: e.target.value }))} required />
            </div>
            <div className="sm:col-span-2">
              <label className={labelCls} htmlFor="attempt-next-review">Next review date (optional)</label>
              <input id="attempt-next-review" data-testid="attempt-next-review" type="date" className={inputCls} value={attemptForm.nextReview} onChange={(e) => setAttemptForm((f) => ({ ...f, nextReview: e.target.value }))} />
            </div>
            <div className="sm:col-span-2">
              <FormError error={attemptError} />
              <div className="mt-4 flex justify-end gap-2">
                <button type="button" className={btnGhost} onClick={close}>Cancel</button>
                <button type="submit" data-testid="attempt-save" className={btnPrimary}>
                  <ChevronRight size={15} /> Log attempt
                </button>
              </div>
            </div>
          </form>
        </Modal>
      )}
      {dialog.kind === "pbq-delete" && (
        <Modal title="Delete PBQ" onClose={close} testId="confirm-dialog">
          <p className="text-sm text-[var(--dim)]">
            Remove <strong className="text-[var(--text)]">{dialog.pbq.title}</strong> from the tracker? This cannot
            be undone.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className={btnGhost} onClick={close}>Cancel</button>
            <button
              type="button"
              data-testid="confirm-delete"
              className={btnDanger}
              onClick={() => {
                store.deletePbq(dialog.pbq.id);
                refresh();
                close();
              }}
            >
              <Trash2 size={15} /> Delete
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
