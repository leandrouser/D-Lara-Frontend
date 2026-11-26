import { Injectable, inject } from '@angular/core';
import { ApiService } from './api.service';

export interface FiscalConfig {
  switchPosition: 'DISABLED' | 'HOMOLOGATION' | 'PRODUCTION';
  series: number;
  emissionType: number;
  cancellationWindowHours: number;
  cceWarningHours: number;
}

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

@Injectable({ providedIn: 'root' })
export class FiscalService {
  private api = inject(ApiService);

  getConfig() {
    return this.api.get<FiscalConfig>('fiscal/config');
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
}
