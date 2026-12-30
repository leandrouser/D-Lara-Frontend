import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { forkJoin, of } from 'rxjs';
import { ProductResponse, ProductService } from '../../core/service/product.service';
import { CustomerResponse, CustomerService } from '../../core/service/customer.service';
import { SaleResponse, SaleService } from '../../core/service/sale.service';
import { PaymentMethodResponse, PaymentService } from '../../core/service/payment.service';
import {
  FiscalConfig,
  FiscalCertificateStatus,
  FiscalDraftDocument,
  FiscalDraftLine,
  FiscalDraftRequest,
  FiscalHomologationPreflightResponse,
  FiscalDocumentSummary,
  FiscalEvent,
  FiscalService,
  FiscalIssuer,
  FiscalIssuerRequest,
  FiscalReceipt,
  FiscalTaxProfile,
  FiscalTaxProfileRequest
} from '../../core/service/fiscal.service';

@Component({
  selector: 'app-fiscal',
  standalone: true,
  imports: [CommonModule, FormsModule, MatIconModule],
  templateUrl: './fiscal.html',
  styleUrls: ['./fiscal.scss']
})
export class Fiscal implements OnInit {
  private fiscalService = inject(FiscalService);
  private productService = inject(ProductService);
  private customerService = inject(CustomerService);
  private saleService = inject(SaleService);
  private paymentService = inject(PaymentService);
  activeTab = signal<'company' | 'emission'>('emission');

  config = signal<FiscalConfig | null>(null);
  certificateStatus = signal<FiscalCertificateStatus | null>(null);
  isLoadingCertificateStatus = signal(false);
  certificateStatusError = signal('');
  documentSummary = signal<FiscalDocumentSummary | null>(null);
  profiles = signal<FiscalTaxProfile[]>([]);
  isLoading = signal(false);
  isSavingConfig = signal(false);
  isSavingIssuer = signal(false);
  isSavingProfile = signal(false);
  isSavingDraft = signal(false);
  isLoadingDocuments = signal(false);
  isLoadingDocument = signal(false);
  isLoadingNextDocumentNumber = signal(false);
  isProcessingDocument = signal(false);
  isPreflightingDocument = signal(false);
  preflightResult = signal<FiscalHomologationPreflightResponse | null>(null);
  nextDocumentNumber = signal<number | null>(null);
  documentEvents = signal<FiscalEvent[]>([]);
  documents = signal<FiscalDraftDocument[]>([]);
  documentsError = signal('');
  documentSearch = signal('');
  documentStatusFilter = signal('ALL');
  documentEnvironmentFilter = signal('ALL');
  isSearching = signal(false);
  isLoadingReceivables = signal(false);
  isProcessingReceipt = signal(false);
  isInutilizing = signal(false);
  paymentMethods = signal<PaymentMethodResponse[]>([]);
  receivables = signal<Array<{ document: FiscalDraftDocument; receipts: FiscalReceipt[]; received: number; balance: number }>>([]);
  receiptAmount: Record<number, number> = {};
  receiptMethodId: Record<number, number | null> = {};
  receiptFormDate = new Date().toISOString().slice(0, 10);
  sequenceForm = { environment: 'HOMOLOGATION' as 'HOMOLOGATION' | 'PRODUCTION', initialNumber: 1, reason: '' };
  inutilizationForm = { environment: 'HOMOLOGATION' as 'HOMOLOGATION' | 'PRODUCTION', numberFrom: 1, numberTo: 1, justification: '' };
  productSearch = signal('');
  productResults = signal<ProductResponse[]>([]);
  customerSearch = signal('');
  customerResults = signal<CustomerResponse[]>([]);
  saleSearch = signal('');
  saleResults = signal<SaleResponse[]>([]);
  draftLines = signal<FiscalDraftLine[]>([]);
  selectedCustomer = signal<CustomerResponse | null>(null);
  savedDraft = signal<FiscalDraftDocument | null>(null);
  isReviewingDraft = signal(false);
  draftFiscalIssues = computed(() => this.draftLines().flatMap(({ product }) => {
    const missing: string[] = [];
    if (!product.ncm?.trim()) missing.push('NCM');
    if (!product.cfop?.trim()) missing.push('CFOP');
    return missing.length ? [`${product.name}: ${missing.join(', ')}`] : [];
  }));
  draftReviewWarnings = computed(() => {
    const warnings: string[] = [];
    const customer = this.selectedCustomer();
    if (!this.issuer()) warnings.push('Cadastre os dados fiscais da empresa emissora.');
    if (customer && (!customer.document || !customer.zipCode || !customer.street || !customer.streetNumber
      || !customer.district || !customer.city || !customer.cityIbgeCode || !customer.state)) {
      warnings.push('Complete os dados fiscais do destinatário no cadastro de clientes.');
    }
    const sourceSaleId = this.savedDraft()?.sourceSaleId;
    if (sourceSaleId != null) {
      warnings.push(`Venda do PDV #${sourceSaleId} vinculada. Em homologação, a autorização não gera venda nem movimenta estoque.`);
    }
    return warnings;
  });
  authorizationBlockingIssues = computed(() => [
    ...this.draftFiscalIssues(),
    ...this.draftReviewWarnings().filter(warning => !warning.startsWith('Venda do PDV #'))
  ]);
  filteredDocuments = computed(() => {
    const query = this.documentSearch().trim().toLocaleLowerCase('pt-BR');
    return this.documents().filter(document => {
      const matchesStatus = this.documentStatusFilter() === 'ALL' || document.status === this.documentStatusFilter();
      const matchesEnvironment = this.documentEnvironmentFilter() === 'ALL'
        || document.environment === this.documentEnvironmentFilter();
      const searchContent = [document.id, document.number, document.accessKey, document.recipientName,
        document.recipientDocument, document.sourceSaleId].join(' ').toLocaleLowerCase('pt-BR');
      return matchesStatus && matchesEnvironment && (!query || searchContent.includes(query));
    });
  });
  draftForm = {
    operationNature: 'VENDA',
    paymentMode: 'IMMEDIATE' as 'IMMEDIATE' | 'DEFERRED',
    freightMode: 9,
    freightAmount: 0,
    discountTotal: 0,
    additionalInfo: ''
  };
  errorMessage = signal('');
  successMessage = signal('');
  editingProfileId = signal<number | null>(null);
  configForm = {
    switchPosition: 'DISABLED' as 'DISABLED' | 'HOMOLOGATION',
    series: 1,
    reason: ''
  };
  profileForm: FiscalTaxProfileRequest = this.emptyProfile();
  issuer = signal<FiscalIssuer | null>(null);
  issuerForm: FiscalIssuerRequest = this.emptyIssuer();

