import { inject } from '@angular/core';
import { ResolveFn, Routes } from '@angular/router';
import { World } from './engine/world';
import { WorldStore } from './world-store';

/** Every world route waits for its world, generated in a worker while an overlay shows progress. */
const world: ResolveFn<World> = (route) => inject(WorldStore).load(route.paramMap.get('seed') ?? '');

/** Two worlds, made one after the other so the overlay tells of each in turn. */
const pair: ResolveFn<[World, World]> = async (route) => {
  const store = inject(WorldStore);
  const a = await store.load(route.paramMap.get('a') ?? '');
  const b = await store.load(route.paramMap.get('b') ?? '');
  return [a, b];
};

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
  {
    path: 'world/:seed/journey',
    resolve: { world },
    loadComponent: () => import('./pages/journey/journey').then((m) => m.JourneyPage),
  },
  {
    path: 'compare/:a/:b',
    resolve: { pair },
    loadComponent: () => import('./pages/compare/compare').then((m) => m.ComparePage),
  },
  { path: 'about', loadComponent: () => import('./pages/about/about').then((m) => m.AboutPage) },
  { path: '**', redirectTo: '' },
];
