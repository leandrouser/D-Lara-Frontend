import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { catchError, map, Observable, of } from 'rxjs';
import { environment } from '../../../environments/environments';

export enum CategoryEnum {
  CAMA = 'CAMA',
  MESA = 'MESA',
  BANHO = 'BANHO',
  BORDADO = 'BORDADO',
}

export const FISCAL_UNITS = [
  { code: 'UN', label: 'Unidade' },
  { code: 'PC', label: 'Peça' },
  { code: 'PCT', label: 'Pacote' },
  { code: 'CX', label: 'Caixa' },
  { code: 'FD', label: 'Fardo' },
  { code: 'KIT', label: 'Kit' },
  { code: 'PAR', label: 'Par' },
  { code: 'DZ', label: 'Dúzia' },
  { code: 'KG', label: 'Quilograma' },
  { code: 'G', label: 'Grama' },
  { code: 'L', label: 'Litro' },
  { code: 'ML', label: 'Mililitro' },
  { code: 'M', label: 'Metro' },
  { code: 'M2', label: 'Metro quadrado' },
  { code: 'M3', label: 'Metro cúbico' },
  { code: 'RL', label: 'Rolo' }
] as const;

export interface ProductBulkRequest extends ProductRequest {
  id: number;
}

export interface ProductRequest {
  barcode: string;
  name: string;
  description: string;
  price: number;
  stockQty: number;
  categoryEnum: CategoryEnum;
  ncm: string;
  cfop: string;
  taxOrigin: number | null;
  taxUnit: string;
  taxProfileId: number | null;
}

export interface ProductResponse {
  id: number;
  name: string;
  description: string;
  price: number;
  barcode: string;
  categoryEnum: CategoryEnum;
  stockQty: number;
  ncm: string | null;
  cfop: string | null;
  taxOrigin: number | null;
  taxUnit: string | null;
  taxProfileId: number | null;
}

export interface PurchaseInvoicePreviewItem {
  description: string;
  ncm: string | null;
  commercialUnit: string;
  commercialQuantity: number;
  tributaryUnit: string | null;
  taxOrigin: number | null;
  existingProducts: PurchaseProductMatch[];
}

export interface PurchaseProductMatch {
  id: number;
  name: string;
  description: string | null;
  price: number;
  stockQty: number;
  categoryEnum: CategoryEnum | null;
  ncm: string | null;
  cfop: string | null;
  taxOrigin: number | null;
  taxUnit: string | null;
  taxProfileId: number | null;
}

export interface PurchaseInvoiceImportItem {
  existingProductId: number | null;
  forceCreateNew: boolean;
  sourceName: string;
  sourceNcm: string | null;
  sourceUnit: string;
  name: string;
  description: string;
  price: number;
  categoryEnum: CategoryEnum;
  ncm: string;
  cfop: string;
  taxOrigin: number | null;
  taxUnit: string;
  taxProfileId: number | null;
  quantityReceived: number;
}

export interface PurchaseInvoiceImportRequest {
  accessKey: string;
  items: PurchaseInvoiceImportItem[];
}

export interface PurchaseInvoicePreview {
  accessKey: string;
  invoiceNumber: string | null;
  series: string | null;
  issuedAt: string | null;
  supplierName: string | null;
  items: PurchaseInvoicePreviewItem[];
}

export interface SpringPage<T> {
  content: T[];
  pageable: {
    pageNumber: number;
    pageSize: number;
    sort: any;
    offset: number;
    unpaged: boolean;
    paged: boolean;
  };
  last: boolean;
  totalPages: number;
  totalElements: number;
  first: boolean;
  size: number;
  number: number;
  sort: any;
  numberOfElements: number;
  empty: boolean;
}

export interface Page<T> {
  content: T[];
  totalElements: number;
  totalPages: number;
  size: number;
  number: number;
  first: boolean;
  last: boolean;
}