  ngOnInit(): void {
    this.load();
    this.paymentService.listActiveMethods(['A_PRAZO', 'FIADO']).subscribe({
      next: methods => this.paymentMethods.set(methods),
      error: () => this.paymentMethods.set([])
    });
  }

  selectTab(tab: 'company' | 'emission'): void {
    this.activeTab.set(tab);
  }

  load(): void {
    this.loadReceivables();
    this.loadDocuments();
    this.loadCertificateStatus();
    this.isLoading.set(true);
    this.errorMessage.set('');
    forkJoin({
      config: this.fiscalService.getConfig(),
      issuers: this.fiscalService.getIssuers(),
      profiles: this.fiscalService.getTaxProfiles(),
      documentSummary: this.fiscalService.getDocumentSummary()
    }).subscribe({
      next: ({ config, issuers, profiles, documentSummary }) => {
        this.config.set(config);
        const environment = this.savedDraft()?.environment ?? config.switchPosition;
        this.loadNextDocumentNumber(environment === 'PRODUCTION' ? 'PRODUCTION' : 'HOMOLOGATION');
        const currentIssuer = issuers[0] ?? null;
        this.issuer.set(currentIssuer);
        this.issuerForm = currentIssuer ? {
          cnpj: currentIssuer.cnpj,
          stateRegistration: currentIssuer.stateRegistration,
          legalName: currentIssuer.legalName,
          tradeName: currentIssuer.tradeName ?? '',
          street: currentIssuer.street,
          streetNumber: currentIssuer.streetNumber,
          complement: currentIssuer.complement ?? '',
          district: currentIssuer.district,
          city: currentIssuer.city,
          cityIbgeCode: currentIssuer.cityIbgeCode,
          state: currentIssuer.state,
          zipCode: currentIssuer.zipCode,
          phone: currentIssuer.phone ?? '',
          crt: currentIssuer.crt,
          ibsCbsRegime: currentIssuer.ibsCbsRegime
        } : this.emptyIssuer();
        this.configForm.switchPosition =
          config.switchPosition === 'HOMOLOGATION' ? 'HOMOLOGATION' : 'DISABLED';
        this.configForm.series = config.series;
        this.profiles.set(profiles);
        this.documentSummary.set(documentSummary);
        this.isLoading.set(false);
      },
      error: (error: HttpErrorResponse) => {
        this.errorMessage.set(this.getErrorMessage(error));
        this.isLoading.set(false);
      }
    });
  }

