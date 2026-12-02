/** Workers-free types of the import protocol, shared by the server and the browser (`web` sendImport). */

export interface ImportStatus {
  id: string;
  importToken: string;
  mode: 'merge' | 'replace';
  status: 'receiving' | 'completed';
  source: string | null;
  batchCount: number;
  batchesReceived: number[];
  recordsReceived: number;
  recordsAccepted: number;
  recordsDuplicate: number;
  recordsRejected: number;
  recordsRemoved: number;
  scopes: string[];
  affectedScopes: string[];
  createdAt: string;
  completedAt: string | null;
}

export interface BatchResult {
  status: ImportStatus;
  batch: { index: number; accepted: number; duplicate: number; rejected: number; alreadyReceived: boolean };
  rejections: { index: number; code: string }[];
  /** True in the one request that completed the import. */
  completedNow: boolean;
  removed?: number;
}

/** What a product's batch endpoint returns over HTTP (War Machines and Worked All): the import as `import`. */
export interface ImportBatchResponse {
  import: ImportStatus;
  batch: BatchResult['batch'];
  rejections: BatchResult['rejections'];
}
