# GEMI — Matrice des règles comptables

**Statut :** projet de référence métier corrigé à partir du résumé public de l'instruction 75300; validation officielle encore requise  
**Version :** 0.2  
**Date :** 2026-10-26  
**Portée :** C11, C12, C7, C8, EC10, C5, C1, C2, U1 et C13

> Cette matrice décrit le comportement proposé de GEMI. Elle ne remplace pas les textes, modèles et procédures officiels de l'organisme. Les corrections issues de la source publique sont détaillées dans `Analyse_Reference_Instruction_75300.md`. Tout point marqué **À valider** doit être approuvé par l'autorité métier avant sa traduction en règle exécutable.

## 1. Principes invariants

1. Un document en **Brouillon**, **Soumis**, **Vérifié** ou **Approuvé** ne produit aucun mouvement définitif, sauf réservation explicitement configurée.
2. L'effet métier définitif intervient à l'action **Exécuter**, dans une transaction atomique.
3. Une même commande d'exécution ne peut produire qu'un seul effet. Une clé d'idempotence et une contrainte unique protègent chaque exécution.
4. Un document exécuté ne peut être ni supprimé ni modifié dans ses éléments ayant produit un effet.
5. Une erreur après exécution est corrigée par un document de rectification ou un mouvement inverse autorisé, lié au mouvement original.
6. Le stock, l'inventaire, la détention, la localisation et l'état technique sont des dimensions distinctes.
7. Un transfert interne ou une distribution interne d'équipement ne diminue pas le patrimoine total de l'organisme.
8. Une réparation ne retire pas l'équipement de l'inventaire.
9. Une déclaration de perte, de détérioration ou d'écart ne constitue pas, à elle seule, une sortie comptable.
10. Les registres C1, C2, U1 et C13 sont alimentés par des mouvements exécutés selon leur périmètre; ils ne constituent pas des formulaires permettant de modifier directement les soldes.
11. C13 reçoit les entrées et sorties externes affectant l'existant comptable de l'unité. Un mouvement interne C12 met à jour C1 et U1 mais n'est pas inscrit à C13.
12. C12 est réservé par défaut au matériel non consommable. La pièce de sortie des consommables doit être validée séparément.

## 2. Dimensions contrôlées

| Dimension | Question à laquelle elle répond | Exemples |
|---|---|---|
| Inventaire patrimonial | L'actif appartient-il encore au périmètre comptable de l'organisme ? | Enregistré, en procédure, sortie autorisée, réformé |
| Stock quantitatif | Quelle quantité d'un consommable est détenue dans chaque magasin ? | Stock théorique, réservé, disponible |
| Détention | Quelle unité ou personne répond du matériel ? | Magasin, unité, détenteur individuel |
| Localisation physique | Où se trouve réellement le matériel ? | Local, bureau, transit, atelier externe |
| État technique | Le matériel est-il utilisable ? | Fonctionnel, en panne, en réparation, non réparable |
| Workflow documentaire | Où en est la procédure d'autorisation ? | Brouillon, approuvé, exécuté, clôturé |

## 3. Matrice synthétique

