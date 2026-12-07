# GEMI — Catalogue des événements comptables et logistiques

**Statut :** proposition technique corrigée à partir du résumé public de l'instruction 75300  
**Version :** 0.2  
**Date :** 2026-10-26

## 1. Finalité

Le catalogue fournit un vocabulaire unique au moteur GEMI. Les documents peuvent être nombreux et liés, mais une opération réelle ne produit qu'un seul événement métier principal et, si nécessaire, des écritures corrélées atomiques.

Un événement doit être :

- immuable après validation;
- daté et attribué à un utilisateur;
- lié à son document source et à la version de règle appliquée;
- protégé contre le rejeu;
- accompagné des états avant/après;
- inscrit dans C13 uniquement lorsqu'il entre dans le périmètre validé des entrées/sorties comptables externes.

## 2. Enveloppe commune

| Champ | Règle |
|---|---|
| EventId | Identifiant global unique |
| EventType | Code du présent catalogue |
| OccurredAt | Date/heure effective de l'opération |
| RecordedAt | Date/heure d'enregistrement système |
| DocumentId | Document principal responsable de l'effet |
| RelatedDocumentIds | Documents justificatifs sans nouvel effet |
| RuleVersionId | Version approuvée de la règle utilisée |
| IdempotencyKey | Unique dans la portée de la commande |
| CorrelationId | Regroupe les étapes d'une même opération |
| CausationId | Événement ou commande ayant causé celui-ci |
| ActorUserId | Utilisateur exécutant |
| AuthorizationRef | Décision/approbation autorisant l'effet |
| BeforeState | Valeurs contrôlées avant l'effet |
| AfterState | Valeurs contrôlées après l'effet |
| ReversalOfEventId | Événement inversé, le cas échéant |
| Reason | Motif obligatoire pour correction/régularisation |

## 3. Catalogue

| Code | Libellé | Source habituelle | Stock quantitatif | Patrimoine | Détention | Localisation | État technique | C13 |
|---|---|---|---|---|---|---|---|---|
| `RECEPTION_CONSUMABLE` | Réception de consommable | Pièce à valider (`REF-03`) | Entrée | Sans objet | Magasin | Destination | Aucun | À valider |
| `EXTERNAL_ENTRY_ASSET` | Entrée externe d'équipement | C11 | Sans objet | Création/reprise comptable | Magasin initial | Destination | État initial | Oui |
| `EXTERNAL_EXIT_ASSET` | Sortie externe d'équipement | C11 | Sans objet | Sortie du périmètre | Clôture interne | Destination externe | État de remise | Oui |
| `DISTRIBUTION_ASSET` | Distribution interne d'équipement | C12 | Aucun | Maintien | Nouveau détenteur | Destination | Aucun | Non |
| `ISSUE_CONSUMABLE` | Sortie de consommable | Pièce à valider (`REF-03`) | Sortie | Sans objet | Bénéficiaire si suivi | Hors stock/distribué | Aucun | À valider |
| `RETURN_ASSET` | Réintégration interne d'équipement | C12 | Aucun | Maintien | Magasin/nouveau détenteur | Destination | Constat possible | Non |
| `RETURN_CONSUMABLE` | Retour réintégré | Pièce à valider (`REF-03`) | Entrée | Sans objet | Magasin | Destination | Qualité conforme | À valider |
| `TRANSFER_DISPATCHED` | Expédition d'un mouvement | EC10/EC10U à valider | À valider | À valider | Selon règle | Transit | Aucun | À valider |
| `TRANSFER_RECEIVED` | Réception d'un mouvement | EC10/EC10U à valider | À valider | À valider | Destination | Destination | Aucun | À valider |
| `TRANSFER_ATOMIC` | Mouvement simultané | EC10/EC10U à valider | À valider | À valider | Destination | Destination | Aucun | À valider |
| `REPAIR_SENT` | Dépôt en réparation | C7 | Aucun | Maintien | Conservée ou atelier | Atelier/transit | En réparation | Non par défaut |
| `REPAIR_RECEIVED` | Retour de réparation | C7, C8 lié à valider | Aucun | Maintien | Détenteur autorisé | Destination | Résultat constaté | Non par défaut |
| `WORK_ORDER_RECORDED` | Ordre de travail | C8 | Aucun démontré | Aucun démontré | Aucun démontré | Aucun démontré | À valider | Non par défaut |
| `INCIDENT_RECORDED` | Incident enregistré | C5/U5 | Aucun | Maintien | Conservée | Non localisé possible | Constat possible | Non par défaut |
| `ADJUSTMENT_POSITIVE` | Régularisation positive | C5/décision | Entrée si consommable | Création seulement si autorisée | Affectation | Destination | Constat | Oui |
| `ADJUSTMENT_NEGATIVE` | Régularisation négative | C5/décision | Sortie si consommable | Sortie seulement si autorisée | Clôture | Dernière connue | Constat | Oui |
| `AUTHORIZED_DISPOSAL` | Réforme/sortie autorisée | Décision + dossier | Sortie si applicable | Sortie du périmètre | Clôture | Destination finale | État final | Oui |
| `CUSTODY_CHANGED` | Mutation de responsable | C12/U1/acte autorisé | Aucun | Maintien | Nouveau responsable | Inchangée ou déclarée | Aucun | Non |
| `LOCATION_CORRECTED` | Correction justifiée de lieu | C1/C5/rectification | Aucun | Maintien | Inchangée | Lieu corrigé | Aucun | Non, sauf effet comptable externe |
| `MOVEMENT_REVERSED` | Mouvement inverse | Rectification | Effet opposé contrôlé | Selon original | Selon original | Selon original | Selon original | Oui |

