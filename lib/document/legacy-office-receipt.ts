export type LegacyOfficeReceipt = {
  kind: 'LOCAL_LEGACY_OFFICE_TO_OOXML';
  sourceSha256: string;
  outputSha256: string;
  sourceMime: string;
  outputMime: string;
  sourceBytes: number;
  outputBytes: number;
  converterVersion: string;
  converterBinarySha256: string;
  networkIsolated: true;
  outputScanned: true;
  sourceScanned: true;
  originalPreserved: true;
};