  loadCertificateStatus(): void {
    this.isLoadingCertificateStatus.set(true);
    this.certificateStatusError.set('');
    this.fiscalService.getCertificateStatus().subscribe({
      next: status => {
        this.certificateStatus.set(status);
        this.isLoadingCertificateStatus.set(false);
      },
      error: (error: HttpErrorResponse) => {
        this.certificateStatusError.set(this.getErrorMessage(error));
        this.isLoadingCertificateStatus.set(false);
      }
    });
  }

  certificateStatusLabel(status: FiscalCertificateStatus['status']): string {
    switch (status) {
      case 'NOT_CONFIGURED': return 'Não configurado';
      case 'INVALID': return 'Não validado';
      case 'NOT_YET_VALID': return 'Ainda não válido';
      case 'EXPIRED': return 'Expirado';
      case 'EXPIRING_SOON': return 'Vence em breve';
      case 'VALID': return 'Válido';
    }
  }

  loadDocuments(): void {
    this.isLoadingDocuments.set(true);
    this.documentsError.set('');
    this.fiscalService.getDocuments().subscribe({
      next: documents => {
        this.documents.set(documents);
        this.isLoadingDocuments.set(false);
      },
      error: (error: HttpErrorResponse) => {
        this.documentsError.set(this.getErrorMessage(error));
        this.isLoadingDocuments.set(false);
      }
    });
  }

  loadReceivables(): void {
    this.isLoadingReceivables.set(true);
    this.fiscalService.getReceivables().subscribe({
      next: documents => {
        if (!documents.length) {
          this.receivables.set([]);
          this.isLoadingReceivables.set(false);
          return;
        }
        forkJoin(documents.map(document => this.fiscalService.getReceipts(document.id))).subscribe({
          next: receiptLists => {
            this.receivables.set(documents.map((document, index) => {
              const receipts = receiptLists[index];
              const received = receipts.filter(receipt => !receipt.reversed).reduce((sum, receipt) => sum + receipt.amount, 0);
              return { document, receipts, received, balance: Math.max(0, document.total - received) };
            }));
            this.isLoadingReceivables.set(false);
          },
          error: (error: HttpErrorResponse) => {
            this.errorMessage.set(this.getErrorMessage(error));
            this.isLoadingReceivables.set(false);
          }
        });
      },
      error: (error: HttpErrorResponse) => {
        this.errorMessage.set(this.getErrorMessage(error));
        this.isLoadingReceivables.set(false);
      }
    });
  }

  registerReceipt(documentId: number, balance: number): void {
    const paymentMethodId = this.receiptMethodId[documentId];
    const amount = Number(this.receiptAmount[documentId]);
    if (!paymentMethodId || !Number.isFinite(amount) || amount <= 0 || amount > balance) {
      this.errorMessage.set('Informe um meio de pagamento e um valor válido, até o saldo da nota.');
      return;
    }
    this.isProcessingReceipt.set(true);
    this.fiscalService.registerReceipt(documentId, { paymentMethodId, amount, receivedAt: this.receiptFormDate }).subscribe({
      next: () => {
        this.successMessage.set('Baixa da NF-e registrada no razão do cliente. O caixa não foi movimentado.');
        this.receiptAmount[documentId] = 0;
        this.loadReceivables();
        this.isProcessingReceipt.set(false);
      },
      error: (error: HttpErrorResponse) => {
        this.errorMessage.set(this.getErrorMessage(error));
        this.isProcessingReceipt.set(false);
      }
    });
  }

  reverseReceipt(receipt: FiscalReceipt): void {
    const reason = window.prompt('Informe o motivo do estorno (3 a 200 caracteres):');
    if (reason === null) return;
    if (reason.trim().length < 3 || reason.trim().length > 200) {
      this.errorMessage.set('O motivo do estorno deve conter entre 3 e 200 caracteres.');
      return;
    }
    this.isProcessingReceipt.set(true);
    this.fiscalService.reverseReceipt(receipt.id, reason.trim()).subscribe({
      next: () => {
        this.successMessage.set('Estorno da baixa registrado no razão do cliente. O caixa não foi movimentado.');
        this.loadReceivables();
        this.isProcessingReceipt.set(false);
      },
      error: (error: HttpErrorResponse) => {
        this.errorMessage.set(this.getErrorMessage(error));
        this.isProcessingReceipt.set(false);
      }
    });
  }

