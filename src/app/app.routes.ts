import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', loadComponent: () => import('./pages/home/home').then((m) => m.HomePage) },
  {
    path: 'world/:seed',
    loadComponent: () => import('./pages/world/world').then((m) => m.WorldPage),
  },
  { path: '**', redirectTo: '' },
];
