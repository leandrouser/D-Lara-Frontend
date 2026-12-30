import { Injectable, inject } from '@angular/core';
import { ApiService } from './api.service';
import { ProductResponse } from './product.service';

export interface FiscalConfig {
  switchPosition: 'DISABLED' | 'HOMOLOGATION' | 'PRODUCTION';
  series: number;
  emissionType: number;
  cancellationWindowHours: number;
  cceWarningHours: number;
}

export interface FiscalCertificateStatus {
  status: 'NOT_CONFIGURED' | 'INVALID' | 'NOT_YET_VALID' | 'EXPIRED' | 'EXPIRING_SOON' | 'VALID';
  configured: boolean;
  valid: boolean;
  expiresAt: string | null;
  daysRemaining: number | null;
  warningDays: number;
  issuerCnpjMatches: boolean | null;
  message: string;
}

export interface FiscalIssuer {
  id: number;
  singleton: boolean;
  cnpj: string;
  stateRegistration: string;
  legalName: string;
  tradeName: string | null;
  street: string;
  streetNumber: string;
  complement: string | null;
  district: string;
  city: string;
  cityIbgeCode: string;
  state: string;
  zipCode: string;
  phone: string | null;
  crt: number;
  ibsCbsRegime: 'SIMPLES_INSIDE' | 'REGULAR';
}

export type FiscalIssuerRequest = Omit<FiscalIssuer, 'id' | 'singleton'>;

export interface FiscalConfigUpdate {
  switchPosition: 'DISABLED' | 'HOMOLOGATION';
  series: number;
  reason: string;
}

export interface FiscalTaxProfile {
  id: number;
  name: string;
  csosn: string;
  pisCst: string;
  cofinsCst: string;
  ibsCbsEnabled: boolean;
  ibsCbsCst: string | null;
  cClassTrib: string | null;
  validFrom: string;
  validTo: string | null;
  active: boolean;
}

export type FiscalTaxProfileRequest = Omit<FiscalTaxProfile, 'id'>;

export type FiscalDocumentStatus =
  | 'DRAFT'
  | 'SIGNED'
  | 'SENT'
  | 'AUTHORIZED'
  | 'REJECTED'
  | 'DENIED'
  | 'CANCELED';

export type FiscalDocumentSummary = Partial<Record<`${'homologation' | 'production'}_${Lowercase<FiscalDocumentStatus>}`, number>>;

export interface FiscalDraftItemRequest {
  productId: number;
  quantity: number;
  unitPrice: number;
  discount: number;
}

export interface FiscalDraftRequest {
  sourceSaleId: number | null;
  customerId: number | null;
  operationNature: string;
  freightMode: number;
  freightAmount: number;
  paymentMode: 'IMMEDIATE' | 'DEFERRED';
  paidAmount: number;
  changeAmount: number;
  discountTotal: number;
  additionalInfo: string;
  items: FiscalDraftItemRequest[];
  payments: { paymentMethod: string; paymentInd: number; amount: number }[];
}

export interface FiscalDocumentItem {
  id: number;
  itemNumber: number;
  productId: number;
  description: string;
  quantity: number;
  unitPrice: number;
  discount: number;
  total: number;
}

export interface FiscalDraftDocument {
  id: number;
  status: string;
  environment: string;
  total: number;
  number: number | null;
  series: number;
  protocol: string | null;
  cStat: number | null;
  xMotivo: string | null;
  accessKey: string | null;
  authorizedAt: string | null;
  canceledAt: string | null;
  issuedAt: string | null;
  sourceSaleId: number | null;
  customerId: number | null;
  recipientName: string | null;
  recipientDocument: string | null;
  operationNature: string;
  freightMode: number;
  freightAmount: number;
  discountTotal: number;
  paymentMode: 'IMMEDIATE' | 'DEFERRED';
  paidAmount: number;
  additionalInfo: string | null;
  createdAt: string;
  updatedAt: string;
  items: FiscalDocumentItem[];
}

export interface FiscalHomologationPreflightResponse {
  documentId: number;
  environment: 'HOMOLOGATION';
  numberPreview: number;
  signedXmlAndSchemaValidated: boolean;
  message: string;
}

export interface FiscalDraftLine extends FiscalDraftItemRequest {
  product: ProductResponse;
}

export interface FiscalEvent {
  id: number;
  eventType: 'QUERY' | 'CANCEL' | 'CORRECTION' | 'INUTILIZATION' | string;
  documentId: number | null;
  environment: 'HOMOLOGATION' | 'PRODUCTION';
  series: number | null;
  numberFrom: number | null;
  numberTo: number | null;
  sequenceNumber: number | null;
  justification: string | null;
  status: string;
  protocol: string | null;
  cStat: number | null;
  xMotivo: string | null;
  createdBy: string;
  createdAt: string;
}

export interface FiscalReceipt {
  id: number;
  documentId: number;
  amount: number;
  paymentMethodId: number | null;
  paymentMethodCode: string | null;
  receivedAt: string;
  reversed: boolean;
  reversedAt: string | null;
  reversalReason: string | null;
  createdAt: string;
}

