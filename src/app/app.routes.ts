import { inject } from '@angular/core';
import { ResolveFn, Routes } from '@angular/router';
import { World } from './engine/world';
import { WorldStore } from './world-store';

/** Every world route waits for its world, generated in a worker while an overlay shows progress. */
const world: ResolveFn<World> = (route) => inject(WorldStore).load(route.paramMap.get('seed') ?? '');

export const routes: Routes = [
  { path: '', loadComponent: () => import('./pages/home/home').then((m) => m.HomePage) },
  {
    path: 'world/:seed',
    resolve: { world },
    loadComponent: () => import('./pages/world/world').then((m) => m.WorldPage),
  },
  {
    path: 'world/:seed/place/:id',
    resolve: { world },
    loadComponent: () => import('./pages/place/place').then((m) => m.PlacePage),
  },
  {
    path: 'world/:seed/realm/:id',
    resolve: { world },
    loadComponent: () => import('./pages/realm/realm').then((m) => m.RealmPage),
  },
  {
    path: 'world/:seed/people/:id',
    resolve: { world },
    loadComponent: () => import('./pages/people/people').then((m) => m.PeoplePage),
  },
  { path: '**', redirectTo: '' },
];
