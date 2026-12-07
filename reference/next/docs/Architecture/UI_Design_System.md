# Système d'interface GEMI

## Objectif

L'interface WPF repose sur un dictionnaire de ressources unique afin de conserver une apparence moderne et cohérente sans mélanger la logique métier avec la présentation.

## Principes appliqués

- Palette sémantique : fond, surface, primaire, accent, succès, avertissement et danger.
- Cartes à faible contraste pour hiérarchiser les informations sans surcharge visuelle.
- Navigation latérale persistante sur l'écran principal.
- États techniques, comptables et logistiques affichés séparément.
- Tableaux lisibles, lignes alternées et en-têtes homogènes.
- Les chiffres du tableau de bord proviennent de SQLite ; aucun indicateur métier n'est codé en dur.
- Les écrans de configuration, connexion, référentiels et inventaire utilisent les mêmes styles.

## Ressource centrale

Le fichier `src/GEMI.Desktop/Themes/DesignSystem.xaml` contient les couleurs, pinceaux et styles réutilisables. Toute nouvelle fenêtre doit employer ces ressources avant d'ajouter des styles locaux.

## Règle métier visible dans l'interface

La fenêtre des équipements est une vue de consultation de C1/U1. Elle ne propose pas de création directe : un équipement durable ne peut apparaître qu'après l'exécution d'un mouvement externe C11 validé.