  saveInitialNumber(): void {
    if (!this.sequenceForm.reason.trim()) {
      this.errorMessage.set('Informe o motivo do ajuste da numeração.');
      return;
    }
    this.fiscalService.setInitialNumber({
      ...this.sequenceForm,
      series: this.config()?.series ?? 1,
      reason: this.sequenceForm.reason.trim()
    }).subscribe({
      next: () => {
        this.sequenceForm.reason = '';
        this.successMessage.set('Numeração inicial salva.');
        this.loadNextDocumentNumber(this.sequenceForm.environment);
      },
      error: (error: HttpErrorResponse) => this.errorMessage.set(this.getErrorMessage(error))
    });
  }

  inutilizeNumbers(): void {
    if (this.inutilizationForm.justification.trim().length < 15) {
      this.errorMessage.set('A justificativa de inutilização deve possuir pelo menos 15 caracteres.');
      return;
    }
    if (!window.confirm(`Confirmar inutilização da faixa ${this.inutilizationForm.numberFrom} a ${this.inutilizationForm.numberTo}?`)) return;
    this.isInutilizing.set(true);
    this.fiscalService.inutilize({
      ...this.inutilizationForm,
      series: this.config()?.series ?? 1,
      justification: this.inutilizationForm.justification.trim()
    }).subscribe({
      next: event => {
        this.documentEvents.update(events => [event, ...events]);
        this.successMessage.set(`Solicitação de inutilização registrada: ${event.status}${event.xMotivo ? ' · ' + event.xMotivo : ''}.`);
        this.inutilizationForm.justification = '';
        this.isInutilizing.set(false);
      },
      error: (error: HttpErrorResponse) => {
        this.errorMessage.set(this.getErrorMessage(error));
        this.isInutilizing.set(false);
      }
    });
  }

  private loadNextDocumentNumber(environment: 'HOMOLOGATION' | 'PRODUCTION'): void {
    this.isLoadingNextDocumentNumber.set(true);
    this.fiscalService.getNextDocumentNumber(environment).subscribe({
      next: result => {
        this.nextDocumentNumber.set(result.number);
        this.isLoadingNextDocumentNumber.set(false);
      },
      error: () => {
        this.nextDocumentNumber.set(null);
        this.isLoadingNextDocumentNumber.set(false);
      }
    });
  }

  openDocument(document: FiscalDraftDocument): void {
    if (!['DRAFT', 'REJECTED', 'SIGNED', 'SENT', 'AUTHORIZED', 'DENIED', 'CANCELED'].includes(document.status)) {
      this.errorMessage.set('Este documento fiscal não pode ser aberto para consulta ou operação.');
      return;
    }
    this.isLoadingDocument.set(true);
    this.isReviewingDraft.set(false);
    this.preflightResult.set(null);
    this.errorMessage.set('');
    this.fiscalService.getDocument(document.id).subscribe({
      next: details => {
        if (!details.items?.length) {
          this.errorMessage.set('Este documento não possui itens para editar.');
          this.isLoadingDocument.set(false);
          return;
        }
        const productsRequest = forkJoin(details.items.map(item => this.productService.findById(item.productId)));
        const customerRequest = details.customerId
          ? this.customerService.findById(details.customerId)
          : of(null);
        forkJoin({ products: productsRequest, customer: customerRequest }).subscribe({
          next: ({ products, customer }) => {
            this.draftLines.set(details.items.map((item, index) => ({
              product: products[index],
              productId: item.productId,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              discount: item.discount
            })));
            this.selectedCustomer.set(customer);
            this.customerSearch.set(customer?.name ?? '');
            this.draftForm = {
              operationNature: details.operationNature,
              paymentMode: details.paymentMode,
              freightMode: details.freightMode,
              freightAmount: details.freightAmount,
              discountTotal: details.discountTotal,
              additionalInfo: details.additionalInfo ?? ''
            };
            this.savedDraft.set(details);
            this.isReviewingDraft.set(true);
            this.loadNextDocumentNumber(details.environment === 'PRODUCTION' ? 'PRODUCTION' : 'HOMOLOGATION');
            this.loadDocumentEvents(details.id);
            this.successMessage.set(`Rascunho #${details.id} carregado para edição.`);
            this.isLoadingDocument.set(false);
          },
          error: (error: HttpErrorResponse) => {
            this.errorMessage.set(this.getErrorMessage(error));
            this.isLoadingDocument.set(false);
          }
        });
      },
      error: (error: HttpErrorResponse) => {
        this.errorMessage.set(this.getErrorMessage(error));
        this.isLoadingDocument.set(false);
      }
    });
  }

