import { Component, signal, OnInit, inject, ViewChild } from '@angular/core';
import { RouterOutlet, Router, NavigationEnd } from '@angular/router';
import { CommonModule } from '@angular/common';
import { Sidebar } from './core/sidebar/sidebar';
import { filter } from 'rxjs/operators';
import { MatIcon } from "@angular/material/icon";

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, RouterOutlet, Sidebar, MatIcon],
  templateUrl: './app.html',
  styleUrls: ['./app.scss']
})
export class App implements OnInit {

  private router = inject(Router);

  @ViewChild('sidebar') sidebar!: Sidebar;

  sidebarCollapsed = signal(false);
  sidebarOpen = signal(false);
  isLoginPage = signal(true);
  isDarkMode = signal(localStorage.getItem('dlara-theme') === 'dark');
  themePalette = signal(localStorage.getItem('dlara-palette') || 'dlara');

  constructor() {
    this.applyTheme(this.isDarkMode());
    this.applyPalette(this.themePalette());
  }

  toggleTheme() {
    const dark = !this.isDarkMode();
    this.isDarkMode.set(dark);
    localStorage.setItem('dlara-theme', dark ? 'dark' : 'light');
    this.applyTheme(dark);
  }

  setThemePalette(palette: string) {
    const selectedPalette = palette === 'classic' ? 'classic' : 'dlara';
    this.themePalette.set(selectedPalette);
    localStorage.setItem('dlara-palette', selectedPalette);
    this.applyPalette(selectedPalette);
  }

  private applyTheme(dark: boolean) {
    document.documentElement.classList.toggle('dark-theme', dark);
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  }

  private applyPalette(palette: string) {
    document.documentElement.dataset['themePalette'] = palette;
  }

ngOnInit() {
  // Verifica a URL atual imediatamente (para o carregamento inicial)
  const currentUrl = this.router.url;
  this.isLoginPage.set(currentUrl.includes('/login'));

  // Continua escutando mudanças de rota
  this.router.events.pipe(
    filter(event => event instanceof NavigationEnd)
  ).subscribe((event: any) => {
    const isLogin = event.urlAfterRedirects.includes('/login');
    this.isLoginPage.set(isLogin);
  });
}

  toggleMobileSidebar() {
    if (this.sidebar) {
      this.sidebar.toggleMobile();
    }
  }

  onSidebarCollapsedChange(collapsed: boolean) {
    this.sidebarCollapsed.set(collapsed);
  }

  onSidebarOpenChange(open: boolean) {
    this.sidebarOpen.set(open);
  }
}
