import { Component, inject, signal, computed, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { HttpErrorResponse } from '@angular/common/http';
import {
  debounceTime,
  distinctUntilChanged,
  Subject,
  switchMap,
  tap,
} from 'rxjs';
import {
  ProductService,
  ProductResponse,
  CategoryEnum,
  ProductRequest,
  Page,
  ProductBulkRequest,
  FISCAL_UNITS,
  PurchaseInvoicePreview,
  PurchaseInvoiceImportItem,
  PurchaseProductMatch,
} from '../../core/service/product.service';
import { ProductCreateDialogComponent } from '../../shared/models/product/product-modal';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { FiscalService, FiscalTaxProfile } from '../../core/service/fiscal.service';

type ProductState = 'idle' | 'loading' | 'success' | 'error';
type PurchaseDraftStatus = 'pending' | 'saving' | 'saved' | 'error';

interface PurchaseProductDraft {
  sourceName: string;
  sourceNcm: string | null;
  sourceUnit: string;
  invoiceTaxOrigin: number | null;
  matchingProducts: PurchaseProductMatch[];
  matchState: 'new' | 'existing' | 'needs-review';
  existingProductId: number | null;
  currentStock: number;
  quantityReceived: number;
  name: string;
  description: string;
  price: number | null;
  categoryEnum: CategoryEnum | '';
  ncm: string;
  cfop: string;
  taxOrigin: number | null;
  taxUnit: string;
  taxProfileId: number | null;
  saveStatus: PurchaseDraftStatus;
  saveError: string;
}

@Component({
  selector: 'app-product',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    MatIconModule,
    MatDialogModule,
  ],
  templateUrl: './product.html',
  styleUrls: ['./product.scss']
})
export class Product implements OnInit {
  showModal = signal(false);
  private api = inject(ProductService);
  private fiscalService = inject(FiscalService);
  private dialog = inject(MatDialog);
  taxProfiles = signal<FiscalTaxProfile[]>([]);
  defaultSimpleTaxProfileId = signal<number | null>(null);
  fiscalUnits = FISCAL_UNITS;
  purchaseXmlLoading = signal(false);
  purchaseXmlError = signal('');
  purchaseInvoicePreview = signal<PurchaseInvoicePreview | null>(null);
  purchaseDrafts = signal<PurchaseProductDraft[]>([]);
  purchaseSaveLoading = signal(false);
  purchaseSaveSummary = signal('');
  purchaseSaveHasErrors = signal(false);
  purchasePendingCount = computed(() => this.purchaseDrafts()
    .filter(draft => draft.saveStatus !== 'saved').length);
  canSavePurchaseDrafts = computed(() => !this.purchaseSaveLoading()
    && this.purchasePendingCount() > 0
    && this.purchaseDrafts()
      .filter(draft => draft.saveStatus !== 'saved')
      .every(draft => !this.getPurchaseDraftValidationMessage(draft)));

  isBulkEditing = signal(false);
  serverPage = signal<Page<ProductResponse> | null>(null);
  state = signal<ProductState>('idle');
  errorMessage = signal('');

  search = signal('');
  categoryFilter = signal<CategoryEnum | 'all'>('all');
  lowStockFilter = signal(false);

  editingProductId = signal<number | null>(null);
  editForm = signal({
    barcode: '',
    name: '',
    description: '',
    categoryEnum: CategoryEnum.CAMA,
    price: 0,
    stockQty: 0,
    ncm: '',
    cfop: '5102',
    taxOrigin: 0 as number | null,
    taxUnit: 'UN',
    taxProfileId: null as number | null
  });

  currentPage = signal(1);
  itemsPerPage = signal(10);

  products = computed(() => this.serverPage()?.content ?? []);
  totalItems = computed(() => this.serverPage()?.totalElements ?? 0);
  totalPages = computed(() => this.serverPage()?.totalPages ?? 0);

  totalProducts = computed(() => this.totalItems());

  lowStockCount = computed(() => this.products().filter(p => this.isLowStock(p)).length);
  inStockCount  = computed(() => this.products().filter(p => !this.isLowStock(p) && p.stockQty > 0).length);