| Document | Fonction proposée | Événement produisant l'effet | Effet stock / inventaire | Effet détention / localisation | Effet technique | Écriture C13 | Point à valider |
|---|---|---|---|---|---|---|---|
| C11 | Demande de factures et justification des mouvements externes de matériel non consommable | Remise/réception externe validée par le comptable remettant et le comptable receveur | Entrée ou sortie de l'existant comptable de l'unité; mise à jour C1 | Origine/destination externe ou autre unité comptable | État constaté sans être la fonction principale | Oui : entrée ou sortie C13 | Instant exact d'exécution et articulation avec réception/approvisionnement |
| C12 Distribution | Mouvement interne de matériel non consommable vers sous-unité ou service | Remise/réception interne exécutée après les validations requises | Aucun changement du total; mise à jour C1 et U1 | Nouvelle sous-unité, détenteur et localisation | Aucun effet sauf constat explicite | **Non** | Signatures et instant du transfert de responsabilité |
| C12 Réintégration | Retour interne de matériel non consommable | Réintégration interne physiquement constatée et exécutée | Aucun changement du total; mise à jour C1 et U1 | Retour vers magasin/service ou nouvelle affectation | État constaté au retour | **Non** | Autorité de constat et traitement des anomalies |
| C7 | Demande de réparation/refabrication, dépôt, justification de l'absence temporaire et vérification du retour | Dépôt en réparation puis retour constaté selon le circuit C7 | Aucun retrait de l'inventaire; les pièces consommées passent par un mouvement distinct | Localisation atelier pendant l'absence, puis retour | En panne/en réparation, puis résultat de retour | Non par défaut; à valider si le périmètre comptable est franchi | Articulation avec C8 et éventuel bon de mouvement |
| C8 | Ordre de travail | À définir après obtention du modèle officiel | Aucun effet patrimonial automatique démontré | À valider | Travaux ordonnés et résultat éventuel à valider | À valider | Contenu, circuit, clôture et portée du C8 |
| EC10 / EC10U | Bon de mouvement | À définir d'après le modèle officiel et son circuit | À valider selon nature et périmètre du mouvement | Origine, transit et destination | Aucun effet automatique démontré | À valider | Mouvements couverts, signatures, relation avec C11/C12/C7 |
| C5 | Perte, vol, détérioration et écart | La déclaration ouvre un dossier; seule la **décision de régularisation exécutée** modifie la situation | Aucun retrait à la déclaration. Sortie/régularisation seulement sur décision compétente | Peut passer à « non localisé » sans effacer le dernier détenteur ni le dernier emplacement connus | Détérioré/hors service si constaté; pas de réforme automatique | Déclaration significative, régularisation et rectification | Nature de la décision, pièces, autorités et voies de recours |
| C1 | Inventaire général/fiches du matériel non consommable et campagnes de contrôle | Mouvement externe C11 ou mouvement interne C12 exécuté; clôture de campagne pour les constats | Reflète l'existant non consommable et sa répartition | Conserve la situation courante; les écarts exigent une procédure séparée | Constate l'état observé | Pas pour le simple C12 | Forme exacte des fiches et procédure de campagne |
| C2 | Fiche de comptabilité du matériel consommable, une fiche par article/type | Projection des mouvements de consommables exécutés | Calcule le solde par article/type et magasin dans GEMI | Localisation au niveau magasin | Sans objet, sauf qualité/lot si configuré | Selon document source validé | Pièces justificatives d'entrée/sortie et méthode de valorisation |
| U1 | Fiche de dotation de sous-unité pour matériel non consommable en service ou réserve | Distribution/réintégration interne C12 exécutée | Aucun effet autonome sur le patrimoine total | Historique de la sous-unité et du détenteur | Affichage seulement | Non | Niveau de responsabilité et modèle officiel U1 |
| C13 | Journal des pièces justifiant les entrées/sorties de la comptabilité de l'unité | Écriture atomique lors d'un mouvement externe exécuté | Reflète l'entrée ou la sortie comptable externe | Conserve origine/destination externe | Conserve l'état si pertinent | Il est le journal lui-même | Numérotation, clôture, conservation et autres documents admis |

## 4. Règles détaillées par document

### 4.1 C11 — Demande de factures et mouvement externe

**Fonction établie par la source examinée**  
C11 concerne le matériel non consommable. Il sert aux demandes/facturations et justifie les mouvements externes entre organisme ravitailleur et unité réceptrice, ou entre deux unités. Le mouvement est porté sur C1 et inscrit dans C13.

**Conditions minimales proposées**

- organisme/unité remettante et organisme/unité receveuse identifiés;
- matériel non consommable identifié par nomenclature et, le cas échéant, numéro de série;
- quantités strictement positives;
- comptable remettant et comptable receveur identifiés;
- numéro C11 définitif non réutilisé;
- période de gestion ouverte;
- autorisations exigées par le circuit local.

**Condition probatoire connue**  
La source exige les signatures du comptable remettant et du comptable receveur. Le système conserve les identités, fonctions, dates et pièces de preuve; l'équivalence entre signature électronique interne et signature du formulaire imprimé reste à valider.

**Effet d'une entrée externe exécutée**

- création ou reprise comptable des actifs non consommables reçus;
- inscription/mise à jour de C1;
- affectation initiale à l'unité, au magasin et à l'emplacement de réception;
- écriture C13 « Entrée externe »;
- conservation de l'organisme remettant et du C11 comme provenance.

**Effet d'une sortie externe exécutée**

- sortie de l'existant comptable de l'unité uniquement lorsque le transfert de périmètre est confirmé;
- clôture de la détention et de la localisation internes;
- mise à jour C1;
- écriture C13 « Sortie externe »;
- conservation de l'unité receveuse et de la preuve de remise.

