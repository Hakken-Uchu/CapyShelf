# CapyShelf 🦫📚

Devine le jeu de société culte derrière la boîte pixelisée ! La vraie boîte
officielle se dépixelise indice après indice (un indice toutes les 12 s,
60 s par manche). 1 000 jeux parmi les plus connus au monde (classés par
nombre de notes BoardGameGeek), trois niveaux : Facile (150), Moyen (400),
Expert (1 000). Mode solo + rooms multijoueur à code, comme CapyBaraoke.

Points : 1 000 dès le 1er indice, puis 800 / 600 / 400 / 250, avec un petit
malus de rapidité dans chaque palier et −50 par mauvaise réponse. Réponses
tolérantes aux fautes, accents et alias (Pandémie, Les Aventuriers du Rail…).

## Lancer en local

```bash
npm install
npm run dev
```

Le mode solo marche sans aucune configuration.

## Multijoueur (Supabase)

CapyShelf réutilise **le même projet Supabase et les mêmes tables que
CapyBaraoke** (`rooms`, `players`, `answers`, structure identique) : aucun
SQL à lancer. Les rooms CapyShelf sont isolées par un code commençant par
« S » et `category = 'capyshelf'`. `schema.sql` (tables `shelf_*`) reste
fourni si tu veux un jour des tables dédiées ; il faudrait alors remettre
les noms `shelf_*` dans `src/main.js`.

Sur Vercel (projet `capyshelf`), `VITE_SUPABASE_URL` et
`VITE_SUPABASE_ANON_KEY` sont déjà définies (mêmes valeurs que CapyBaraoke).

## Déployer sur Vercel

Le site est déployé sur le projet Vercel `capyshelf`
(https://capyshelf.vercel.app), lié au dépôt GitHub
`Hakken-Uchu/CapyShelf` : chaque push sur `main` redéploie.

Les 1 000 images de `public/covers/` (~34 Mo, binaires) ne sont pas
versionnées dans Git. Au build, `scripts/fetch-covers.mjs` les télécharge
automatiquement depuis le site déployé (seules les manquantes) ; en local,
lance `npm run fetch-covers` une fois avant `npm run dev`.

## PWA

CapyShelf est installable en appli (manifest `public/manifest.webmanifest`,
icônes `public/icons/`, bouton « Installer l'app » toujours visible).
Le service worker (`public/sw.js`) est en network-first : jamais de version
périmée quand le réseau répond, et les covers ne sont pas mises en cache.

Le framework Vite est déclaré dans `vercel.json` (build `npm run build`,
sortie `dist`) pour qu'un push GitHub ne déploie jamais le site en statique
brut sans les covers.

## Notes

- Les 1 000 images de boîtes vivent dans `public/covers/` (~34 Mo au total),
  mais le navigateur ne charge que la boîte de la manche en cours.
- L'hôte doit rester dans la partie : c'est son navigateur qui fait avancer
  les manches. Points calculés côté client : parfait entre potes, pas
  anti-triche.
- Accès anonyme par code de room (RLS permissive, voir `schema.sql`) :
  aucune donnée sensible dans ces tables.
