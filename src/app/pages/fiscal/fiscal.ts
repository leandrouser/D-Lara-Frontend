import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { forkJoin } from 'rxjs';
import {
  FiscalConfig,
  FiscalService,
  FiscalTaxProfile,
  FiscalTaxProfileRequest
} from '../../core/service/fiscal.service';

@Component({
  selector: 'app-fiscal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './fiscal.html',
  styleUrls: ['./fiscal.scss']
})
export class Fiscal implements OnInit {
  private fiscalService = inject(FiscalService);

  config = signal<FiscalConfig | null>(null);
  profiles = signal<FiscalTaxProfile[]>([]);
  isLoading = signal(false);
  isSavingConfig = signal(false);
  isSavingProfile = signal(false);
  errorMessage = signal('');
  successMessage = signal('');
  editingProfileId = signal<number | null>(null);
  configForm = {
    switchPosition: 'DISABLED' as 'DISABLED' | 'HOMOLOGATION',
    series: 1,
    reason: ''
  };
  profileForm: FiscalTaxProfileRequest = this.emptyProfile();

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.isLoading.set(true);
    this.errorMessage.set('');
    forkJoin({
      config: this.fiscalService.getConfig(),
      profiles: this.fiscalService.getTaxProfiles()
    }).subscribe({
      next: ({ config, profiles }) => {
        this.config.set(config);
        this.configForm.switchPosition =
          config.switchPosition === 'HOMOLOGATION' ? 'HOMOLOGATION' : 'DISABLED';
        this.configForm.series = config.series;
        this.profiles.set(profiles);
        this.isLoading.set(false);
      },
      error: (error: HttpErrorResponse) => {
        this.errorMessage.set(this.getErrorMessage(error));
        this.isLoading.set(false);
      }
    });
  }

  saveConfig(): void {
    if (!this.configForm.reason.trim()) {
      this.errorMessage.set('Informe o motivo da alteração da configuração.');
      return;
    }

    this.isSavingConfig.set(true);
    this.errorMessage.set('');
    this.successMessage.set('');
    this.fiscalService.updateConfig({
      ...this.configForm,
      reason: this.configForm.reason.trim()
    }).subscribe({
      next: config => {
        this.config.set(config);
        this.configForm.reason = '';
        this.successMessage.set('Configuração fiscal salva.');
        this.isSavingConfig.set(false);
      },
      error: (error: HttpErrorResponse) => {
        this.errorMessage.set(this.getErrorMessage(error));
        this.isSavingConfig.set(false);
      }
    });
  }

  editProfile(profile: FiscalTaxProfile): void {
    this.editingProfileId.set(profile.id);
    this.profileForm = {
      name: profile.name,
      csosn: profile.csosn,
      pisCst: profile.pisCst,
      cofinsCst: profile.cofinsCst,
      ibsCbsEnabled: profile.ibsCbsEnabled,
      ibsCbsCst: profile.ibsCbsCst ?? '',
      cClassTrib: profile.cClassTrib ?? '',
      validFrom: profile.validFrom,
      validTo: profile.validTo ?? '',
      active: profile.active
    };
  }

  resetProfileForm(): void {
    this.editingProfileId.set(null);
    this.profileForm = this.emptyProfile();
  }

  saveProfile(): void {
    this.isSavingProfile.set(true);
    this.errorMessage.set('');
    this.successMessage.set('');
    const request: FiscalTaxProfileRequest = {
      ...this.profileForm,
      name: this.profileForm.name.trim(),
      validTo: this.profileForm.validTo || null,
      ibsCbsCst: this.profileForm.ibsCbsEnabled ? this.profileForm.ibsCbsCst : null,
      cClassTrib: this.profileForm.ibsCbsEnabled ? this.profileForm.cClassTrib : null
    };
    const profileId = this.editingProfileId();
    const saveRequest = profileId === null
      ? this.fiscalService.createTaxProfile(request)
      : this.fiscalService.updateTaxProfile(profileId, request);

    saveRequest.subscribe({
      next: () => {
        this.successMessage.set('Perfil fiscal salvo.');
        this.resetProfileForm();
        this.isSavingProfile.set(false);
        this.loadProfiles();
      },
      error: (error: HttpErrorResponse) => {
        this.errorMessage.set(this.getErrorMessage(error));
        this.isSavingProfile.set(false);
      }
    });
  }

  private loadProfiles(): void {
    this.fiscalService.getTaxProfiles().subscribe({
      next: profiles => this.profiles.set(profiles),
      error: (error: HttpErrorResponse) => this.errorMessage.set(this.getErrorMessage(error))
    });
  }

  private emptyProfile(): FiscalTaxProfileRequest {
    return {
      name: '',
      csosn: '',
      pisCst: '',
      cofinsCst: '',
      ibsCbsEnabled: false,
      ibsCbsCst: '',
      cClassTrib: '',
      validFrom: new Date().toISOString().slice(0, 10),
      validTo: '',
      active: true
    };
  }

  private getErrorMessage(error: HttpErrorResponse): string {
    return error.error?.message ?? error.message ?? 'Não foi possível concluir a operação.';
  }
}