  private loadDocumentEvents(id: number): void {
    this.fiscalService.getDocumentEvents(id).subscribe({
      next: events => this.documentEvents.set(events),
      error: () => this.documentEvents.set([])
    });
  }

  authorizeDocument(): void {
    const draft = this.savedDraft();
    if (!draft) return;
    if (this.authorizationBlockingIssues().length) {
      this.errorMessage.set('Corrija os dados fiscais destacados antes da autorização.');
      return;
    }
    if (!window.confirm('Confirmar envio da NF-e para autorização na SEFAZ?')) return;

    this.isProcessingDocument.set(true);
    this.preflightResult.set(null);
    this.errorMessage.set('');
    this.successMessage.set('');
    this.fiscalService.authorizeDocument(draft.id).subscribe({
      next: document => {
        this.savedDraft.set(document);
        this.successMessage.set(document.status === 'AUTHORIZED'
          ? 'NF-e autorizada pela SEFAZ.'
          : `A emissão não foi autorizada.${document.cStat != null ? ` cStat ${document.cStat}.` : ''}${document.xMotivo ? ` ${document.xMotivo}` : ' A resposta não trouxe um motivo.'}`);
        this.loadDocumentEvents(document.id);
        this.load();
        this.isProcessingDocument.set(false);
      },
      error: (error: HttpErrorResponse) => {
        this.errorMessage.set(this.getErrorMessage(error));
        this.isProcessingDocument.set(false);
      }
    });
  }

  reassignRejectedNumber(): void {
    const draft = this.savedDraft();
    const nextNumber = this.nextDocumentNumber();
    if (!draft || draft.status !== 'REJECTED') return;
    if (nextNumber == null) {
      this.errorMessage.set('Não foi possível carregar o próximo número da sequência. Atualize a nota e tente novamente.');
      return;
    }
    if (!window.confirm(`A nota rejeitada passará a usar o próximo número da sequência: ${nextNumber}. O número atual será mantido no histórico. Continuar?`)) return;

    this.isProcessingDocument.set(true);
    this.errorMessage.set('');
    this.successMessage.set('');
    this.fiscalService.reassignRejectedToNextNumber(draft.id, nextNumber).subscribe({
      next: document => {
        this.savedDraft.set(document);
        this.successMessage.set(`Nota renumerada para ${document.number}. Revise os dados e valide antes de enviar novamente.`);
        this.loadDocumentEvents(document.id);
        this.loadNextDocumentNumber(document.environment === 'PRODUCTION' ? 'PRODUCTION' : 'HOMOLOGATION');
        this.loadDocuments();
        this.isProcessingDocument.set(false);
      },
      error: (error: HttpErrorResponse) => {
        this.errorMessage.set(this.getErrorMessage(error));
        this.isProcessingDocument.set(false);
      }
    });
  }

  preflightDocument(): void {
    const draft = this.savedDraft();
    if (!draft) return;
    if (draft.environment !== 'HOMOLOGATION' || !['DRAFT', 'REJECTED'].includes(draft.status)) {
      this.errorMessage.set('A pré-validação está disponível somente para rascunhos de homologação.');
      return;
    }

    this.isPreflightingDocument.set(true);
    this.preflightResult.set(null);
    this.errorMessage.set('');
    this.successMessage.set('');
    this.fiscalService.preflightDocument(draft.id).subscribe({
      next: result => {
        this.preflightResult.set(result);
        this.isPreflightingDocument.set(false);
      },
      error: (error: HttpErrorResponse) => {
        this.errorMessage.set(this.getErrorMessage(error));
        this.isPreflightingDocument.set(false);
      }
    });
  }

  queryDocument(): void {
    const draft = this.savedDraft();
    if (!draft) return;
    this.processDocumentEvent(this.fiscalService.queryDocument(draft.id));
  }

  cancelDocument(): void {
    const draft = this.savedDraft();
    if (!draft) return;
    const justification = window.prompt('Informe a justificativa do cancelamento (mínimo 15 caracteres):');
    if (justification === null) return;
    if (justification.trim().length < 15) {
      this.errorMessage.set('A justificativa do cancelamento deve possuir pelo menos 15 caracteres.');
      return;
    }
    if (!window.confirm('Confirmar o cancelamento da NF-e?')) return;
    this.processDocumentEvent(this.fiscalService.cancelDocument(draft.id, justification.trim()));
  }