**Sans effet**  
La préparation, l'impression ou une seule signature ne produit pas à elle seule l'effet définitif. Le point exact entre double signature, remise physique et enregistrement demeure soumis à `REF-02`.

**Annulation et rectification**  
Un numéro attribué n'est jamais réutilisé. Un C11 erroné est annulé avec son numéro. Après exécution, la correction passe par un mouvement inverse ou rectificatif référencé; jamais par suppression.

### 4.2 C12 — Distribution et réintégration

#### Périmètre

C12 porte les mouvements **internes de matériel non consommable** entre l'unité, ses sous-unités et ses services. Il ne modifie pas l'existant comptable total de l'unité.

#### Distribution d'un équipement non consommable

**Préconditions**

- équipement existant, actif et dans le périmètre;
- localisation et détenteur d'origine conformes à l'état courant;
- équipement disponible, non en transfert, non sorti et non détenu par un atelier incompatible;
- unité/détenteur destinataire valides;
- approbations et accusé de remise/réception requis.

**Effet à l'exécution**

- clôture de la détention précédente à l'instant du mouvement;
- ouverture de la nouvelle détention;
- changement de l'emplacement physique déclaré;
- maintien de l'actif dans l'inventaire général;
- mise à jour des fiches C1 et U1;
- trace d'audit interne avec états avant/après;
- **aucune écriture C13**.

#### Réintégration

- clôture de la détention de la sous-unité ou du service;
- affectation au magasin, au service gestionnaire ou à un nouveau détenteur interne;
- constat de l'état technique à la réintégration;
- mise à jour C1 et U1;
- aucune écriture C13.

**Consommables**  
La source examinée ne présente pas C12 comme pièce de distribution des consommables. GEMI interdit donc ce rattachement par défaut. Il ne pourra être activé qu'après validation de la pièce réglementaire applicable (`REF-03`).

### 4.3 C7 et C8 — Réparation

**Séparation corrigée d'après la source**

| Élément | C7 | C8 |
|---|---|---|
| Nature | Demande de réparation/refabrication et justification du dépôt/retour | Ordre de travail |
| Déclencheur | Panne, besoin de réparation, refabrication ou travaux | À valider d'après le modèle officiel |
| Question centrale | Le matériel a-t-il été déposé, où se trouve-t-il et a-t-il été retourné ? | Quels travaux sont ordonnés, exécutés et constatés ? À confirmer |
| Effet inventaire | Aucun retrait | Aucun retrait ni réforme automatique |
| Effet localisation | Dépôt à l'atelier, absence temporaire justifiée, puis retour | Aucun effet indépendant démontré |
| Effet technique | En panne / en réparation, puis état au retour | À valider |

**Règles communes**

- l'actif conserve son identifiant et son historique;
- l'envoi en atelier externe bloque toute distribution incompatible;
- les pièces de rechange utilisées sont sorties par une opération de stock distincte et liée;
- « non réparable » est un résultat technique, pas une sortie comptable;
- le C7 justifie l'absence temporaire et doit permettre de vérifier le retour de l'atelier;
- aucune écriture C13 n'est produite par défaut, puisque l'actif reste dans l'existant de l'unité;
- le C8 ne doit pas être traité comme procès-verbal de résultat tant que son modèle et son circuit ne sont pas validés.

### 4.4 EC10 / EC10U — Bon de mouvement

La source confirme l'intitulé « bon de mouvement » et présente un schéma de circuit, mais le texte accessible ne permet pas de déterminer avec assez de sûreté :

- les catégories de matériel couvertes;
- la différence entre EC10 et EC10U;
- le périmètre interne ou externe;
- le nombre d'étapes et de signatures;
- l'effet sur C1, C2, U1 et C13;
- l'articulation avec C11, C12 et C7.

Le moteur prévoit donc le type de document et la plage de numérotation, mais aucune règle d'effet EC10 ne devient active avant résolution de `REF-05`. Toute implémentation ultérieure devra classifier le mouvement avant exécution et garantir qu'un document lié ne double pas un effet déjà produit.

### 4.5 C5 — Pertes, détériorations et écarts

**À l'ouverture**

