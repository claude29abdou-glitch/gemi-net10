# GEMI — Matrice de tests des règles comptables

**Statut :** base de recette corrigée à partir du résumé public de l'instruction 75300  
**Version :** 0.2  
**Date :** 2026-10-26

## 1. Convention

- **U** : test unitaire du domaine;
- **I** : test d'intégration avec SQLite;
- **C** : test de concurrence/transaction;
- **A** : test d'autorisation;
- **R** : recette métier.

Chaque scénario exécutant un mouvement vérifie simultanément : document, événement métier, audit, projections C1/C2/U1 concernées, C13 uniquement lorsqu'il s'agit d'une entrée/sortie externe validée, et absence d'effet parasite.

## 2. Mouvement externe C11

| ID | Type | Scénario | Résultat attendu |
|---|---|---|---|
| C11-01 | U/I | Créer et préparer un C11 | Aucun effet sur C1 ou C13 |
| C11-02 | U/I/R | C11 sans validation du comptable remettant | Exécution refusée |
| C11-03 | U/I/R | C11 sans validation du comptable receveur | Exécution refusée |
| C11-04 | I/R | Entrée externe de 10 équipements sérialisés | Dix actifs uniques, C1 mis à jour, une opération C11 et écritures C13 cohérentes |
| C11-05 | I/R | Sortie externe d'un équipement | Sortie de l'existant, C1 et C13 mis à jour, preuve du receveur conservée |
| C11-06 | U/I | Numéro de série dupliqué à l'entrée | Rejet total, aucun actif ni mouvement |
| C11-07 | C | Rejouer le même C11 exécuté | Une seule exécution et un seul effet |
| C11-08 | I | Échec à la création du dernier actif | Transaction intégralement annulée, y compris C13 |
| C11-09 | U/I | Annuler un numéro C11 erroné puis tenter de le réutiliser | Réutilisation refusée |

## 3. Distribution et réintégration C12

| ID | Type | Scénario | Résultat attendu |
|---|---|---|---|
| C12-01 | I/R | Distribuer un équipement en stock | Détention/localisation et C1/U1 changées; patrimoine inchangé; aucune écriture C13 |
| C12-02 | U/I | Distribuer un équipement en réparation externe | Rejet sans effet |
| C12-03 | C | Deux distributions concurrentes du même équipement | Une seule réussit |
| C12-04 | U/I | Tenter de distribuer un consommable avec C12 sans règle locale validée | Rejet sans mouvement C2 |
| C12-05 | I/R | Réintégrer un équipement | Détention précédente clôturée, C1/U1 mis à jour, aucune écriture C13 |
| C12-06 | C | Rejouer une réintégration | Un seul changement de détention |
| C12-07 | U/I | Tenter un C12 entre deux périmètres comptables distincts | Rejet ou orientation vers C11 selon la règle validée |

## 4. Réparation C7/C8

| ID | Type | Scénario | Résultat attendu |
|---|---|---|---|
| REP-01 | I/R | Envoyer un équipement en atelier externe | Actif maintenu; localisation externe; distribution bloquée |
| REP-02 | U/I | Fermer C7 sans résultat ni justification | Rejet |
| REP-03 | I/R | Constater via C7 le retour de l'équipement réparé | État technique et localisation mis à jour; actif maintenu; aucune écriture C13 par défaut |
| REP-04 | I/R | Enregistrer un résultat « non réparable » | Actif maintenu; aucune réforme automatique |
| REP-05 | I | Consommer une pièce de rechange | Mouvement de stock distinct, lié à la réparation |
| REP-06 | C | C7 et un document lié tentent de produire le même dépôt | Un seul `REPAIR_SENT` |
| REP-07 | U/I | Tenter un retour sans départ actif | Rejet |
| REP-08 | U/I | Exécuter un C8 sans règle de portée approuvée | Aucun effet comptable ou logistique |

## 5. Transferts EC10