  sendCorrectionLetter(): void {
    const draft = this.savedDraft();
    if (!draft) return;
    const correctionText = window.prompt('Informe o texto da carta de correção:');
    if (correctionText === null) return;
    if (correctionText.trim().length < 15) {
      this.errorMessage.set('O texto da carta de correção deve possuir pelo menos 15 caracteres.');
      return;
    }
    this.processDocumentEvent(this.fiscalService.sendCorrectionLetter(draft.id, correctionText.trim()));
  }

  downloadDocumentXml(type: 'AUTHORIZED' | 'SENT' = 'AUTHORIZED'): void {
    const draft = this.savedDraft();
    if (!draft) return;
    this.fiscalService.getDocumentXml(draft.id, type).subscribe({
      next: response => {
        const disposition = response.headers.get('content-disposition') ?? '';
        const filenameMatch = disposition.match(/filename="?([^";]+)"?/i);
        const filename = filenameMatch?.[1] ?? `nfe-${draft.id}-${type.toLowerCase()}.xml`;
        const url = URL.createObjectURL(response.body as Blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = filename;
        anchor.click();
        URL.revokeObjectURL(url);
      },
      error: (error: HttpErrorResponse) => this.errorMessage.set(this.getErrorMessage(error))
    });
  }

  private processDocumentEvent(eventRequest: ReturnType<FiscalService['queryDocument']>): void {
    const draft = this.savedDraft();
    if (!draft) return;
    this.isProcessingDocument.set(true);
    this.errorMessage.set('');
    this.successMessage.set('');
    eventRequest.subscribe({
      next: event => {
        this.documentEvents.update(events => [event, ...events]);
        this.successMessage.set(`Evento fiscal registrado: ${event.status}${event.xMotivo ? ' · ' + event.xMotivo : ''}.`);
        this.fiscalService.getDocument(draft.id).subscribe({
          next: document => this.savedDraft.set(document),
          error: () => undefined
        });
        this.isProcessingDocument.set(false);
      },
      error: (error: HttpErrorResponse) => {
        this.errorMessage.set(this.getErrorMessage(error));
        this.isProcessingDocument.set(false);
      }
    });
  }

  documentStatusLabel(status: string): string {
    const labels: Record<string, string> = {
      DRAFT: 'Rascunho', SIGNED: 'Assinada', SENT: 'Enviada', AUTHORIZED: 'Autorizada',
      REJECTED: 'Rejeitada', DENIED: 'Denegada', CANCELED: 'Cancelada'
    };
    return labels[status] ?? status;
  }

  saveIssuer(): void {
    const form = this.issuerForm;
    const cnpj = form.cnpj.replace(/\D/g, '');
    const zipCode = form.zipCode.replace(/\D/g, '');
    const cityIbgeCode = form.cityIbgeCode.replace(/\D/g, '');
    const validationErrors: string[] = [];
    if (cnpj.length !== 14) validationErrors.push(`CNPJ: ${cnpj.length}/14 dígitos`);
    if (zipCode.length !== 8) validationErrors.push(`CEP: ${zipCode.length}/8 dígitos`);
    if (cityIbgeCode.length !== 7) validationErrors.push(`código IBGE: ${cityIbgeCode.length}/7 dígitos`);
    if (!/^[a-zA-Z]{2}$/.test(form.state.trim())) validationErrors.push('UF: informe duas letras');
    if (validationErrors.length) {
      this.errorMessage.set(`Confira ${validationErrors.join('; ')}. A pontuação é desconsiderada.`);
      return;
    }
    if ([form.stateRegistration, form.legalName, form.street, form.streetNumber, form.district, form.city, form.state]
      .some(value => !value.trim())) {
      this.errorMessage.set('Preencha os campos obrigatórios do emitente.');
      return;
    }

    const request: FiscalIssuerRequest = {
      ...form,
      cnpj,
      zipCode,
      cityIbgeCode,
      state: form.state.trim().toUpperCase(),
      phone: (form.phone ?? '').replace(/\D/g, '') || null,
      tradeName: (form.tradeName ?? '').trim() || null,
      complement: (form.complement ?? '').trim() || null,
      legalName: form.legalName.trim(),
      stateRegistration: form.stateRegistration.trim(),
      street: form.street.trim(),
      streetNumber: form.streetNumber.trim(),
      district: form.district.trim(),
      city: form.city.trim()
    };
    this.isSavingIssuer.set(true);
    this.errorMessage.set('');
    this.successMessage.set('');
    this.fiscalService.saveIssuer(request).subscribe({
      next: issuer => {
        this.issuer.set(issuer);
        this.successMessage.set('Dados fiscais do emitente salvos.');
        this.isSavingIssuer.set(false);
      },
      error: (error: HttpErrorResponse) => {
        this.errorMessage.set(this.getErrorMessage(error));
        this.isSavingIssuer.set(false);
      }
    });
  }