- création du dossier d'incident;
- gel des opérations incompatibles;
- conservation de l'actif dans l'inventaire;
- passage logistique possible à « Non localisé »;
- conservation du dernier détenteur et du dernier emplacement connus;
- aucune baisse automatique de stock ou de patrimoine.

**Décisions possibles à paramétrer et valider**

- classement sans suite avec retour à la situation antérieure;
- correction de localisation ou de détention;
- constat de détérioration avec maintien en inventaire;
- réparation;
- régularisation quantitative autorisée;
- sortie patrimoniale/réforme autorisée;
- remplacement ou mise en responsabilité, sans déduire automatiquement un effet financier.

**Exécution de la décision**  
Elle exige la référence, la date, l'autorité compétente, les pièces justificatives, l'utilisateur exécutant et une clé d'idempotence. Elle produit le mouvement correctif C13 adapté et conserve le lien au dossier C5.

### 4.6 C1 — Inventaire général

**Ouverture**

- définition du périmètre et de la date de coupure;
- capture d'un instantané des actifs, détentions, localisations et statuts attendus;
- politique explicite des mouvements pendant la campagne : blocage, autorisation tracée ou rapprochement à la date de comptage.

**Comptage**  
Une observation physique ne modifie jamais directement l'actif. Elle enregistre l'objet observé, le lieu, l'état, l'agent, la date et le mode d'identification.

**Rapprochement**

- trouvé conforme : aucune action;
- trouvé ailleurs : écart de localisation à instruire;
- non retrouvé : dossier C5 ou procédure validée;
- non identifié : mise en attente d'identification, sans création automatique d'actif;
- détérioré : constat technique et procédure adaptée;
- en réparation/transfert : justification par mouvement existant.

**Clôture**  
Fige les résultats approuvés. Les corrections ultérieures passent par des dossiers et mouvements séparés.

### 4.7 C2 — Comptabilité des consommables

**Nature**  
C2 est un registre dérivé, ventilé au minimum par article et magasin. Il ne doit pas accepter une modification manuelle d'un solde calculé.

**Formule**

```text
Stock théorique = Stock initial
                  + Entrées validées
                  + Retours réintégrés
                  + Transferts entrants
                  + Ajustements positifs autorisés
                  - Sorties validées
                  - Transferts sortants
                  - Ajustements négatifs autorisés

Stock disponible = Stock théorique - Quantités réservées
```

**Contrôles**

- solde non négatif à la validation et à l'écriture;
- verrou/concurrence optimiste autour du solde concerné;
- unicité du mouvement source;
- unité de mesure compatible;
- total organisme égal à la somme magasins + transit, selon configuration;
- valorisation financière séparée du stock quantitatif.

### 4.8 U1 — Inventaire des unités et dotations

U1 est une projection de la détention courante et historique des équipements. Une ligne U1 provient d'une distribution, réintégration, mutation de responsabilité ou d'un transfert exécuté. La modification directe de l'unité ou du détenteur depuis U1 est interdite; l'utilisateur doit créer le mouvement justificatif.

Pour chaque équipement, U1 conserve :

- unité détentrice;
- responsable détenteur;
- date et document de début;
- date et document de fin;
- emplacement physique déclaré;
- statut de vérification terrain;
- écarts non régularisés.

### 4.9 C13 — Journal central des mouvements

**Principe**  
Selon la source examinée, C13 référence les pièces justificatives des mouvements d'entrée et de sortie de la comptabilité de l'unité. L'écriture C13 est créée dans la même transaction que l'effet externe correspondant.

**Événements obligatoires proposés**

- entrée externe C11;
- sortie externe C11;
- régularisation autorisée modifiant l'existant comptable;
- sortie patrimoniale ou réforme autorisée;
- rectification ou mouvement inverse d'une écriture C13.

**Exclusions établies ou prudentes**

- distribution/réintégration interne C12 : explicitement exclue de C13;
- changement de détenteur ou de localisation interne : audit et U1, pas C13;
- dépôt/retour de réparation C7 : pas de C13 par défaut tant que l'actif reste dans l'existant;
- actions de workflow : journal d'audit, jamais C13;
- EC10 et mouvements de consommables : à classifier après validation de leur pièce et de leur effet comptable.

**Immutabilité**

- aucune suppression par les fonctions normales;
- aucune mise à jour des données historiques;
- correction par nouvelle écriture liée à l'originale;
- horodatage, utilisateur, document source, autorisation et corrélation obligatoires;
- hash ou scellement périodique à étudier selon le niveau de preuve requis.