  camaCount    = computed(() => this.products().filter(p => p.categoryEnum === CategoryEnum.CAMA).length);
  mesaCount    = computed(() => this.products().filter(p => p.categoryEnum === CategoryEnum.MESA).length);
  banhoCount   = computed(() => this.products().filter(p => p.categoryEnum === CategoryEnum.BANHO).length);
  bordadoCount = computed(() => this.products().filter(p => p.categoryEnum === CategoryEnum.BORDADO).length);

  visiblePages = computed(() => {
    const total = this.totalPages();
    const current = this.currentPage();
    const pages: number[] = [];

    if (total <= 5) {
      for (let i = 1; i <= total; i++) pages.push(i);
    } else {
      if (current <= 3) {
        pages.push(1, 2, 3, 4, 5);
        if (total > 5) pages.push(-1);
      } else if (current >= total - 2) {
        pages.push(-1);
        pages.push(total - 4, total - 3, total - 2, total - 1, total);
      } else {
        pages.push(-1);
        pages.push(current - 1, current, current + 1);
        pages.push(-1);
      }
    }
    return pages;
  });

  isLoading = computed(() => this.state() === 'loading');
  hasError  = computed(() => this.state() === 'error');

  private searchSubject = new Subject<string>();

  categoriesWithoutBordado = Object
    .values(CategoryEnum)
    .filter(cat => cat !== CategoryEnum.BORDADO);

  ngOnInit() {
    this.setupSearch();
    this.loadPage();
    this.fiscalService.getTaxProfiles().subscribe({
      next: profiles => {
        this.taxProfiles.set(profiles);
        const defaultProfile = this.findDefaultSimpleProfile(profiles);
        this.defaultSimpleTaxProfileId.set(defaultProfile?.id ?? null);
        if (this.editingProductId() !== null && this.editForm().taxProfileId === null && defaultProfile) {
          this.updateEditFormField('taxProfileId', defaultProfile.id);
        }
      }
    });
  }

  loadPage() {
    this.state.set('loading');

    const term     = this.search();
    const page     = this.currentPage() - 1;
    const size     = this.itemsPerPage();
    const category = this.lowStockFilter()
      ? ''
      : (this.categoryFilter() as string);

    this.api.searchPaged(term, page, size, category).subscribe({
      next: result => {
        this.serverPage.set(result);
        this.state.set('success');
      },
      error: err => {
        console.error('❌ Erro ao carregar produtos:', err);
        this.state.set('error');
        this.errorMessage.set('Erro ao carregar produtos');
      }
    });
  }

  private setupSearch() {
    this.searchSubject.pipe(
      debounceTime(500),
      distinctUntilChanged(),
      tap(() => {
        this.currentPage.set(1);
        this.state.set('loading');
      }),
      switchMap(() => {
        const term     = this.search();
        const page     = 0;
        const size     = this.itemsPerPage();
        const category = this.lowStockFilter() ? '' : (this.categoryFilter() as string);
        return this.api.searchPaged(term, page, size, category);
      })
    ).subscribe({
      next: result => {
        this.serverPage.set(result);
        this.state.set('success');
      },
      error: err => {
        this.state.set('error');
        this.errorMessage.set('Erro ao buscar produtos');
        console.error('Search error:', err);
      }
    });
  }

  applyCategoryFilter(category: CategoryEnum | 'all') {
    this.lowStockFilter.set(false);
    this.categoryFilter.set(category);
    this.currentPage.set(1);
    this.loadPage();
  }

  applyLowStockFilter() {
    this.lowStockFilter.set(true);
    this.categoryFilter.set('all');
    this.currentPage.set(1);
    this.loadPage();
  }

  filteredList = computed(() => {
    const isLowStockActive = this.lowStockFilter();
    if (!isLowStockActive) return this.products();
    return this.products().filter(p => this.isLowStock(p));
  });

  onSearchInput(event: Event) {
    const value = (event.target as HTMLInputElement).value;
    this.search.set(value);
    this.searchSubject.next(value);
  }

  goToPage(page: number) {
    if (page >= 1 && page <= this.totalPages()) {
      this.currentPage.set(page);
      this.loadPage();
    }
  }

  nextPage() {
    if (this.currentPage() < this.totalPages()) {
      this.currentPage.update(p => p + 1);
      this.loadPage();
    }
  }

