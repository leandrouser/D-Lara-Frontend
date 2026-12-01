import { Component, ElementRef, OnDestroy, output, signal, viewChild } from '@angular/core';

type Decoder = () => Promise<string | null>;

@Component({
  selector: 'app-barcode-scanner',
  standalone: true,
  template: `
    <dialog #dialog (click)="onDialogClick($event)" (close)="stop()" aria-labelledby="scan-title">
      <header>
        <div>
          <h2 id="scan-title">Escanear produto</h2>
          <p>Posicione o código de barras dentro da faixa.</p>
        </div>
        <button type="button" class="close" (click)="close()" aria-label="Fechar">✕</button>
      </header>
      <div class="viewport">
        <video #video playsinline muted></video>
        <div class="guide" aria-hidden="true"><span></span></div>
        @if (status() === 'starting') { <div class="overlay">Abrindo a câmera…</div> }
        @if (status() === 'error') { <div class="overlay">{{ message() }}</div> }
      </div>
      <footer>
        <span class="hint">A câmera precisa de HTTPS e permissão do navegador.</span>
        @if (torchSupported()) {
          <button type="button" class="button" (click)="toggleTorch()">
            {{ torchOn() ? 'Desligar lanterna' : 'Ligar lanterna' }}
          </button>
        }
        <button type="button" class="button" (click)="close()">Cancelar</button>
      </footer>
    </dialog>
  `,
  styles: [`
    dialog { width: min(560px, calc(100vw - 24px)); padding: 0; border: 1px solid #d1d5db; border-radius: 14px; background: #fff; color: #111827; box-shadow: 0 20px 50px #0004; }
    dialog::backdrop { background: #0009; }
    header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 16px 18px 12px; }
    h2 { margin: 0 0 3px; font-size: 16px; } p { margin: 0; color: #6b7280; font-size: 13px; }
    .close { border: 0; background: none; color: #6b7280; font-size: 18px; cursor: pointer; }
    .viewport { position: relative; width: 100%; max-height: 62vh; aspect-ratio: 4 / 3; overflow: hidden; background: #000; }
    video { width: 100%; height: 100%; object-fit: cover; }
    .guide { position: absolute; inset: 0; display: grid; place-items: center; pointer-events: none; }
    .guide span { width: 88%; height: 28%; border: 2px solid #ffffffe6; border-radius: 10px; box-shadow: 0 0 0 999px #0006; }
    .overlay { position: absolute; inset: 0; display: grid; place-items: center; padding: 20px; background: #000b; color: #fff; text-align: center; }
    footer { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; padding: 12px 18px 16px; }
    .hint { flex: 1 1 100%; color: #6b7280; font-size: 12px; }
    .button { min-height: 38px; padding: 0 14px; border: 1px solid #d1d5db; border-radius: 8px; background: #fff; color: #111827; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
  `]
})
export class BarcodeScanner implements OnDestroy {
  readonly scanned = output<string>();
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly video = viewChild.required<ElementRef<HTMLVideoElement>>('video');
  readonly status = signal<'idle' | 'starting' | 'scanning' | 'error'>('idle');
  readonly message = signal('');
  readonly torchSupported = signal(false);
  readonly torchOn = signal(false);
  private stream: MediaStream | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private decode: Decoder | null = null;

  async open(): Promise<void> {
    const dialog = this.dialog().nativeElement;
    if (dialog.open) return;
    dialog.showModal();
    await this.start();
  }

  onDialogClick(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement) this.close();
  }

  close(): void {
    this.stop();
    if (this.dialog().nativeElement.open) this.dialog().nativeElement.close();
  }

  stop(): void {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.stream?.getTracks().forEach(track => track.stop());
    this.stream = null;
    this.video().nativeElement.srcObject = null;
    this.torchOn.set(false);
    this.status.set('idle');
  }

  ngOnDestroy(): void { this.stop(); }

  async toggleTorch(): Promise<void> {
    const track = this.stream?.getVideoTracks()[0];
    if (!track) return;
    const next = !this.torchOn();
    try {
      await track.applyConstraints({ advanced: [{ torch: next } as any] });
      this.torchOn.set(next);
    } catch { /* lanterna indisponível neste aparelho */ }
  }

  private async start(): Promise<void> {
    this.status.set('starting');
    this.message.set('');
    if (!navigator.mediaDevices?.getUserMedia) {
      this.fail('A câmera requer HTTPS e um navegador compatível.');
      return;
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }
      });
    } catch (error: any) {
      this.fail(error?.name === 'NotAllowedError'
        ? 'Permissão da câmera negada. Libere o acesso nas configurações do navegador.'
        : 'Não foi possível abrir a câmera deste aparelho.');
      return;
    }
    if (!this.dialog().nativeElement.open) { this.stop(); return; }
    const video = this.video().nativeElement;
    video.srcObject = this.stream;
    await video.play().catch(() => undefined);
    const capabilities: any = this.stream.getVideoTracks()[0]?.getCapabilities?.() ?? {};
    this.torchSupported.set(!!capabilities.torch);
    try {
      this.decode = await this.createDecoder(video);
    } catch {
      this.fail('Não foi possível iniciar o leitor de código de barras.');
      return;
    }
    if (!this.dialog().nativeElement.open) { this.stop(); return; }
    this.status.set('scanning');
    this.running = true;
    void this.loop();
  }

  private async createDecoder(video: HTMLVideoElement): Promise<Decoder> {
    const formats = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'codabar'];
    const Native = (window as any).BarcodeDetector;
    if (Native) {
      try {
        const supported: string[] = await Native.getSupportedFormats();
        const accepted = formats.filter(format => supported.includes(format));
        if (accepted.length) {
          const detector = new Native({ formats: accepted });
          return async () => (await detector.detect(video))[0]?.rawValue ?? null;
        }
      } catch { /* fallback ZXing */ }
    }
    const { BarcodeFormat, BinaryBitmap, DecodeHintType, HTMLCanvasElementLuminanceSource, HybridBinarizer, MultiFormatReader } = await import('@zxing/library');
    const reader = new MultiFormatReader();
    const accepted = [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E,
      BarcodeFormat.CODE_128, BarcodeFormat.CODE_39, BarcodeFormat.ITF, BarcodeFormat.CODABAR];
    const hints = new Map<any, any>([[DecodeHintType.POSSIBLE_FORMATS, accepted], [DecodeHintType.TRY_HARDER, true]]);
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    return async () => {
      if (!video.videoWidth || !video.videoHeight) return null;
      const scale = Math.min(1, 1280 / video.videoWidth);
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      try {
        return reader.decode(new BinaryBitmap(new HybridBinarizer(new HTMLCanvasElementLuminanceSource(canvas))), hints).getText();
      } catch { return null; }
    };
  }

  private loop = async (): Promise<void> => {
    if (!this.running || !this.decode) return;
    try {
      const code = (await this.decode())?.trim();
      if (code) {
        navigator.vibrate?.(60);
        this.scanned.emit(code);
        this.close();
        return;
      }
    } catch { /* tenta o próximo quadro */ }
    this.timer = setTimeout(() => void this.loop(), 120);
  };

  private fail(message: string): void {
    this.message.set(message);
    this.status.set('error');
  }
}
