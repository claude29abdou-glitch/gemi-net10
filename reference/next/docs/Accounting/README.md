# GEMI — Référentiel des règles comptables

Ce dossier constitue la source de vérité métier préalable au développement du moteur documentaire et comptable.

## Ordre de lecture et d'approbation

1. [Matrice des règles comptables](Matrice_Regles_Comptables_GEMI.md) — effets proposés par document et invariants communs.
2. [Analyse de la référence 75300](Analyse_Reference_Instruction_75300.md) — constats, corrections et limites de la source publique fournie.
3. [Registre de validation métier](Registre_Validation_Metier.md) — décisions `VAL-01` à `VAL-12` à faire approuver.
4. [Catalogue des événements](Catalogue_Evenements_Comptables.md) — vocabulaire unique des effets exécutables et règles de corrélation.
5. [Matrice de tests](Matrice_Tests_Regles_Comptables.md) — scénarios de preuve pour le domaine, SQLite, la concurrence et les habilitations.

## Hiérarchie d'autorité

En cas de contradiction :

1. la réglementation et les décisions officielles validées prévalent;
2. la version applicable du registre de validation prévaut sur les propositions;
3. la matrice comptable traduit les décisions en règles fonctionnelles;
4. le catalogue traduit les règles en événements techniques;
5. les tests prouvent le comportement attendu;
6. l'interface utilisateur ne définit jamais une règle comptable.

## Gate ACCT-READY

Le développement d'une famille documentaire ne commence que si :

- sa fonction officielle est confirmée (`VAL-01`);
- son point d'effet et ses pièces d'autorisation sont validés;
- ses effets sur chaque dimension sont explicites;
- son événement principal figure au catalogue;
- son interaction avec les documents liés ne crée pas de double effet;
- ses règles d'annulation et de rectification sont validées;
- ses tests critiques sont acceptés.

Une famille peut être développée séparément lorsque ses propres décisions sont complètes. Les autres restent désactivées ou absentes; elles ne doivent pas être simulées par des écrans factices.

## Traçabilité attendue dans le code

Chaque règle implémentée devra référencer :

- un identifiant de décision `VAL-xx` et sa version;
- un ou plusieurs codes d'événement du catalogue;
- les identifiants des tests automatisés associés;
- la date d'effet de la règle;
- les migrations de données éventuellement requises.

