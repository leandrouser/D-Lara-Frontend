import { Component, EventEmitter, Input, OnChanges, OnDestroy, Output, SimpleChanges, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { CustomerRequest, CustomerResponse, CustomerService } from '../../../core/service/customer.service';
import { Subject, debounceTime, distinctUntilChanged, switchMap, takeUntil } from 'rxjs';

@Component({
  selector: 'customer-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, MatFormFieldModule, MatIconModule, MatButtonModule, MatSnackBarModule],
  templateUrl: './customer-modal.html',
  styleUrls: ['./customer-modal.scss']
})
export class CustomerModal implements OnChanges, OnDestroy {
  private customerService = inject(CustomerService);
  private snackBar = inject(MatSnackBar);

  @Input() isOpen: boolean = false;
  @Input() customerToEdit: CustomerResponse | null = null; // <- novo
  @Output() close = new EventEmitter<void>();
  @Output() customerAdded = new EventEmitter<CustomerResponse>();
  @Output() customerUpdated = new EventEmitter<CustomerResponse>(); // <- novo

  formData = signal<CustomerRequest>(this.emptyForm());
  documentType = computed(() => {
    const document = this.normalizeDocument(this.formData().document ?? '');
    if (!document) return null;
    return /[A-Z]/.test(document) || document.length > 11 ? 'CNPJ' : 'CPF';
  });
  isLoading = signal(false);
  isLookingUpCnpj = signal(false);
  errorMessage = signal('');

  canLookupCnpj = computed(() => {
    const doc = this.normalizeDocument(this.formData().document ?? '');
    return this.documentType() === 'CNPJ' && doc.length === 14 && this.isValidCnpj(doc);
  });

  phoneExists   = signal(false);
  phoneChecked  = signal(false);
  checkingPhone = signal(false);

  private originalPhoneDigits: string | null = null; // <- novo, pra não acusar duplicado no próprio telefone

  private phoneSubject = new Subject<string>();
  private destroy$     = new Subject<void>();

  constructor() {
    this.phoneSubject.pipe(
      debounceTime(600),
      distinctUntilChanged(),
      switchMap(phone => {
        const digits = phone.replace(/\D/g, '');

        if (digits.length < 10) {
          this.phoneExists.set(false);
          this.phoneChecked.set(false);
          this.checkingPhone.set(false);
          return [];
        }

        // Edição: se o telefone não mudou em relação ao original, não precisa checar
        if (this.originalPhoneDigits && digits === this.originalPhoneDigits) {
          this.phoneExists.set(false);
          this.phoneChecked.set(true);
          this.checkingPhone.set(false);
          return [];
        }

        this.checkingPhone.set(true);
        return this.customerService.checkPhoneExists(phone);
      }),
      takeUntil(this.destroy$)
    ).subscribe(exists => {
      this.phoneExists.set(exists);
      this.phoneChecked.set(true);
      this.checkingPhone.set(false);
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['customerToEdit']) {
      const customer = this.customerToEdit;

      if (customer) {
        this.formData.set({
          name: customer.name,
          phone: customer.phone,
          active: customer.active,
          creditLimit: customer.creditLimit ?? 0,
          document: this.formatCpfCnpj(customer.document ?? ''),
          stateRegistration: customer.stateRegistration ?? '',
          ieIndicator: customer.ieIndicator ?? 9,
          email: customer.email ?? '',
          zipCode: customer.zipCode ?? '',
          street: customer.street ?? '',
          streetNumber: customer.streetNumber ?? '',
          complement: customer.complement ?? '',
          district: customer.district ?? '',
          city: customer.city ?? '',
          cityIbgeCode: customer.cityIbgeCode ?? '',
          state: customer.state ?? ''
        });
        this.originalPhoneDigits = (customer.phone || '').replace(/\D/g, '');
        this.phoneChecked.set(true);
        this.phoneExists.set(false);
      } else {
        this.resetForm();
      }
    }
  }

  get isEdit(): boolean {
    return !!this.customerToEdit?.id;
  }

  lookupCnpj(): void {
    const cnpj = this.normalizeDocument(this.formData().document ?? '');
    if (!this.canLookupCnpj() || this.isLookingUpCnpj()) return;
    this.isLookingUpCnpj.set(true);
    this.errorMessage.set('');

    this.customerService.lookupCnpj(cnpj).subscribe({
      next: result => {
        this.formData.update(current => ({
          ...current,
          document: this.formatCpfCnpj(result.cnpj || cnpj),
          name: result.tradeName?.trim() || result.legalName?.trim() || current.name,
          phone: result.phone?.trim() ? this.formatPhone(result.phone) : current.phone,
          email: result.email?.trim() || current.email,
          zipCode: result.zipCode?.replace(/\D/g, '') || current.zipCode,
          street: result.street?.trim() || current.street,
          streetNumber: result.streetNumber?.trim() || current.streetNumber,
          complement: result.complement?.trim() || current.complement,
          district: result.district?.trim() || current.district,
          city: result.city?.trim() || current.city,
          cityIbgeCode: result.cityIbgeCode?.replace(/\D/g, '') || current.cityIbgeCode,
          state: result.state?.trim().toUpperCase() || current.state
        }));
        this.snackBar.open('Dados da empresa carregados. Confira antes de salvar.', 'OK', {
          duration: 4000, verticalPosition: 'top', horizontalPosition: 'center'
        });
        this.isLookingUpCnpj.set(false);
      },
      error: err => {
        this.isLookingUpCnpj.set(false);
        this.showTemporaryError(err?.message || 'Não foi possível consultar o CNPJ agora.');
      }
    });
  }

  private formatPhone(value: string): string {
    const digits = value.replace(/\D/g, '').slice(-11);
    if (digits.length < 10) return value.trim();
    return `(${digits.slice(0, 2)}) ${digits.slice(2, digits.length - 4)}-${digits.slice(-4)}`;
  }

  saveCustomer(): void {
    const data = this.formData();

    if (!data.name?.trim() || !data.phone?.trim()) {
      this.showTemporaryError('Por favor, preencha o nome e o telefone.');
      return;
    }

    if (this.checkingPhone()) {
      this.showTemporaryError('Aguarde a verificação do telefone.');
      return;
    }

    if (this.phoneExists()) return;

    const document = this.normalizeDocument(data.document ?? '');
    const zipCode = (data.zipCode ?? '').replace(/\D/g, '');
    const cityIbgeCode = (data.cityIbgeCode ?? '').replace(/\D/g, '');
    if (document) {
      const isCnpj = /[A-Z]/.test(document) || document.length > 11;
      if (isCnpj ? !this.isValidCnpj(document) : !this.isValidCpf(document)) {
        this.showTemporaryError(isCnpj
          ? 'CNPJ inválido. Confira os caracteres e dígitos verificadores.'
          : 'CPF inválido. Confira os dígitos verificadores.');
        return;
      }
    }
    if (document && ![11, 14].includes(document.length)) {
      this.showTemporaryError('CPF deve ter 11 dígitos ou CNPJ deve ter 14 dígitos.');
      return;
    }
    if (zipCode && zipCode.length !== 8) {
      this.showTemporaryError('O CEP deve ter 8 dígitos.');
      return;
    }
    if (cityIbgeCode && cityIbgeCode.length !== 7) {
      this.showTemporaryError('O código IBGE do município deve ter 7 dígitos.');
      return;
    }

    const request: CustomerRequest = {
      ...data,
      document: document || null,
      zipCode: zipCode || null,
      cityIbgeCode: cityIbgeCode || null,
      state: data.state?.trim().toUpperCase() || null,
      stateRegistration: data.stateRegistration?.trim() || null,
      email: data.email?.trim() || null,
      street: data.street?.trim() || null,
      streetNumber: data.streetNumber?.trim() || null,
      complement: data.complement?.trim() || null,
      district: data.district?.trim() || null,
      city: data.city?.trim() || null,
      ieIndicator: Number(data.ieIndicator ?? 9)
    };

    this.errorMessage.set('');
    this.isLoading.set(true);

    if (this.isEdit && this.customerToEdit) {
      this.customerService.update(this.customerToEdit.id, request).subscribe({
        next: (res) => {
          this.customerUpdated.emit(res);
          this.snackBar.open(`Cliente ${res.name} atualizado com sucesso!`, 'OK', {
            duration: 3000,
            verticalPosition: 'top',
            horizontalPosition: 'center',
          });
          this.resetForm();
          this.isLoading.set(false);
        },
        error: (err) => {
          this.isLoading.set(false);
          this.handleError(err);
        }
      });
    } else {
      this.customerService.create(request).subscribe({
        next: (res) => {
          this.customerAdded.emit(res);
          this.snackBar.open(`Cliente ${res.name} cadastrado com sucesso!`, 'OK', {
            duration: 3000,
            verticalPosition: 'top',
            horizontalPosition: 'center',
          });
          this.resetForm();
          this.isLoading.set(false);
        },
        error: (err) => {
          this.isLoading.set(false);
          this.handleError(err);
        }
      });
    }
  }

  updateField(key: keyof CustomerRequest, value: any): void {
    let finalValue = value;

    if (key === 'document' && typeof value === 'string') {
      finalValue = this.formatCpfCnpj(value);
    }

    if (key === 'phone' && typeof value === 'string') {
      finalValue = value.replace(/\D/g, '');
      if (finalValue.length > 2) finalValue = `(${finalValue.substring(0, 2)}) ${finalValue.substring(2)}`;
      if (finalValue.length > 9) finalValue = `${finalValue.substring(0, 10)}-${finalValue.substring(10, 14)}`;

      this.phoneChecked.set(false);
      this.phoneExists.set(false);
      this.phoneSubject.next(finalValue);
    }

    if (key === 'creditLimit') {
      finalValue = value === null || value === '' || isNaN(value) ? 0 : Number(value);
    }

    this.formData.update(current => ({ ...current, [key]: finalValue }));
  }

  private formatCpfCnpj(value: string): string {
    const normalized = this.normalizeDocument(value);
    const isCnpj = /[A-Z]/.test(normalized) || normalized.length > 11;
    if (!isCnpj) {
      const digits = normalized.replace(/\D/g, '').slice(0, 11);
      if (digits.length <= 3) return digits;
      if (digits.length <= 6) return `${digits.slice(0, 3)}.${digits.slice(3)}`;
      if (digits.length <= 9) return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
      return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
    }
    const cnpj = normalized.slice(0, 14);
    if (cnpj.length <= 2) return cnpj;
    if (cnpj.length <= 5) return `${cnpj.slice(0, 2)}.${cnpj.slice(2)}`;
    if (cnpj.length <= 8) return `${cnpj.slice(0, 2)}.${cnpj.slice(2, 5)}.${cnpj.slice(5)}`;
    if (cnpj.length <= 12) return `${cnpj.slice(0, 2)}.${cnpj.slice(2, 5)}.${cnpj.slice(5, 8)}/${cnpj.slice(8)}`;
    return `${cnpj.slice(0, 2)}.${cnpj.slice(2, 5)}.${cnpj.slice(5, 8)}/${cnpj.slice(8, 12)}-${cnpj.slice(12)}`;
  }

  private normalizeDocument(value: string): string {
    return value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 14);
  }

  private isValidCpf(cpf: string): boolean {
    if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
    const calculateDigit = (base: string, startWeight: number): number => {
      const sum = [...base].reduce((total, digit, index) => total + Number(digit) * (startWeight - index), 0);
      const remainder = sum % 11;
      return remainder < 2 ? 0 : 11 - remainder;
    };
    const first = calculateDigit(cpf.slice(0, 9), 10);
    const second = calculateDigit(cpf.slice(0, 9) + first, 11);
    return cpf.endsWith(`${first}${second}`);
  }

  private isValidCnpj(cnpj: string): boolean {
    if (!/^[A-Z0-9]{12}\d{2}$/.test(cnpj)) return false;
    const calculateDigit = (base: string): number => {
      const sum = [...base].reduce((total, character, index) => {
        const value = character.charCodeAt(0) - 48;
        const weight = ((base.length - 1 - index) % 8) + 2;
        return total + value * weight;
      }, 0);
      const remainder = sum % 11;
      return remainder < 2 ? 0 : 11 - remainder;
    };
    const first = calculateDigit(cnpj.slice(0, 12));
    const second = calculateDigit(cnpj.slice(0, 12) + first);
    return cnpj.endsWith(`${first}${second}`);
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  private handleError(err: any): void {
    if (err.status === 409) {
      this.errorMessage.set('Este cliente ou telefone já está cadastrado.');
    } else if (err.status === 0) {
      this.errorMessage.set('Servidor offline. Verifique sua conexão.');
    } else {
      this.errorMessage.set('Erro ao salvar. Verifique os dados e tente novamente.');
    }
  }

  private showTemporaryError(msg: string): void {
    this.errorMessage.set(msg);
    setTimeout(() => this.errorMessage.set(''), 5000);
  }

  closeModal(): void {
    if (this.isLoading()) return;
    this.resetForm();
    this.close.emit();
  }

  private resetForm(): void {
    this.formData.set(this.emptyForm());
    this.errorMessage.set('');
    this.phoneExists.set(false);
    this.phoneChecked.set(false);
    this.checkingPhone.set(false);
    this.originalPhoneDigits = null;
  }

  private emptyForm(): CustomerRequest {
    return {
      name: '', phone: '', active: true, creditLimit: 0, document: '', stateRegistration: '',
      ieIndicator: 9, email: '', zipCode: '', street: '', streetNumber: '', complement: '',
      district: '', city: 'Glória do Goitá', cityIbgeCode: '2606101', state: 'PE'
    };
  }
}
