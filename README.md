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

Une branche par tâche, puis une pull request vers `main`.