  private emptyIssuer(): FiscalIssuerRequest {
    return {
      cnpj: '', stateRegistration: '', legalName: '', tradeName: '', street: '', streetNumber: '',
      complement: '', district: '', city: '', cityIbgeCode: '', state: 'PE', zipCode: '', phone: '',
      crt: 1, ibsCbsRegime: 'SIMPLES_INSIDE'
    };
  }

  getDocumentCount(environment: 'homologation' | 'production', status: string): number {
    const key = `${environment}_${status.toLowerCase()}` as keyof FiscalDocumentSummary;
    return this.documentSummary()?.[key] ?? 0;
  }

  getEnvironmentTotal(environment: 'homologation' | 'production'): number {
    return ['draft', 'signed', 'sent', 'authorized', 'rejected', 'denied', 'canceled']
      .reduce((total, status) => total + this.getDocumentCount(environment, status), 0);
  }

  searchProducts(term: string): void {
    this.productSearch.set(term);
    if (term.trim().length < 2) { this.productResults.set([]); return; }
    this.productService.searchProducts(term).subscribe(products => this.productResults.set(products));
  }

  addDraftProduct(product: ProductResponse): void {
    const current = this.draftLines();
    const existing = current.find(line => line.product.id === product.id);
    if (existing) {
      this.draftLines.set(current.map(line => line.product.id === product.id
        ? { ...line, quantity: line.quantity + 1 }
        : line));
    } else {
      this.draftLines.set([...current, { product, productId: product.id, quantity: 1, unitPrice: product.price, discount: 0 }]);
    }
    this.productSearch.set('');
    this.productResults.set([]);
  }

  updateDraftLine(index: number, changes: Partial<Pick<FiscalDraftLine, 'quantity' | 'unitPrice' | 'discount'>>): void {
    this.draftLines.update(lines => lines.map((line, position) => position === index ? { ...line, ...changes } : line));
  }

  removeDraftLine(index: number): void {
    this.draftLines.update(lines => lines.filter((_, position) => position !== index));
  }

  get draftTotal(): number {
    return this.draftLines().reduce((total, line) => total + line.quantity * line.unitPrice - line.discount, 0)
      + Number(this.draftForm.freightAmount || 0) - Number(this.draftForm.discountTotal || 0);
  }

  searchCustomers(term: string): void {
    this.customerSearch.set(term);
    if (term.trim().length < 2) { this.customerResults.set([]); return; }
    this.customerService.searchPaged(term, 0, 8).subscribe(page => this.customerResults.set(page.content));
  }

  searchSales(term: string): void {
    this.saleSearch.set(term);
    if (term.trim().length < 1) { this.saleResults.set([]); return; }
    this.saleService.searchSales(term, 0, 8, 'all').subscribe(page => this.saleResults.set(page.content));
  }

  importSale(sale: SaleResponse): void {
    this.saleSearch.set('');
    this.saleResults.set([]);
    const request = {
      ...this.buildDraftRequest(sale.id),
      paymentMode: sale.saleStatus === 'PENDING' ? 'DEFERRED' as const : 'IMMEDIATE' as const,
      paidAmount: sale.saleStatus === 'PENDING' ? 0 : sale.total
    };
    this.draftForm.operationNature = request.operationNature;
    this.draftForm.paymentMode = request.paymentMode;
    this.draftForm.freightMode = request.freightMode;
    this.draftForm.freightAmount = request.freightAmount;
    this.draftForm.discountTotal = sale.discount || 0;
    this.isSavingDraft.set(true);
    this.errorMessage.set('');
    this.successMessage.set('');
    this.fiscalService.loadSaleAsDraft(sale.id, request).subscribe({
      next: draft => {
        const productItems = sale.items.filter(item => item.productId != null);
        const ignoredItems = sale.items.length - productItems.length;
        const importMessage = `Rascunho criado a partir da venda #${sale.id}. Cancele a venda no PDV para evitar baixa dupla de estoque.`
          + (ignoredItems > 0 ? ` ${ignoredItems} item(ns) sem produto cadastrado foram ignorados; o desconto foi rateado nos produtos importados.` : '');
        if (productItems.length) {
          forkJoin({
            products: forkJoin(productItems.map(item => this.productService.findById(item.productId!))),
            customer: draft.customerId ? this.customerService.findById(draft.customerId) : of(null)
          }).subscribe({
            next: ({ products, customer }) => {
              this.draftLines.set(productItems.map((item, index) => ({
                product: products[index],
                productId: products[index].id,
                quantity: item.quantity,
                unitPrice: item.manualPrice ?? item.productPrice,
                discount: 0
              })));
              this.selectedCustomer.set(customer);
              this.onDraftSaved(draft, importMessage);
            },
            error: (error: HttpErrorResponse) => { this.errorMessage.set(this.getErrorMessage(error)); this.isSavingDraft.set(false); }
          });
        } else {
          this.onDraftSaved(draft, `Rascunho #${draft.id} criado, mas os itens não puderam ser carregados para revisão.`);
        }
      },
      error: (error: HttpErrorResponse) => {
        console.error(`Falha ao importar venda para NF-e (HTTP ${error.status}): ${error.error?.message ?? JSON.stringify(error.error)}`);
        this.errorMessage.set(this.getErrorMessage(error));
        this.isSavingDraft.set(false);
      }
    });
  }

