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
