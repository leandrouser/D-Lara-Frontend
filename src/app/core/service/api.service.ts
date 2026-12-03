import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { environment } from '../../../environments/environments';

@Injectable({
  providedIn: 'root'
})
export class ApiService {
  private apiUrl = environment.apiUrl;

  private http = inject(HttpClient);

  constructor() {}

  get<T>(endpoint: string, params?: any) {
    return this.http.get<T>(`${this.apiUrl}/${endpoint}`, { params });
  }

  post<T>(endpoint: string, body: any) {
    return this.http.post<T>(`${this.apiUrl}/${endpoint}`, body);
  }

  getBlob(endpoint: string) {
    return this.http.get(`${this.apiUrl}/${endpoint}`, {
      observe: 'response',
      responseType: 'blob'
    });
  }

  put<T>(endpoint: string, body: any) {
    return this.http.put<T>(`${this.apiUrl}/${endpoint}`, body);
  }

  delete<T>(endpoint: string) {
    return this.http.delete<T>(`${this.apiUrl}/${endpoint}`);
  }

  getfindByStockQtyLessThan() {
    return this.get<any[]>('products/low-stock');
  }
}