## 4. Unicité de l'effet entre documents liés

| Situation | Document principal porteur de l'effet | Documents liés sans effet supplémentaire | Événement attendu |
|---|---|---|---|
| Entrée/sortie externe de non-consommable | C11 exécuté | Facture et pièces de remise/réception | `EXTERNAL_ENTRY_ASSET` ou `EXTERNAL_EXIT_ASSET` |
| Distribution interne | C12 exécuté | Bon de transport éventuel | `DISTRIBUTION_ASSET` |
| Réintégration interne | C12 exécuté | Constat d'état éventuel | `RETURN_ASSET` |
| Mouvement couvert par EC10/EC10U | À déterminer par `REF-05` | Documents liés | Un événement classifié, jamais un doublon |
| Dépôt/retour atelier | C7 exécuté | C8/EC10 éventuellement liés après validation | `REPAIR_SENT` ou `REPAIR_RECEIVED` |
| Écart C1 ouvrant un C5 | Décision de régularisation C5 | Résultat C1 | Un `ADJUSTMENT_*` uniquement à la décision |

## 5. Règles de projection

### C2

Consomme uniquement les événements quantitatifs exécutés portés par une pièce de consommable validée : réception, sortie, retour, transfert et ajustement. Le solde n'est jamais la source d'un événement.

### U1

Consomme les événements modifiant la détention : distribution, réintégration, transfert reçu, mutation de responsable et corrections autorisées.

### C13

Reçoit chaque événement marqué `Oui` dans le catalogue, dans la même transaction. Les valeurs `À valider` restent techniquement désactivées jusqu'à approbation de la règle correspondante. C12 n'alimente pas C13.

### Audit

Reçoit toutes les actions de workflow, tentatives refusées, changements de paramétrage et événements exécutés. L'audit ne remplace pas C13.

## 6. Invariants vérifiables

1. `EventId` est unique.
2. `(CommandType, IdempotencyKey)` est unique.
3. un document exécuté référence exactement une exécution réussie;
4. chaque événement C13 référence un événement métier existant;
5. une inversion référence un événement antérieur non déjà totalement inversé;
6. un actif sérialisé ne possède qu'une localisation courante et une détention courante compatibles;
7. la somme des quantités par magasin et transit correspond au total de l'article;
8. aucune projection ne peut créer, modifier ou supprimer un événement source;
9. une règle appliquée référence une version métier approuvée et effective à la date d'exécution;
10. deux documents justificatifs liés ne peuvent chacun produire l'effet de la même opération réelle.

