import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', loadComponent: () => import('./pages/home/home').then((m) => m.HomePage) },
  {
    path: 'world/:seed',
    loadComponent: () => import('./pages/world/world').then((m) => m.WorldPage),
  },
  {
    path: 'world/:seed/place/:id',
    loadComponent: () => import('./pages/place/place').then((m) => m.PlacePage),
  },
  {
    path: 'world/:seed/realm/:id',
    loadComponent: () => import('./pages/realm/realm').then((m) => m.RealmPage),
  },
  {
    path: 'world/:seed/people/:id',
    loadComponent: () => import('./pages/people/people').then((m) => m.PeoplePage),
  },
  { path: '**', redirectTo: '' },
];
