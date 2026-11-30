// The pointer.json type. Source: Architecture 13.1.
// One field is ADDED here and is NOT in the Architecture 13.1 table: `googleVisible`.
// System and Database Design 4.8 says Delivery "reads the effective value from the pointer file",
// so the pointer must carry it. Needs a one-line amendment to Architecture 13.1.

export type PointerState = "live" | "preview" | "withdrawn" | "revoked";

export interface PointerFile {
  path: string;
  key: string;
  ct: string;
  bytes: number;
}

export interface Pointer {
  v: 1;
  siteAddressId: string;
  state: PointerState;
  snapshotId: string;
  templateRef: string;
  lang: "en" | "hi";
  expiresAt: string;
  access: {
    mode: "link" | "password";
    authVersion: number;
    pw?: { alg: "pbkdf2-sha256"; iter: number; salt: string; hash: string };
  };
  files: Record<string, { key: string; ct: string; bytes: number }>;
  hosts: string[];
  seq: number;
  updatedAt: string;
  googleVisible?: boolean;
}
