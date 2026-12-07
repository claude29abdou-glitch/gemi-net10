# ADR-001 — Séparer document, opération et registre

**Statut :** accepté pour le socle  
**Date :** 2026-10-26

## Contexte

Un formulaire officiel, une opération physique et son inscription dans un registre ne sont pas la même chose. Plusieurs documents peuvent justifier une seule opération et un document peut ne produire aucun effet tant qu'il n'est pas exécuté.

La référence examinée confirme notamment :

- C11 justifie des mouvements externes de matériel non consommable et alimente C1/C13;
- C12 justifie des mouvements internes et alimente C1/U1 sans C13;
- C7 justifie l'absence temporaire pendant la réparation;
- C8 est présenté comme ordre de travail;
- C13 référence les pièces des entrées/sorties de la comptabilité de l'unité.

## Décision

Le système utilise quatre concepts indépendants :

1. `AccountingDocument` : formulaire, numéro, workflow et signatures;
2. `AccountingMovement` : opération réelle exécutée une seule fois;
3. `RegisterImpact` : registres C1, C2, U1 et C13 réellement affectés;
4. `ExecutedCommand` : preuve d'idempotence empêchant le rejeu.

Une règle de domaine transforme un document approuvé et un état courant en un résultat explicite. Le cas d'utilisation persiste l'équipement, le mouvement, les écritures de registre et la preuve d'exécution dans une transaction SQLite unique.

## Conséquences

- l'interface WPF ne calcule aucun effet comptable;
- un document lié ne peut pas produire une seconde fois le même mouvement;
- C12 peut modifier la détention sans créer C13;
- une évolution réglementaire modifie le rattachement et la version de règle sans effacer l'historique;
- les règles incomplètes C8 et EC10 restent désactivées plutôt que simulées;
- chaque mouvement conserve la version de règle appliquée.