  previousPage() {
    if (this.currentPage() > 1) {
      this.currentPage.update(p => p - 1);
      this.loadPage();
    }
  }

  changeItemsPerPage(event: Event) {
    const value = (event.target as HTMLSelectElement).value;
    this.itemsPerPage.set(Number(value));
    this.currentPage.set(1);
    this.loadPage();
  }

  getStartIndex(): number {
    if (this.totalItems() === 0) return 0;
    return (this.currentPage() - 1) * this.itemsPerPage() + 1;
  }

  getEndIndex(): number {
    return Math.min(this.currentPage() * this.itemsPerPage(), this.totalItems());
  }

  onPurchaseXmlSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    const hasUnsavedDrafts = this.purchaseDrafts().some(draft => draft.saveStatus !== 'saved');
    if (hasUnsavedDrafts && !window.confirm(
      'Há produtos da nota atual que ainda não foram salvos. Deseja descartá-los e importar outro XML?'
    )) {
      return;
    }

    this.purchaseXmlLoading.set(true);
    this.purchaseXmlError.set('');
    this.purchaseSaveSummary.set('');
    this.purchaseSaveHasErrors.set(false);
    this.purchaseInvoicePreview.set(null);
    this.purchaseDrafts.set([]);
    this.api.previewPurchaseXml(file).subscribe({
      next: preview => {
        this.purchaseInvoicePreview.set(preview);
        this.purchaseDrafts.set(preview.items.map(item => {
          const matchedProduct = item.existingProducts.length === 1
            ? item.existingProducts[0]
            : null;
          return {
            sourceName: item.description,
            sourceNcm: item.ncm,
            sourceUnit: item.commercialUnit,
            invoiceTaxOrigin: item.taxOrigin,
            matchingProducts: item.existingProducts,
            matchState: item.existingProducts.length === 0
              ? 'new'
              : item.existingProducts.length === 1 ? 'existing' : 'needs-review',
            existingProductId: matchedProduct?.id ?? null,
            currentStock: matchedProduct?.stockQty ?? 0,
            quantityReceived: item.commercialQuantity,
            name: matchedProduct?.name ?? item.description,
            description: matchedProduct?.description ?? item.description,
            price: matchedProduct?.price ?? null,
            categoryEnum: matchedProduct?.categoryEnum ?? '',
            ncm: matchedProduct?.ncm ?? item.ncm ?? '',
            cfop: matchedProduct?.cfop || '5102',
            taxOrigin: matchedProduct?.taxOrigin ?? item.taxOrigin,
            taxUnit: item.commercialUnit,
            taxProfileId: matchedProduct?.taxProfileId ?? this.defaultSimpleTaxProfileId(),
            saveStatus: 'pending',
            saveError: '',
          };
        }));
        this.purchaseXmlLoading.set(false);
      },
      error: error => {
        this.purchaseXmlError.set(this.getPurchaseXmlErrorMessage(error));
        this.purchaseXmlLoading.set(false);
      },
    });
  }

  openModal() {
    const dialogRef = this.dialog.open(ProductCreateDialogComponent, {
      width: '680px',
      disableClose: true,
    });

    dialogRef.afterClosed().subscribe((result: ProductRequest | undefined) => {
      if (result) {
        this.createProduct(result);
      }
    });
  }

  selectPurchaseMatch(index: number, productId: number | null) {
    const draft = this.purchaseDrafts()[index];
    if (!draft || draft.saveStatus === 'saved') return;

    if (productId === null) {
      this.updatePurchaseDraft(index, {
        ...this.newPurchaseProductValues(draft),
        matchState: 'needs-review',
        existingProductId: null,
        currentStock: 0,
      });
      return;
    }

    if (productId === 0) {
      this.updatePurchaseDraft(index, {
        ...this.newPurchaseProductValues(draft),
        matchState: 'new',
        existingProductId: null,
        currentStock: 0,
      });
      return;
    }

    const match = draft.matchingProducts.find(product => product.id === productId);
    if (!match) return;
    this.updatePurchaseDraft(index, {
      matchState: 'existing',
      existingProductId: match.id,
      currentStock: match.stockQty,
      name: match.name,
      description: match.description ?? draft.sourceName,
      price: match.price,
      categoryEnum: match.categoryEnum ?? '',
      ncm: match.ncm ?? draft.sourceNcm ?? '',
      cfop: match.cfop || '5102',
      taxOrigin: match.taxOrigin ?? draft.invoiceTaxOrigin,
      taxUnit: draft.sourceUnit,
      taxProfileId: match.taxProfileId ?? this.defaultSimpleTaxProfileId(),
    });
  }

  private newPurchaseProductValues(draft: PurchaseProductDraft) {
    return {
      name: draft.sourceName,
      description: draft.sourceName,
      price: null,
      categoryEnum: '' as const,
      ncm: draft.sourceNcm ?? '',
      cfop: '5102',
      taxOrigin: draft.invoiceTaxOrigin,
      taxUnit: draft.sourceUnit,
      taxProfileId: this.defaultSimpleTaxProfileId(),
    };
  }

  private getPurchaseXmlErrorMessage(error: unknown): string {
    if (error instanceof HttpErrorResponse
      && typeof error.error?.message === 'string'
      && error.error.message.trim()) {
      return error.error.message;
    }
    return 'Não foi possível ler o XML de compra.';
  }

  createProduct(data: ProductRequest) {
    this.api.create(data).subscribe({
      next: newProduct => {
        alert(`Produto "${newProduct.name}" criado com sucesso!`);
        this.loadPage();
      },
      error: err => {
        alert('Erro ao criar produto. Verifique o console.');
        console.error('Create error:', err);
      }
    });
  }

  handleProductCreated(data: ProductRequest) {
    this.api.create(data).subscribe({
      next: newProduct => {
        this.showModal.set(false);
        alert(`Produto "${newProduct.name}" criado com sucesso!`);
        this.loadPage();
      },
      error: err => {
        alert('Erro ao criar produto. Verifique o console.');
        console.error('Create error:', err);
      }
    });
  }

  startEditing(product: ProductResponse) {
    this.editingProductId.set(product.id);
    this.editForm.set({
      barcode: product.barcode || '',
      name: product.name,
      description: product.description || '',
      categoryEnum: product.categoryEnum,
      price: product.price,
      stockQty: product.stockQty,
      ncm: product.ncm || '',
      cfop: product.cfop || '5102',
      taxOrigin: product.taxOrigin ?? 0,
      taxUnit: product.taxUnit || 'UN',
      taxProfileId: product.taxProfileId ?? this.defaultSimpleTaxProfileId()
    });
   }

  cancelEditing() {
    this.editingProductId.set(null);
    this.editForm.set({
      barcode: '',
      name: '',
      description: '',
      categoryEnum: CategoryEnum.CAMA,
      price: 0,
      stockQty: 0,
      ncm: '',
      cfop: '5102',
      taxOrigin: 0,
      taxUnit: 'UN',
      taxProfileId: null
    });
  }

  saveEditing() {
    const productId = this.editingProductId();
    if (!productId) return;

    const formData = this.editForm();

    if (!formData.name.trim()) {
      alert('O nome do produto é obrigatório');
      return;
    }
    if (formData.price < 0 || formData.stockQty < 0) {
      alert('Valores não podem ser negativos');
      return;
    }
    if ((formData.ncm && !/^\d{8}$/.test(formData.ncm)) || (formData.cfop && !/^\d{4}$/.test(formData.cfop))) {
      alert('NCM deve ter 8 dígitos e CFOP deve ter 4 dígitos');
      return;
    }
    if (formData.taxOrigin !== null && !Number.isInteger(Number(formData.taxOrigin))) {
      alert('Selecione uma origem válida para a mercadoria');
      return;
    }

    const currentProduct = this.products().find(p => p.id === productId);
    if (!currentProduct) return;

    const updateData: ProductRequest = {
      barcode: formData.barcode,
      name: formData.name,
      description: formData.description,
      categoryEnum: formData.categoryEnum,
      price: Number(formData.price),
      stockQty: Number(formData.stockQty),
      ncm: formData.ncm.trim(),
      cfop: formData.cfop.trim(),
      taxOrigin: formData.taxOrigin === null ? null : Number(formData.taxOrigin),
      taxUnit: formData.taxUnit.trim().toUpperCase(),
      taxProfileId: formData.taxProfileId === null ? null : Number(formData.taxProfileId)
    };

    this.api.update(productId, updateData).subscribe({
      next: () => {
        this.cancelEditing();
        alert('Produto atualizado com sucesso!');
        this.loadPage();
      },
      error: err => {
        alert('Erro ao atualizar produto');
        console.error('Update error:', err);
      }
    });
  }

  isLowStock(product: ProductResponse): boolean {
    return product.stockQty < 5;
  }

  private findDefaultSimpleProfile(profiles: FiscalTaxProfile[]): FiscalTaxProfile | undefined {
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    return profiles.find(profile => profile.active
      && profile.name.toLocaleLowerCase('pt-BR').includes('simples nacional')
      && profile.validFrom <= today
      && (!profile.validTo || profile.validTo >= today));
  }

  getStockStatus(product: ProductResponse): string {
    if (product.stockQty === 0) return 'Esgotado';
    if (this.isLowStock(product)) return 'Estoque Baixo';
    return 'Em Estoque';
  }

  getCategoryLabel(category: CategoryEnum): string {
    const labels = {
      [CategoryEnum.CAMA]:    'Cama',
      [CategoryEnum.MESA]:    'Mesa',
      [CategoryEnum.BANHO]:   'Banho',
      [CategoryEnum.BORDADO]: 'Bordado',
    };
    return labels[category] || category;
  }

  canSuggestCfop(product: ProductResponse): boolean {
    const profileId = product.taxProfileId ?? this.defaultSimpleTaxProfileId();
    return this.taxProfiles().some(profile => profile.id === profileId && profile.csosn === '102');
  }

  getCategoryIcon(category: CategoryEnum): string {
    const icons = {
      [CategoryEnum.CAMA]:    'bed',
      [CategoryEnum.MESA]:    'table_restaurant',
      [CategoryEnum.BANHO]:   'bathtub',
      [CategoryEnum.BORDADO]: 'embroidery_needle',
    };
    return icons[category] || 'category';
  }

  toggleBulkEdit() {
  if (this.isBulkEditing()) {
    this.cancelEditing();
  }
  this.isBulkEditing.set(!this.isBulkEditing());
}