@Injectable({
  providedIn: 'root'
})
export class ProductService {
  private http = inject(HttpClient);
  private apiUrl = `${environment.apiUrl}/products`;

  create(data: ProductRequest): Observable<ProductResponse> {
    return this.http.post<ProductResponse>(this.apiUrl, data);
  }

  previewPurchaseXml(file: File): Observable<PurchaseInvoicePreview> {
    const formData = new FormData();
    formData.append('file', file, file.name);
    return this.http.post<PurchaseInvoicePreview>(
      `${this.apiUrl}/purchase-xml/preview`,
      formData
    );
  }

  importPurchaseInvoice(request: PurchaseInvoiceImportRequest): Observable<ProductResponse[]> {
    return this.http.post<ProductResponse[]>(`${this.apiUrl}/purchase-xml/import`, request);
  }

  update(id: number, data: ProductRequest): Observable<ProductResponse> {
    return this.http.put<ProductResponse>(`${this.apiUrl}/${id}`, data);
  }

  updateBulk(products: ProductBulkRequest[]): Observable<ProductResponse[]> {
  return this.http.put<ProductResponse[]>(`${this.apiUrl}/bulk-update`, products);
  }

  findById(id: number): Observable<ProductResponse> {
    return this.http.get<ProductResponse>(`${this.apiUrl}/${id}`);
  }

  findAll(): Observable<ProductResponse[]> {
    return this.http.get<ProductResponse[]>(this.apiUrl);
  }

  searchPaged(
    term: string,
    page: number = 0,
    size: number = 10,
    category: string = ''
  ): Observable<Page<ProductResponse>> {

    const searchValue = term.trim() !== ''
      ? term.trim()
      : (category && category !== 'all' ? category.trim() : '');

    let params = new HttpParams()
      .set('page', page.toString())
      .set('size', size.toString());

    if (searchValue !== '') {
      params = params.set('search', searchValue);
    }

    return this.http.get<SpringPage<ProductResponse>>(`${this.apiUrl}/search`, { params })
      .pipe(
        map(springPage => ({
          content: springPage.content,
          totalElements: springPage.totalElements,
          totalPages: springPage.totalPages,
          size: springPage.size,
          number: springPage.number,
          first: springPage.first,
          last: springPage.last
        }))
      );
  }

  searchProducts(search: string = ''): Observable<ProductResponse[]> {
    let params = new HttpParams().set('size', '50');

    if (search.trim()) {
      params = params.set('search', search.trim());
    }

    return this.http.get<Page<ProductResponse>>(`${this.apiUrl}/search`, { params })
      .pipe(
        map(page => page.content),
        catchError(() => of([]))
      );
  }

  getLowStockCount(): Observable<number> {
    return this.http.get<number>(`${this.apiUrl}/low-stock/count`);
  }

  getLowStockProducts(): Observable<ProductResponse[]> {
    return this.http.get<ProductResponse[]>(`${this.apiUrl}/low-stock`);
  }

  delete(id: number): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/${id}`);
  }

  getTopSellingProducts(): Observable<ProductResponse[]> {
    return this.http.get<ProductResponse[]>(`${this.apiUrl}/top-selling`);
  }

  checkBarcodeExists(barcode: string): Observable<boolean> {
    return this.http.get<SpringPage<ProductResponse>>(`${this.apiUrl}/search`, {
      params: new HttpParams().set('search', barcode.trim()).set('size', '5')
    }).pipe(
      map(page => page.content.some(p => p.barcode === barcode.trim())),
      catchError(() => of(false))
    );
  }

  getNextProductId(): Observable<number> {
    return this.http.get<number>(`${this.apiUrl}/next-id`).pipe(
      catchError(() => of(null as any))
    );
  }

  searchPdv(search: string, page: number, size: number): Observable<Page<ProductResponse>> {
    const params = new HttpParams()
      .set('search', search)
      .set('page', page)
      .set('size', size);
    return this.http.get<Page<ProductResponse>>(`${this.apiUrl}/pdv-search`, { params });
  }
}
