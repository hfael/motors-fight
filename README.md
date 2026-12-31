# Motors Fight

Jeu de course 2D vu de dessus, avec personnalisation de la voiture. TypeScript, Vite et Phaser 3.

```
npm install
npm run dev      # jeu en local
npm test         # tests
npm run build    # vérification des types et version finale
```

## Organisation

- `src/core` : règles du jeu sans Phaser, testables seules. `types.ts` contient les types partagés.
- `src/scenes` : écrans (menu, garage, course).
- `src/ui` : éléments d'interface réutilisables.
- `public/voix` : phrases enregistrées du commentateur, écrites dans `src/core/phrases.ts`. `outils/voix.mjs` enregistre celles qui manquent avec ElevenLabs, avec une clé qui reste hors du dépôt.

## Téléphone

Le même lien se joue sur téléphone : `src/ui/touch.ts` ajoute le volant et les pédales, `src/three/quality.ts` allège l'image.

`android/` contient l'application pour le Play Store : le jeu compilé, dans une vue web plein écran qui marche sans connexion. GitHub la compile et l'essaie sur un téléphone simulé (workflow « Application Android »).

Une branche par tâche, puis une pull request vers `main`.