saveAllChanges() {
  this.state.set('loading');

  const updates: ProductBulkRequest[] = this.products().map(p => ({
    id: p.id,
    name: p.name,
    description: p.description,
    price: p.price,
    stockQty: p.stockQty,
    barcode: p.barcode,
    categoryEnum: p.categoryEnum,
    ncm: p.ncm || '',
    cfop: p.cfop ?? '5102',
    taxOrigin: p.taxOrigin,
    taxUnit: p.taxUnit || 'UN',
    taxProfileId: p.taxProfileId
  }));

  this.api.updateBulk(updates).subscribe({
    next: () => {
      alert('Todos os produtos foram atualizados!');
      this.isBulkEditing.set(false);
      this.loadPage();
    },
    error: (err) => {
      this.state.set('error');
      alert('Erro ao atualizar em massa.');
      console.error(err);
    }
  });
  }

  updateEditFormField(field: string, value: any) {
    this.editForm.update(prev => ({
      ...prev,
      [field]: value
    }));
  }

  updatePurchaseDraft(index: number, changes: Partial<PurchaseProductDraft>) {
    this.purchaseDrafts.update(drafts => drafts.map((draft, draftIndex) => {
      if (draftIndex !== index || draft.saveStatus === 'saved') return draft;
      return {
        ...draft,
        ...changes,
        saveStatus: changes.saveStatus
          ?? (draft.saveStatus === 'error' ? 'pending' : draft.saveStatus),
        saveError: changes.saveError ?? '',
      };
    }));
    this.purchaseSaveSummary.set('');
    this.purchaseSaveHasErrors.set(false);
  }

  getPurchaseDraftValidationMessage(draft: PurchaseProductDraft): string {
    if (draft.matchState === 'needs-review') {
      return 'Selecione qual produto existente receberá o estoque.';
    }
    if (draft.matchState === 'existing' && draft.existingProductId === null) {
      return 'Selecione um produto existente válido.';
    }
    if (!draft.name.trim()) return 'Informe o nome do produto.';
    if (draft.name.trim().length > 50) return 'O nome do produto deve ter no máximo 50 caracteres.';
    if (!draft.categoryEnum) return 'Selecione uma categoria.';
    if (draft.price === null || !Number.isFinite(draft.price) || draft.price < 0) {
      return 'Informe um preço de venda válido.';
    }
    if (!Number.isInteger(draft.quantityReceived) || draft.quantityReceived <= 0) {
      return 'A quantidade recebida deve ser um inteiro maior que zero.';
    }
    if (!Number.isSafeInteger(draft.currentStock + draft.quantityReceived)) {
      return 'A soma do estoque excede o limite suportado.';
    }
    if (draft.ncm && !/^\d{8}$/.test(draft.ncm.trim())) return 'NCM deve ter 8 dígitos.';
    if (draft.cfop && !/^\d{4}$/.test(draft.cfop.trim())) return 'CFOP deve ter 4 dígitos.';
    if (draft.taxOrigin !== null
      && (!Number.isInteger(draft.taxOrigin) || draft.taxOrigin < 0 || draft.taxOrigin > 8)) {
      return 'Selecione uma origem válida.';
    }
    if (!draft.taxUnit.trim()) return 'Selecione uma unidade fiscal.';
    return '';
  }

  savePurchaseDrafts() {
    const pending = this.purchaseDrafts()
      .map((draft, index) => ({ draft, index }))
      .filter(({ draft }) => draft.saveStatus !== 'saved');
    const preview = this.purchaseInvoicePreview();
    if (!preview || !pending.length
      || pending.some(({ draft }) => this.getPurchaseDraftValidationMessage(draft))) {
      return;
    }

    const items = pending.map(({ draft }) => this.toPurchaseImportItem(draft));
    this.purchaseSaveSummary.set('');
    this.purchaseSaveHasErrors.set(false);
    this.purchaseSaveLoading.set(true);
    pending.forEach(({ index }) => this.updatePurchaseDraft(index, { saveStatus: 'saving' }));
    this.api.importPurchaseInvoice({ accessKey: preview.accessKey, items }).subscribe({
      next: () => {
        pending.forEach(({ index }) => this.updatePurchaseDraft(index, { saveStatus: 'saved' }));
        this.purchaseSaveSummary.set(
          'Importação concluída. Os produtos foram atualizados e o estoque foi somado pela quantidade da nota.'
        );
        this.loadPage();
        this.purchaseSaveLoading.set(false);
      },
      error: error => {
        const message = this.getPurchaseSaveErrorMessage(error);
        pending.forEach(({ index }) => this.updatePurchaseDraft(index, {
          saveStatus: 'error',
          saveError: message,
        }));
        this.purchaseSaveSummary.set(message);
        this.purchaseSaveHasErrors.set(true);
        this.purchaseSaveLoading.set(false);
      },
    });
  }

  private toPurchaseImportItem(draft: PurchaseProductDraft): PurchaseInvoiceImportItem {
    if (!draft.categoryEnum || draft.price === null
      || draft.matchState === 'needs-review'
      || (draft.matchState === 'existing' && draft.existingProductId === null)) {
      throw new Error('O item da nota não passou pela validação antes de salvar.');
    }
    return {
      existingProductId: draft.matchState === 'existing' ? draft.existingProductId : null,
      forceCreateNew: draft.matchState === 'new' && draft.matchingProducts.length > 1,
      sourceName: draft.sourceName,
      sourceNcm: draft.sourceNcm,
      sourceUnit: draft.sourceUnit,
      name: draft.name.trim(),
      description: draft.description.trim(),
      price: draft.price,
      categoryEnum: draft.categoryEnum,
      ncm: draft.ncm.trim(),
      cfop: draft.cfop.trim(),
      taxOrigin: draft.taxOrigin,
      taxUnit: draft.taxUnit.trim(),
      taxProfileId: draft.taxProfileId,
      quantityReceived: draft.quantityReceived,
    };
  }

  private getPurchaseSaveErrorMessage(error: unknown): string {
    if (error instanceof HttpErrorResponse
      && typeof error.error?.message === 'string'
      && error.error.message.trim()) {
      return error.error.message;
    }
    return 'Não foi possível salvar este produto. Revise os dados e tente novamente.';
  }
}
