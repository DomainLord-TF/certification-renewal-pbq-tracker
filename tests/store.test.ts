// Unit checks for the data layer. Run with: bun test
import { beforeEach, describe, expect, test } from "bun:test";

const mem = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
};

const { store, safeLink, daysRemaining, renewalStatusFor } = await import("../client/src/store");

const base = {
  name: "Test", issuer: "", credentialId: "", issuedDate: null, expiryDate: null,
  creditsEarned: null, creditsRequired: null, creditLabel: "CE credits", renewalFee: "",
  portalUrl: "", renewalWindow: "", renewalSteps: "", categoryId: null, notes: "", workflow: "active" as const,
};

beforeEach(() => mem.clear());

describe("safeLink", () => {
  test("adds https to bare addresses", () => expect(safeLink("example.com/renew")).toBe("https://example.com/renew"));
  test("keeps http and https", () => {
    expect(safeLink("http://a.org/x")).toBe("http://a.org/x");
    expect(safeLink(" https://b.org ")).toBe("https://b.org/");
  });
  test("drops other schemes", () => {
    for (const bad of ["javascript:alert(1)", "JAVASCRIPT:alert(1)", "data:text/html,hi", "file:///etc/passwd", "vbscript:x"]) {
      expect(safeLink(bad)).toBe("");
    }
  });
  test("drops text that is not an address", () => expect(safeLink("not a link")).toBe(""));
});

describe("certifications", () => {
  test("rejects expiry before issued", () => {
    expect(() => store.createCertification({ ...base, issuedDate: "2027-05-01", expiryDate: "2026-01-01" })).toThrow();
  });
  test("rejects impossible dates", () => {
    expect(() => store.createCertification({ ...base, expiryDate: "2026-02-31" })).toThrow();
    expect(() => store.createCertification({ ...base, expiryDate: "2026-13-01" })).toThrow();
  });
  test("accepts leap day", () => {
    expect(store.createCertification({ ...base, expiryDate: "2028-02-29" }).expiryDate).toBe("2028-02-29");
  });
  test("stores portal link as a full address", () => {
    expect(store.createCertification({ ...base, portalUrl: "comptia.org" }).portalUrl).toBe("https://comptia.org/");
  });
  test("refuses a javascript: portal link", () => {
    expect(() => store.createCertification({ ...base, portalUrl: "javascript:alert(1)" })).toThrow(/web address/);
  });
  test("renew refuses expiry before issued", () => {
    const c = store.createCertification({ ...base, expiryDate: "2027-01-01" });
    expect(() => store.renewCertification(c.id, { issuedDate: "2029-01-01", expiryDate: "2028-01-01", resetCredits: false })).toThrow();
  });
  test("deleting a category keeps its certifications", () => {
    const cat = store.createCategory("Cloud");
    const c = store.createCertification({ ...base, categoryId: cat.id });
    store.deleteCategory(cat.id);
    expect(store.getState().certifications.find((x) => x.id === c.id)?.categoryId).toBeNull();
  });
});

describe("renewal status", () => {
  const now = new Date(2026, 11, 31);
  test("buckets", () => {
    expect(renewalStatusFor(null, now)).toBe("no_expiry");
    expect(renewalStatusFor("2026-12-30", now)).toBe("expired");
    expect(renewalStatusFor("2026-12-31", now)).toBe("due_soon");
    expect(renewalStatusFor("2027-03-31", now)).toBe("due_soon");
    expect(renewalStatusFor("2027-04-01", now)).toBe("current");
  });
  test("days across a DST change", () => expect(daysRemaining("2027-03-15", new Date(2027, 2, 1))).toBe(14));
});

describe("samples", () => {
  test("clearing samples never touches own entries", () => {
    const own = store.createCertification(base);
    store.loadDemoData();
    store.loadDemoData();
    expect(store.getState().certifications.length).toBe(4);
    store.clearDemoData();
    expect(store.getState().certifications.map((c) => c.id)).toEqual([own.id]);
  });
});