| ID | Type | Scénario | Résultat attendu |
|---|---|---|---|
| EC10-01 | I/R | Transfert interne atomique d'un équipement | Destination courante changée; patrimoine total inchangé |
| EC10-02 | I/R | Expédition puis réception | État transit entre les étapes, corrélation conservée |
| EC10-03 | U/I | Deux transferts ouverts incompatibles | Second rejeté |
| EC10-04 | I | Transfert de consommables entre magasins | Source diminuée, destination augmentée, total organisme inchangé |
| EC10-05 | I | Échec de l'entrée destination en transfert atomique | Sortie source annulée |
| EC10-06 | U/I | Transfert externe sans règle de sortie approuvée | Aucune sortie patrimoniale |
| EC10-07 | C | Réception du même transfert rejouée | Une seule entrée destination |

## 6. Incidents et régularisations C5

| ID | Type | Scénario | Résultat attendu |
|---|---|---|---|
| C5-01 | I/R | Déclarer un équipement perdu | Actif maintenu; incident ouvert; localisation non localisée possible |
| C5-02 | U/I | Tenter de sortir l'actif à la déclaration | Rejet |
| C5-03 | I/R | Exécuter une sortie avec décision compétente | Situation patrimoniale changée, C13 et décision liés |
| C5-04 | U/I | Régularisation sans référence d'autorité | Rejet |
| C5-05 | I/R | Retrouver un actif avant régularisation | Incident clôturé/rectifié; actif maintenu |
| C5-06 | I/R | Retrouver un actif après sortie autorisée | Nouvelle procédure, aucune réactivation silencieuse |
| C5-07 | C | Rejouer une régularisation | Un seul effet |

## 7. Inventaires et registres

| ID | Type | Scénario | Résultat attendu |
|---|---|---|---|
| C1-01 | I/R | Ouvrir une campagne | Instantané du périmètre et de la date de coupure |
| C1-02 | I | Enregistrer un matériel ailleurs | Écart constaté sans correction directe |
| C1-03 | I | Mouvement postérieur à la coupure | Rapprochement temporel sans faux écart |
| C1-04 | U/I | Modifier une campagne clôturée | Rejet; correction par procédure ultérieure |
| C2-01 | I | Recalculer une fiche de stock | Solde égal à la somme des mouvements exécutés |
| C2-02 | U/A | Modifier directement un solde | Opération inexistante ou refusée |
| C2-03 | I | Vérifier plusieurs magasins et transit | Somme locale égale au total organisme |
| U1-01 | I | Distribuer puis réintégrer un actif | Deux périodes de détention non chevauchantes |
| U1-02 | U/A | Modifier directement le détenteur | Refus; mouvement justificatif exigé |
| C13-01 | I | Exécuter un mouvement | Écriture C13 créée dans la même transaction |
| C13-02 | I | Échec d'écriture C13 | Toute l'exécution métier est annulée |
| C13-03 | U/A | Modifier ou supprimer une écriture | Refus |

## 8. Sécurité, rectification et clôture

| ID | Type | Scénario | Résultat attendu |
|---|---|---|---|
| SEC-01 | A | Lecteur tente d'exécuter un document | Refus dans la couche métier |
| SEC-02 | A | Créateur approuve son document malgré séparation des tâches | Refus si la règle l'interdit |
| REC-01 | I/R | Annuler un brouillon | Document annulé, aucun mouvement |
| REC-02 | U/I | Supprimer un document exécuté | Refus |
| REC-03 | I/R | Inverser un mouvement autorisé | Nouvel événement opposé lié à l'original |
| REC-04 | U/I | Inverser deux fois le même effet total | Second rejeté |
| REC-05 | U/I | Rectifier une période clôturée sans autorisation spéciale | Rejet |
| RULE-01 | I | Exécuter avec une règle non approuvée | Rejet |
| RULE-02 | I | Changer une règle puis consulter un ancien mouvement | Ancien mouvement conserve sa version de règle |

## 9. Critère de passage au développement

Le moteur peut entrer en implémentation lorsque :

1. les décisions `VAL-01` à `VAL-12` critiques pour le lot sont approuvées;
2. chaque scénario possède des données d'entrée et un résultat quantifié;
3. les rôles responsables de création, vérification, approbation et exécution sont définis;
4. les modèles de documents justificatifs sont identifiés;
5. les scénarios de rejeu, concurrence, échec atomique et rectification sont acceptés;
6. aucune opération réelle ne peut être comptabilisée par deux documents liés.