@Injectable({ providedIn: 'root' })
export class FiscalService {
  private api = inject(ApiService);

  getConfig() {
    return this.api.get<FiscalConfig>('fiscal/config');
  }

  getCertificateStatus() {
    return this.api.get<FiscalCertificateStatus>('fiscal/certificate-status');
  }

  getIssuers() {
    return this.api.get<FiscalIssuer[]>('fiscal/issuer');
  }

  saveIssuer(request: FiscalIssuerRequest) {
    return this.api.put<FiscalIssuer>('fiscal/issuer', request);
  }

  updateConfig(request: FiscalConfigUpdate) {
    return this.api.put<FiscalConfig>('fiscal/config', request);
  }

  getTaxProfiles() {
    return this.api.get<FiscalTaxProfile[]>('fiscal/tax-profiles');
  }

  createTaxProfile(request: FiscalTaxProfileRequest) {
    return this.api.post<FiscalTaxProfile>('fiscal/tax-profiles', request);
  }

  updateTaxProfile(id: number, request: FiscalTaxProfileRequest) {
    return this.api.put<FiscalTaxProfile>(`fiscal/tax-profiles/${id}`, request);
  }

  getDocumentSummary() {
    return this.api.get<FiscalDocumentSummary>('fiscal/documents/summary');
  }

  getDocuments() {
    return this.api.get<FiscalDraftDocument[]>('fiscal/documents');
  }

  getDocument(id: number) {
    return this.api.get<FiscalDraftDocument>(`fiscal/documents/${id}`);
  }

  getNextDocumentNumber(environment: 'HOMOLOGATION' | 'PRODUCTION') {
    return this.api.get<{ number: number }>(`fiscal/sequence/${environment}/next-number`);
  }

  setInitialNumber(request: { series: number; environment: 'HOMOLOGATION' | 'PRODUCTION'; initialNumber: number; reason: string }) {
    return this.api.put<{ id: number; series: number; environment: string; lastNumber: number }>('fiscal/sequence', request);
  }

  getReceivables(customerId?: number) {
    const query = customerId == null ? '' : `?customerId=${customerId}`;
    return this.api.get<FiscalDraftDocument[]>(`fiscal/documents/receivables${query}`);
  }

  getReceipts(documentId: number) {
    return this.api.get<FiscalReceipt[]>(`fiscal/documents/${documentId}/receipts`);
  }

  registerReceipt(documentId: number, request: { paymentMethodId: number; amount: number; receivedAt: string }) {
    return this.api.post<FiscalReceipt>(`fiscal/documents/${documentId}/receipts`, request);
  }

  reverseReceipt(receiptId: number, reason: string) {
    return this.api.post<FiscalReceipt>(`fiscal/documents/receipts/${receiptId}/reverse`, { reason });
  }

  inutilize(request: { series: number; environment: 'HOMOLOGATION' | 'PRODUCTION'; numberFrom: number; numberTo: number; justification: string }) {
    return this.api.post<FiscalEvent>('fiscal/documents/inutilize', request);
  }

  createDraft(request: FiscalDraftRequest) {
    return this.api.post<FiscalDraftDocument>('fiscal/documents/draft', request);
  }

  updateDraft(id: number, request: FiscalDraftRequest) {
    return this.api.put<FiscalDraftDocument>(`fiscal/documents/draft/${id}`, request);
  }

  loadSaleAsDraft(saleId: number, request: FiscalDraftRequest) {
    return this.api.post<FiscalDraftDocument>(`fiscal/documents/draft/from-sale/${saleId}`, request);
  }

  authorizeDocument(id: number) {
    return this.api.post<FiscalDraftDocument>(`fiscal/documents/${id}/authorize`, {});
  }

  reassignRejectedToNextNumber(id: number, nextNumber: number) {
    return this.api.post<FiscalDraftDocument>(`fiscal/documents/${id}/renumber?nextNumber=${nextNumber}`, {});
  }

  preflightDocument(id: number) {
    return this.api.post<FiscalHomologationPreflightResponse>(`fiscal/documents/${id}/preflight`, {});
  }

  queryDocument(id: number) {
    return this.api.post<FiscalEvent>(`fiscal/documents/${id}/query`, {});
  }

  cancelDocument(id: number, justification: string) {
    return this.api.post<FiscalEvent>(`fiscal/documents/${id}/cancel`, { justification });
  }

  sendCorrectionLetter(id: number, correctionText: string) {
    return this.api.post<FiscalEvent>(`fiscal/documents/${id}/correction-letters`, { correctionText });
  }

  getDocumentEvents(id: number) {
    return this.api.get<FiscalEvent[]>(`fiscal/documents/${id}/events`);
  }

  getDocumentXml(id: number, type: 'AUTHORIZED' | 'SENT' = 'AUTHORIZED') {
    return this.api.getBlob(`fiscal/documents/${id}/xml?type=${type}`);
  }
}