  saveDraft(): void {
    if (!this.draftLines().length) { this.errorMessage.set('Adicione pelo menos um produto à NF-e.'); return; }
    if (this.draftFiscalIssues().length) {
      this.errorMessage.set(`Complete o cadastro fiscal antes de salvar: ${this.draftFiscalIssues().join('; ')}.`);
      return;
    }
    if (this.draftForm.paymentMode === 'DEFERRED' && !this.selectedCustomer()) {
      this.errorMessage.set('Selecione um cliente para uma nota a receber.'); return;
    }
    this.isSavingDraft.set(true);
    this.errorMessage.set('');
    this.successMessage.set('');
    const existingDraft = this.savedDraft();
    const request = this.buildDraftRequest(existingDraft?.sourceSaleId ?? null);
    const save = existingDraft
      ? this.fiscalService.updateDraft(existingDraft.id, request)
      : this.fiscalService.createDraft(request);
    save.subscribe({
      next: draft => this.onDraftSaved(draft, `Rascunho fiscal #${draft.id} ${existingDraft ? 'atualizado' : 'salvo'}. A emissão ainda não está disponível.`),
      error: (error: HttpErrorResponse) => {
        console.error(`Falha ao salvar rascunho (HTTP ${error.status}): ${error.error?.message ?? JSON.stringify(error.error)}`);
        this.errorMessage.set(this.getErrorMessage(error));
        this.isSavingDraft.set(false);
      }
    });
  }

  private buildDraftRequest(sourceSaleId: number | null = null): FiscalDraftRequest {
    return {
      sourceSaleId,
      customerId: this.selectedCustomer()?.id ?? null,
      operationNature: this.draftForm.operationNature.trim(),
      freightMode: Number(this.draftForm.freightMode),
      freightAmount: Number(this.draftForm.freightAmount) || 0,
      paymentMode: this.draftForm.paymentMode,
      paidAmount: this.draftForm.paymentMode === 'DEFERRED' ? 0 : this.draftTotal,
      changeAmount: 0,
      discountTotal: Number(this.draftForm.discountTotal) || 0,
      additionalInfo: this.draftForm.additionalInfo.trim(),
      items: this.draftLines().map(({ product, ...item }) => ({
        productId: product.id,
        quantity: Number(item.quantity),
        unitPrice: Number(item.unitPrice),
        discount: Number(item.discount) || 0
      })),
      payments: []
    };
  }

  private onDraftSaved(draft: FiscalDraftDocument, message: string): void {
    this.savedDraft.set(draft);
    this.isReviewingDraft.set(true);
    this.preflightResult.set(null);
    this.successMessage.set(message);
    this.isSavingDraft.set(false);
    this.load();
  }

  startNewDraft(): void {
    this.savedDraft.set(null);
    this.isReviewingDraft.set(false);
    this.preflightResult.set(null);
    const environment = this.config()?.switchPosition;
    this.loadNextDocumentNumber(environment === 'PRODUCTION' ? 'PRODUCTION' : 'HOMOLOGATION');
    this.draftLines.set([]);
    this.selectedCustomer.set(null);
    this.draftForm = { operationNature: 'VENDA', paymentMode: 'IMMEDIATE', freightMode: 9, freightAmount: 0, discountTotal: 0, additionalInfo: '' };
    this.successMessage.set('');
  }

  continueEditingDraft(): void {
    this.isReviewingDraft.set(false);
    this.preflightResult.set(null);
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