## 5. Table d'effets normalisée du moteur

Chaque type de document doit déclarer une règle exécutable conforme au contrat suivant :

| Champ de règle | Contenu attendu |
|---|---|
| Objectif | Finalité métier du document |
| Conditions de création | Données et habilitations minimales |
| Champs obligatoires par étape | Brouillon, soumission, approbation, exécution, clôture |
| Autorités habilitées | Rôles et éventuelle séparation des tâches |
| Conditions d'exécution | Préconditions relues dans la transaction |
| Effet stock | Entrée, sortie, transfert, réservation ou aucun |
| Effet inventaire | Création, maintien, changement de situation ou sortie autorisée |
| Effet détention | Ouverture/clôture de responsabilité |
| Effet localisation | Origine, transit, destination, extérieur |
| Effet technique | Changement autorisé ou aucun |
| Écriture C13 | Type, avant/après et corrélation |
| Idempotence | Clé et portée d'unicité |
| Annulation avant exécution | États et rôles autorisés |
| Rectification après exécution | Mouvement inverse ou correctif et approbation |
| Rapports concernés | C1, C2, U1, C13 et rapports opérationnels |

## 6. Décisions métier à obtenir avant développement du moteur

| ID | Décision requise | Impact si non tranchée |
|---|---|---|
| VAL-01 | Confirmer la fonction officielle de chaque modèle C11, C12, C7, C8, EC10 et C5 dans l'organisme | Risque d'attribuer un effet au mauvais document |
| VAL-02 | Identifier la pièce et les signatures qui rendent une réception exécutable | Impossible de fixer le point d'entrée en stock |
| VAL-03 | Définir le moment du transfert de responsabilité lors d'une distribution/réintégration | Historique de détention juridiquement ambigu |
| VAL-04 | Déterminer si C7 ou un document distinct porte le mouvement vers/depuis l'atelier | Double mouvement possible avec EC10/C12 |
| VAL-05 | Définir le rôle probatoire de C8 et les conditions de remise en service | État technique non opposable ou remise en service prématurée |
| VAL-06 | Définir le périmètre comptable de l'organisme et les transferts qui le franchissent | Confusion entre changement de lieu et sortie patrimoniale |
| VAL-07 | Lister les décisions et autorités permettant une régularisation C5 | Sortie ou ajustement sans base autorisée |
| VAL-08 | Valider la procédure de campagne C1 et les mouvements permis pendant le comptage | Écarts artificiels et rapprochements incohérents |
| VAL-09 | Valider les articles réintégrables, unités de mesure et politique de valorisation C2 | Soldes quantitatifs/financiers erronés |
| VAL-10 | Définir le niveau de responsabilité U1 et les signatures de prise en charge | Détention actuelle non déterminable |
| VAL-11 | Valider la liste des mouvements C13, leur numérotation et leur durée de conservation | Journal incomplet ou surchargé |
| VAL-12 | Valider les règles d'annulation, inversion et rectification pour chaque famille | Corrections non conformes ou perte de traçabilité |

## 7. Règles techniques minimales du moteur

Pour chaque exécution :

1. authentifier l'utilisateur et vérifier son habilitation métier;
2. charger le document et vérifier sa version de concurrence;
3. vérifier son état et toutes les préconditions sur les données courantes;
4. réserver le numéro définitif si la règle le prévoit;
5. vérifier ou créer la clé d'idempotence;
6. calculer les effets sans modifier l'interface utilisateur;
7. appliquer tous les effets dans une transaction de base de données;
8. écrire les mouvements C13 et les événements d'audit dans cette même transaction;
9. marquer le document exécuté et enregistrer son empreinte de contenu;
10. valider la transaction ou tout annuler en cas d'erreur.

## 8. Critères de validation de la matrice

La matrice peut être déclarée prête pour implémentation lorsque :

- chaque ligne `VAL-*` possède une décision, une référence et un approbateur;
- chaque document possède un seul point d'effet définitif clairement nommé;
- tout effet stock/inventaire/détention/localisation est explicite, y compris « aucun effet »;
- les interactions entre plusieurs documents ne produisent qu'un mouvement métier;
- chaque correction après exécution possède un chemin autorisé;
- les scénarios nominaux, les rejets, le rejeu, la concurrence et les échecs atomiques sont couverts par des tests acceptés.

