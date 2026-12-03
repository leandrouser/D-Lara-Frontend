import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { of } from 'rxjs';
import { FiscalService } from '../../core/service/fiscal.service';
import {
  CategoryEnum,
  Page,
  ProductResponse,
  ProductService,
  PurchaseInvoicePreview,
  PurchaseProductMatch,
} from '../../core/service/product.service';
import { Product } from './product';

describe('Product purchase XML drafts', () => {
  let component: Product;
  let api: jasmine.SpyObj<ProductService>;

  const emptyPage: Page<ProductResponse> = {
    content: [],
    totalElements: 0,
    totalPages: 0,
    size: 10,
    number: 0,
    first: true,
    last: true,
  };

  const preview: PurchaseInvoicePreview = {
    accessKey: '35260943672716000814550010002059641564382377',
    invoiceNumber: '205964',
    series: '1',
    issuedAt: '2026-09-04T10:00:00',
    supplierName: 'Fornecedor',
    items: [
      {
        description: 'Toalha de mesa',
        ncm: '63026000',
        commercialUnit: 'PC',
        commercialQuantity: 3,
        tributaryUnit: 'PC',
        taxOrigin: 0,
        existingProducts: [],
      },
      {
        description: 'Toalha de banho',
        ncm: '63026000',
        commercialUnit: 'PC',
        commercialQuantity: 2,
        tributaryUnit: 'PC',
        taxOrigin: 0,
        existingProducts: [],
      },
    ],
  };

  beforeEach(() => {
    api = jasmine.createSpyObj<ProductService>(
      'ProductService',
      ['create', 'searchPaged', 'previewPurchaseXml', 'importPurchaseInvoice', 'updateBulk']
    );
    api.searchPaged.and.returnValue(of(emptyPage));
    api.previewPurchaseXml.and.returnValue(of(preview));
    api.updateBulk.and.returnValue(of([]));

    TestBed.configureTestingModule({
      providers: [
        { provide: ProductService, useValue: api },
        { provide: FiscalService, useValue: { getTaxProfiles: () => of([]) } },
        { provide: MatDialog, useValue: { open: jasmine.createSpy('open') } },
      ],
    });

    component = TestBed.runInInjectionContext(() => new Product());
  });

  function validDraft(name: string) {
    return {
      sourceName: name,
      sourceNcm: '63026000',
      sourceUnit: 'PC',
      invoiceTaxOrigin: 0,
      matchingProducts: [],
      matchState: 'new' as const,
      existingProductId: null,
      currentStock: 0,
      quantityReceived: 1,
      name,
      description: name,
      price: 19.9,
      categoryEnum: CategoryEnum.CAMA,
      ncm: '63026000',
      cfop: '',
      taxOrigin: 0,
      taxUnit: 'PC',
      taxProfileId: null,
      saveStatus: 'pending' as const,
      saveError: '',
    };
  }

  it('creates an editable draft for every item returned by the XML preview', () => {
    const file = new File(['<xml />'], 'purchase.xml', { type: 'text/xml' });
    const input = { files: [file], value: file.name };

    component.onPurchaseXmlSelected({ target: input } as unknown as Event);

    expect(component.purchaseDrafts().length).toBe(2);
    expect(component.purchaseDrafts()[0]).toEqual(jasmine.objectContaining({
      name: 'Toalha de mesa',
      ncm: '63026000',
      taxUnit: 'PC',
      quantityReceived: 3,
      cfop: '5102',
      matchState: 'new',
      saveStatus: 'pending',
    }));
    expect(component.purchaseDrafts()[1].name).toBe('Toalha de banho');
  });

  it('requires a sale price and category before enabling the save action', () => {
    component.purchaseDrafts.set([{
      ...validDraft('Toalha'),
      price: null,
      categoryEnum: '',
    }]);

    expect(component.canSavePurchaseDrafts()).toBeFalse();
    component.savePurchaseDrafts();
    expect(api.create).not.toHaveBeenCalled();
  });

  it('rejects product names longer than the backend field limit', () => {
    component.purchaseDrafts.set([validDraft('T'.repeat(51))]);

    expect(component.canSavePurchaseDrafts()).toBeFalse();
    expect(component.getPurchaseDraftValidationMessage(component.purchaseDrafts()[0]))
      .toBe('O nome do produto deve ter no máximo 50 caracteres.');
  });

  it('preselects a unique product match and displays its current stock', () => {
    const match: PurchaseProductMatch = {
      id: 8,
      name: 'Toalha já cadastrada',
      description: 'Toalha',
      price: 25,
      stockQty: 6,
      categoryEnum: CategoryEnum.BANHO,
      ncm: '63026000',
      cfop: '5102',
      taxOrigin: 0,
      taxUnit: 'PC',
      taxProfileId: null,
    };
    api.previewPurchaseXml.and.returnValue(of({
      ...preview,
      items: [{ ...preview.items[0], existingProducts: [match] }],
    }));

    const file = new File(['<xml />'], 'purchase.xml', { type: 'text/xml' });
    component.onPurchaseXmlSelected({ target: { files: [file], value: file.name } } as unknown as Event);

    expect(component.purchaseDrafts()[0]).toEqual(jasmine.objectContaining({
      matchState: 'existing',
      existingProductId: 8,
      currentStock: 6,
      quantityReceived: 3,
      price: 25,
    }));
  });

  it('uses CFOP 5102 by default when editing a product without a fixed CFOP', () => {
    component.startEditing({
      id: 8,
      name: 'Toalha',
      description: 'Toalha de mesa',
      price: 25,
      barcode: '123',
      categoryEnum: CategoryEnum.MESA,
      stockQty: 6,
      ncm: '63026000',
      cfop: null,
      taxOrigin: 0,
      taxUnit: 'PC',
      taxProfileId: null,
    });

    expect(component.editForm().cfop).toBe('5102');
  });

  it('allows editing and submits fiscal fields during bulk product editing', () => {
    const product: ProductResponse = {
      id: 8,
      name: 'Toalha',
      description: 'Toalha de mesa',
      price: 25,
      barcode: '123',
      categoryEnum: CategoryEnum.MESA,
      stockQty: 6,
      ncm: null,
      cfop: null,
      taxOrigin: null,
      taxUnit: null,
      taxProfileId: null,
    };
    api.searchPaged.and.returnValue(of({ ...emptyPage, content: [product] }));
    const fixture = TestBed.createComponent(Product);
    fixture.detectChanges();
    fixture.componentInstance.isBulkEditing.set(true);
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    const ncm = root.querySelector<HTMLInputElement>('input[aria-label="NCM"]');
    const cfop = root.querySelector<HTMLInputElement>('input[aria-label="CFOP"]');
    const origin = root.querySelector<HTMLSelectElement>('select[aria-label="Origem da mercadoria"]');
    const unit = root.querySelector<HTMLSelectElement>('select[aria-label="Unidade fiscal"]');
    const profile = root.querySelector<HTMLSelectElement>('select[aria-label="Perfil tributário"]');
    expect(ncm).not.toBeNull();
    expect(cfop).not.toBeNull();
    expect(origin).not.toBeNull();
    expect(unit).not.toBeNull();
    expect(profile).not.toBeNull();

    ncm!.value = '61091000';
    ncm!.dispatchEvent(new Event('input'));
    cfop!.value = '5102';
    cfop!.dispatchEvent(new Event('input'));
    const importedOrigin = Array.from(origin!.options)
      .find(option => option.textContent?.includes('1 ·'));
    origin!.value = importedOrigin!.value;
    origin!.dispatchEvent(new Event('change'));
    unit!.value = 'PC';
    unit!.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    spyOn(window, 'alert');
    fixture.componentInstance.saveAllChanges();

    expect(api.updateBulk).toHaveBeenCalledWith([jasmine.objectContaining({
      id: 8,
      ncm: '61091000',
      cfop: '5102',
      taxOrigin: 1,
      taxUnit: 'PC',
      taxProfileId: null,
    })]);
  });

  it('sends an explicit create-new choice for ambiguous matches', () => {
    api.importPurchaseInvoice.and.returnValue(of([]));
    component.purchaseInvoicePreview.set(preview);
    component.purchaseDrafts.set([{
      ...validDraft('Toalha'),
      matchState: 'needs-review',
      matchingProducts: [
        { id: 1, name: 'Toalha 1', description: null, price: 10, stockQty: 1, categoryEnum: CategoryEnum.MESA, ncm: '63026000', cfop: '5102', taxOrigin: 0, taxUnit: 'PC', taxProfileId: null },
        { id: 2, name: 'Toalha 2', description: null, price: 10, stockQty: 2, categoryEnum: CategoryEnum.MESA, ncm: '63026000', cfop: '5102', taxOrigin: 0, taxUnit: 'PC', taxProfileId: null },
      ],
    }]);

    component.selectPurchaseMatch(0, 0);
    component.updatePurchaseDraft(0, { price: 19.9, categoryEnum: CategoryEnum.CAMA });
    component.savePurchaseDrafts();

    expect(api.importPurchaseInvoice).toHaveBeenCalledWith(jasmine.objectContaining({
      items: [jasmine.objectContaining({
        existingProductId: null,
        forceCreateNew: true,
      })],
    }));
  });

  it('submits all valid rows together and marks them saved', () => {
    api.importPurchaseInvoice.and.returnValue(of([]));
    component.purchaseInvoicePreview.set(preview);
    component.purchaseDrafts.set([validDraft('Primeiro'), validDraft('Segundo')]);

    component.savePurchaseDrafts();

    expect(api.importPurchaseInvoice).toHaveBeenCalledWith(jasmine.objectContaining({
      accessKey: preview.accessKey,
      items: jasmine.arrayContaining([
        jasmine.objectContaining({ name: 'Primeiro', quantityReceived: 1, forceCreateNew: false }),
        jasmine.objectContaining({ name: 'Segundo', quantityReceived: 1 }),
      ]),
    }));
    expect(component.purchaseDrafts().map(draft => draft.saveStatus)).toEqual(['saved', 'saved']);
    expect(component.purchasePendingCount()).toBe(0);
  });
});
