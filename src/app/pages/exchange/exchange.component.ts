import { Component, signal, inject, computed, OnInit } from '@angular/core';
import { CommonModule, CurrencyPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { PaymentService, PaymentMethodResponse } from '../../core/service/payment.service';

import { SaleService, SaleResponse, SaleItemResponse, SaleStatus } from '../../core/service/sale.service';
import {
  ExchangeService,
  ExchangeResponse,
} from '../../core/service/exchange.service';

interface ReturnItemState {
  saleItem: SaleItemResponse;
  selected: boolean;
  quantityToReturn: number;
}

interface NewItemState {
  productId: number;
  productName: string;
  price: number;
  stockQty: number;
  quantity: number;
}

interface ExchangeRecord {
  id: number;
  saleId: number;
  totalReturned: number;
  totalNewItems: number;
  difference: number;
  message: string;
  observation?: string;
  doneAt: string;
}

@Component({
  selector: 'app-exchange',
  standalone: true,
  imports: [CommonModule, FormsModule, MatIconModule, CurrencyPipe],
  templateUrl: './exchange.component.html',
  styleUrls: ['./exchange.component.scss'],
})
export class ExchangeComponent implements OnInit {
  private saleService  = inject(SaleService);
  private exchangeService = inject(ExchangeService);
  private snackBar = inject(MatSnackBar);
  private paymentService = inject(PaymentService);

  step = signal<1 | 2 | 3>(1);

  saleIdInput   = signal('');
  loadingSale   = signal(false);
  sale          = signal<SaleResponse | null>(null);
  saleError     = signal('');

  returnItems = signal<ReturnItemState[]>([]);

  productSearchTerm = signal('');
  productResults    = signal<NewItemState[]>([]);
  searchingProducts = signal(false);
  newItems          = signal<NewItemState[]>([]);

  reason            = signal('');
  paymentMethodCode = signal('DINHEIRO');
  submitting        = signal(false);

  paymentMethods = signal<PaymentMethodResponse[]>([]);
  loadingPaymentMethods = signal(false);
  paymentMethodsError = signal('');

  history = signal<ExchangeRecord[]>([]);
  private nextHistoryId = 1;

  stats = signal({ total: 0, totalReturned: 0, totalNewItems: 0, totalDiff: 0 });

  isPending = computed(() => this.sale()?.saleStatus === SaleStatus.PENDING);

  /** Crédito da devolução, com o desconto da venda rateado (mesma conta do backend). */
  totalReturned = computed(() => {
    const sale = this.sale();
    if (!sale) return 0;

    const factor = sale.subtotal ? sale.total / sale.subtotal : 1;
    const net = (gross: number) => this.round2(gross * factor);

    const before = sale.items.reduce((s, i) => s + i.productPrice * i.returnedQuantity, 0);
    const now = this.returnItems()
      .filter(r => r.selected)
      .reduce((s, r) => s + r.saleItem.productPrice * r.quantityToReturn, 0);

    return this.round2(net(before + now) - net(before));
  });

  totalNewItems = computed(() =>
    this.round2(this.newItems().reduce((sum, n) => sum + n.price * n.quantity, 0))
  );

  difference = computed(() => this.round2(this.totalNewItems() - this.totalReturned()));

  /** Parte do crédito que abate o que ainda falta pagar da venda. */
  openAbated = computed(() =>
    Math.min(Math.max(0, -this.difference()), this.sale()?.openAmount ?? 0)
  );

  selectedCount = computed(() => this.returnItems().filter(r => r.selected).length);

  canGoStep2 = computed(() =>
    this.sale() !== null && this.returnItems().some(r => r.selected)
  );

  canSubmit = computed(() =>
    this.canGoStep2() &&
    this.reason().trim().length > 0 &&
    (this.difference() <= 0 || this.isPending() || this.paymentMethodCode().length > 0)
  );

  ngOnInit() {
    this.loadPaymentMethods();
  }

  goToStep(n: 1 | 2 | 3) { this.step.set(n); }

  searchSale() {
    const id = Number(this.saleIdInput());
    if (!id) return;

    this.loadingSale.set(true);
    this.saleError.set('');
    this.sale.set(null);
    this.returnItems.set([]);

    this.saleService.getSaleById(id).subscribe({
      next: (s) => {
        if (s.saleStatus === SaleStatus.CANCELED || !s.stockMoved) {
          this.saleError.set('Troca permitida apenas em vendas com pagamento, incluindo fiado.');
          this.loadingSale.set(false);
          return;
        }

        this.sale.set(s);
        this.setDefaultPaymentMethod();
        this.returnItems.set(
          (s.items ?? [])
            .filter(item => !item.embroidery && item.quantity - item.returnedQuantity > 0)
            .map((item) => ({
              saleItem: item,
              selected: false,
              quantityToReturn: item.quantity - item.returnedQuantity,
            }))
        );
        this.loadingSale.set(false);
      },
      error: (err) => {
        this.loadingSale.set(false);
        const message = err?.error?.message || 'Venda não encontrada. Verifique o número e tente novamente.';

        this.snackBar.open(message, 'Fechar', {
          duration: 5000,
          panelClass: ['error-snackbar']
        });

        this.saleError.set(message);
      }
    });
  }

  onSaleInputKeyup(e: KeyboardEvent) {
    if (e.key === 'Enter') this.searchSale();
  }

  toggleItem(idx: number) {
    const items = [...this.returnItems()];
    items[idx] = { ...items[idx], selected: !items[idx].selected };
    this.returnItems.set(items);
  }

  updateReturnQty(idx: number, val: string) {
    const row = this.returnItems()[idx];
    const disponivel = row.saleItem.quantity - row.saleItem.returnedQuantity;
    const qty = Math.max(1, Math.min(Number(val), disponivel));
    const items = [...this.returnItems()];
    items[idx] = { ...items[idx], quantityToReturn: qty };
    this.returnItems.set(items);
  }

  selectAll() {
    this.returnItems.set(this.returnItems().map(r => ({ ...r, selected: true })));
  }

  clearSelection() {
    this.returnItems.set(this.returnItems().map(r => ({ ...r, selected: false })));
  }

  searchProducts() {
    const term = this.productSearchTerm().trim();
    if (term.length < 2) return;

    this.searchingProducts.set(true);
    this.exchangeService.searchProducts(term).subscribe({
      next: (products) => {
        this.productResults.set(
          products.map(p => ({
            productId: p.id,
            productName: p.name,
            price: Number(p.price),
            stockQty: p.stockQty,
            quantity: 1,
          }))
        );
        this.searchingProducts.set(false);
      },
      error: () => this.searchingProducts.set(false)
    });
  }

  onProductSearchKeyup(e: KeyboardEvent) {
    if (e.key === 'Enter') this.searchProducts();
  }

  addNewItem(item: NewItemState) {
    if (this.newItems().some(n => n.productId === item.productId)) {
      this.snackBar.open('Produto já adicionado.', 'OK', { duration: 2000 });
      return;
    }
    this.newItems.set([...this.newItems(), { ...item, quantity: 1 }]);
    this.productResults.set([]);
    this.productSearchTerm.set('');
  }

  updateNewQty(idx: number, val: string) {
    const items = [...this.newItems()];
    const qty = Math.max(1, Math.min(Number(val), items[idx].stockQty));
    items[idx] = { ...items[idx], quantity: qty };
    this.newItems.set(items);
  }

  removeNewItem(idx: number) {
    const items = [...this.newItems()];
    items.splice(idx, 1);
    this.newItems.set(items);
  }

  confirm() {
    if (!this.canSubmit()) return;

    this.executeExchange(false);
  }

  private executeExchange(confirmRefund: boolean) {
    this.submitting.set(true);

    const returnedItems = this.returnItems()
      .filter(r => r.selected)
      .map(r => ({ saleItemId: r.saleItem.id, quantity: r.quantityToReturn }));

    const newItems = this.newItems().map(n => ({
      productId: n.productId,
      quantity: n.quantity,
    }));

    this.exchangeService.processExchange({
      saleId: this.sale()!.id,
      returnedItems,
      newItems,
      paymentMethodCode: this.paymentMethodCode() || null,
      reason: this.reason(),
      confirmRefund: confirmRefund,
    }).subscribe({
      next: (res: ExchangeResponse) => {
        this.snackBar.open(res.message, 'OK', { duration: 5000 });
        this.addToHistory(res);
        this.updateStats(res);
        this.reset();
        this.submitting.set(false);
      },
      error: (err: any) => {
        this.submitting.set(false);

        if (err.status === 409 && !confirmRefund) {
          const msg = err?.error?.message || 'A loja deve reembolsar o cliente. Deseja confirmar esta operação?';

          if (window.confirm(msg)) {
            this.executeExchange(true);
          }
          return;
        }

        const errorMessage = err?.error?.message || 'Erro ao processar troca.';
        this.snackBar.open(errorMessage, 'Fechar', {
          duration: 5000,
          panelClass: ['error-snackbar']
        });
      }
    });
  }

  private addToHistory(res: ExchangeResponse) {
    const record: ExchangeRecord = {
      id: this.nextHistoryId++,
      saleId: res.originalSaleId,
      totalReturned: res.totalReturned,
      totalNewItems: res.totalNewItems,
      difference: res.difference,
      message: res.message,
      observation: res.observation,
      doneAt: new Date().toISOString(),
    };
    this.history.set([record, ...this.history()]);
  }

  private updateStats(res: ExchangeResponse) {
    const s = this.stats();
    this.stats.set({
      total: s.total + 1,
      totalReturned: this.round2(s.totalReturned + res.totalReturned),
      totalNewItems: this.round2(s.totalNewItems + res.totalNewItems),
      totalDiff: this.round2(s.totalDiff + res.difference),
    });
  }

  reset() {
    this.saleIdInput.set('');
    this.sale.set(null);
    this.returnItems.set([]);
    this.newItems.set([]);
    this.productResults.set([]);
    this.productSearchTerm.set('');
    this.reason.set('');
    this.saleError.set('');
    this.step.set(1);
  }

  formatDate(d: string): string {
    if (!d) return '---';
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
    }).format(new Date(d));
  }

  diffLabel(): string {
    const d = this.difference();
    if (d > 0) return 'Cliente paga';
    if (d < 0) return 'Crédito do cliente';
    return 'Troca equivalente';
  }

  diffClass(): string {
    const d = this.difference();
    if (d > 0) return 'diff-positive';
    if (d < 0) return 'diff-negative';
    return 'diff-neutral';
  }

  historyDiffClass(diff: number): string {
    if (diff > 0) return 'diff-positive';
    if (diff < 0) return 'diff-negative';
    return 'diff-neutral';
  }

  /** Venda pendente começa em "somar ao valor em aberto"; as demais, em dinheiro. */
  private setDefaultPaymentMethod() {
    if (this.isPending()) {
      this.paymentMethodCode.set('');
      return;
    }
    const methods = this.paymentMethods();
    const dinheiro = methods.find(m => m.code === 'DINHEIRO');
    this.paymentMethodCode.set(dinheiro?.code ?? methods[0]?.code ?? 'DINHEIRO');
  }

  private loadPaymentMethods() {
    this.loadingPaymentMethods.set(true);
    this.paymentMethodsError.set('');

    this.paymentService.listActiveMethods().subscribe({
      next: (methods) => {
        this.paymentMethods.set(methods);
        this.setDefaultPaymentMethod();
        this.loadingPaymentMethods.set(false);
      },
      error: () => {
        this.paymentMethodsError.set('Não foi possível carregar os métodos de pagamento.');
        this.loadingPaymentMethods.set(false);
      }
    });
  }

  retryLoadPaymentMethods() {
    this.loadPaymentMethods();
  }

  private round2(value: number): number {
    return Math.round(value * 100) / 100;
  }
}