// --- Backup, restore and CSV ---------------------------------------------------

const { backup, toCsv, csvCell, sniffCertificateType, cleanFileName, encodeBase64 } = await import("../client/src/store");

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const PDF = new TextEncoder().encode("%PDF-1.7\n%test\n");

describe("certificate files", () => {
  test("type comes from the bytes", () => {
    expect(sniffCertificateType(PNG)).toBe("image/png");
    expect(sniffCertificateType(PDF)).toBe("application/pdf");
    expect(sniffCertificateType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffCertificateType(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
    expect(sniffCertificateType(new TextEncoder().encode("<html>"))).toBeNull();
  });
  test("file names are cleaned", () => {
    expect(cleanFileName("C:\\Users\\me\\Sec+.pdf", "application/pdf")).toBe("Sec+.pdf");
    expect(cleanFileName("../../etc/passwd", "image/png")).toBe("passwd.png");
    expect(cleanFileName("", "image/jpeg")).toBe("certificate.jpg");
    expect(cleanFileName("a".repeat(300) + ".pdf", "application/pdf").length).toBe(120);
  });
});

describe("backup", () => {
  test("round trip with replace keeps everything, files included", () => {
    const cat = store.createCategory("Security");
    const c = store.createCertification({ ...base, name: "Security+", issuer: "CompTIA", expiryDate: "2028-06-10", categoryId: cat.id });
    store.setCertificate(c.id, { name: "secplus.png", type: "image/png", size: PNG.length, addedAt: "2026-12-31T00:00:00.000Z" });
    store.createPbq({ title: "Firewall rules", certification: "Security+", category: "", difficulty: "hard", status: "practicing", attempts: 2, lastScore: 70, bestScore: 80, lastPracticed: null, nextReview: null, resourceUrl: "", retakePlan: "", notes: "" });
    const files = [{ certificationId: c.id, name: "secplus.png", type: "image/png" as const, addedAt: "2026-12-31T00:00:00.000Z", data: encodeBase64(PNG) }];
    const { filename, text } = backup.exportBackup(files, new Date(2026, 11, 31));
    expect(filename).toBe("pbq-tracker-backup-2026-12-31.json");
    expect(store.getState().lastBackupAt).not.toBeNull();
    mem.clear();
    expect(backup.previewBackup(text)).toMatchObject({ certifications: 1, pbqs: 1, categories: 1, files: 1 });
    const r = backup.restoreBackup(text, "replace");
    const st = store.getState();
    expect(st.certifications.length).toBe(1);
    expect(st.certifications[0]!.name).toBe("Security+");
    expect(st.certifications[0]!.certificate?.name).toBe("secplus.png");
    expect(st.categories[0]!.name).toBe("Security");
    expect(st.certifications[0]!.categoryId).toBe(st.categories[0]!.id);
    expect(st.pbqs[0]!.bestScore).toBe(80);
    expect(r.files.length).toBe(1);
    expect([...r.files[0]!.bytes]).toEqual([...PNG]);
    expect(r.files[0]!.certificationId).toBe(st.certifications[0]!.id);
  });

  test("merge skips duplicates and shares categories", () => {
    const cat = store.createCategory("Cloud");
    store.createCertification({ ...base, name: "AWS SAA", expiryDate: "2027-01-01", categoryId: cat.id });
    const { text } = backup.exportBackup();
    store.createCertification({ ...base, name: "CCNA" });
    const r = backup.restoreBackup(text, "merge");
    expect(r.added.certifications).toBe(0);
    expect(r.skipped.certifications).toBe(1);
    expect(store.getState().categories.length).toBe(1);
    expect(store.getState().certifications.length).toBe(2);
  });

  test("undo puts the data back", () => {
    store.createCertification({ ...base, name: "Keep me" });
    const { text } = backup.exportBackup();
    store.createCertification({ ...base, name: "Added later" });
    backup.restoreBackup(text, "replace");
    expect(store.getState().certifications.map((c) => c.name)).toEqual(["Keep me"]);
    expect(backup.canUndoRestore()).toBe(true);
    backup.undoRestore();
    expect(store.getState().certifications.map((c) => c.name).sort()).toEqual(["Added later", "Keep me"]);
    expect(backup.canUndoRestore()).toBe(false);
  });

  test("reads a version 1 backup without files", () => {
    const v1 = JSON.stringify({ format: "certification-renewal-pbq-tracker-backup", version: 1, exportedAt: "2026-12-30T00:00:00Z", categories: [], certifications: [{ id: 1, name: "Old", creditLabel: "CEUs", workflow: "active" }], pbqs: [] });
    expect(backup.restoreBackup(v1, "replace").added.certifications).toBe(1);
  });

  test("refuses files that aren't backups or are tampered with", () => {
    const bad = (o: object) => JSON.stringify({ format: "certification-renewal-pbq-tracker-backup", version: 2, exportedAt: "x", categories: [], certifications: [{ id: 1, name: "A", creditLabel: "CE", workflow: "active" }], pbqs: [], ...o });
    expect(() => backup.previewBackup("not json")).toThrow(/valid JSON/);
    expect(() => backup.previewBackup(JSON.stringify({ hello: 1 }))).toThrow(/isn't a backup/);
    expect(() => backup.previewBackup(JSON.stringify({ format: "certification-renewal-pbq-tracker-backup", version: 9, categories: [], certifications: [], pbqs: [] }))).toThrow(/version/);
    expect(() => backup.previewBackup(bad({ certifications: [{ id: 1, name: "A", creditLabel: "CE", workflow: "active", portalUrl: "javascript:alert(1)" }] }))).toThrow(/web address/);
    expect(() => backup.previewBackup(bad({ files: [{ certificationId: 1, name: "x.svg", data: btoa("<svg onload=alert(1)>") }] }))).toThrow(/PDF, JPEG or PNG/);
    expect(() => backup.previewBackup(bad({ files: [{ certificationId: 99, name: "x.png", data: encodeBase64(PNG) }] }))).toThrow(/doesn't belong/);
    expect(() => backup.previewBackup(bad({ files: [{ certificationId: 1, name: "x.png", data: "%%%%" }] }))).toThrow(/damaged/);
    // nothing changed by a refused restore
    expect(() => backup.restoreBackup("nope", "replace")).toThrow();
    expect(backup.canUndoRestore()).toBe(false);
  });

  test("unknown fields are dropped and flags kept", () => {
    const text = JSON.stringify({ format: "certification-renewal-pbq-tracker-backup", version: 2, exportedAt: "x", categories: [], certifications: [{ id: 5, name: "A", creditLabel: "CE", workflow: "nonsense", isDemo: true, evil: "<script>" }], pbqs: [] });
    backup.restoreBackup(text, "replace");
    const c = store.getState().certifications[0] as unknown as Record<string, unknown>;
    expect(c.evil).toBeUndefined();
    expect(c.workflow).toBe("active");
    expect(c.isDemo).toBe(true);
  });
});

describe("csv", () => {
  test("quotes and guards against formulas", () => {
    expect(csvCell('a,b "c"')).toBe('"a,b ""c"""');
    expect(csvCell("=HYPERLINK(\"x\")")).toBe('"\'=HYPERLINK(""x"")"');
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell("@cmd")).toBe("'@cmd");
    expect(csvCell(-5)).toBe("-5");
    expect(toCsv([["a"], ["b"]])).toBe("\uFEFFa\r\nb\r\n");
  });
  test("certifications export has a row per certification", () => {
    store.createCertification({ ...base, name: "Security+", expiryDate: "2028-06-10" });
    const { filename, text } = backup.certificationsCsv(new Date(2026, 11, 31));
    expect(filename).toBe("pbq-tracker-certifications-2026-12-31.csv");
    const lines = text.trim().split("\r\n");
    expect(lines.length).toBe(2);
    expect(lines[1]).toContain("Security+");
  });
});
