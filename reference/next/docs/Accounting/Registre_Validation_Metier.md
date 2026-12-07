# GEMI — Registre de validation métier

**Statut :** à compléter et faire approuver avant implémentation des règles  
**Version :** 0.1  
**Date :** 2026-10-26  
**Document lié :** `Matrice_Regles_Comptables_GEMI.md`

## 1. Objet

Ce registre transforme les points `VAL-01` à `VAL-12` en décisions traçables. Une règle ne devient **Applicable** dans GEMI que lorsque sa décision contient au minimum :

- une réponse non ambiguë;
- une référence réglementaire, une procédure interne ou une décision formelle;
- le nom et la fonction de l'approbateur;
- la date d'effet;
- le périmètre concerné;
- les éventuelles exceptions;
- une version approuvée.

Les valeurs proposées ci-dessous sont des **hypothèses de conception prudentes**. Elles permettent de préparer l'architecture et les tests, mais ne doivent pas être présentées comme des règles officielles.

## 2. Cycle de validation

```text
À instruire → Proposition rédigée → Revue métier → Approuvée → Applicable
                                      ↘ Rejetée

Applicable → À réviser → Revue métier → Nouvelle version applicable
```

Une décision applicable n'est jamais écrasée. Toute modification crée une nouvelle version avec sa propre date d'effet. Les documents déjà exécutés conservent la version de règle utilisée au moment de leur exécution.

## 3. Fiche de décision normalisée

| Champ | Contenu attendu |
|---|---|
| Identifiant | `VAL-xx` |
| Intitulé | Question métier à trancher |
| Statut | À instruire, en revue, approuvée, rejetée, à réviser |
| Proposition | Comportement recommandé dans GEMI |
| Décision approuvée | Texte exact validé par l'autorité |
| Référence | Texte, instruction, procédure ou décision |
| Autorité | Fonction et identité de l'approbateur |
| Périmètre | Organisme, unité, catégorie, magasin ou période |
| Date d'effet | Début d'application de la règle |
| Exceptions | Cas particuliers autorisés |
| Version | Numéro immuable de la décision |
| Impact | Règles, écrans, rapports et tests concernés |

## 4. Décisions à instruire

### VAL-01 — Fonction officielle des documents

**Question**  
Quelle est la fonction réglementaire exacte de C11, C12, C7, C8, EC10 et C5 dans l'organisme ?

**Proposition de conception**

- C11 : demande/approvisionnement/facture, liée à une réception distincte;
- C12 : distribution ou réintégration;
- C7 : demande/ordre de réparation et suivi de prise en charge;
- C8 : constat et résultat technique;
- EC10 : transfert/mouvement;
- C5 : incident, perte, détérioration ou écart et procédure de régularisation.

**À fournir par le métier**

- un exemplaire vierge et un exemplaire anonymisé de chaque modèle;
- les instructions de remplissage;
- la liste des signataires;
- la portée juridique/comptable de chaque étape;
- les variantes utilisées par l'organisme.

**Statut :** À instruire  
**Décision approuvée :** —  
**Référence :** —  
**Autorité :** —  
**Date d'effet :** —

### VAL-02 — Point d'entrée en stock

**Question**  
Quel acte prouve l'entrée physique et comptable du matériel ?

**Proposition de conception**  
La demande, la commande et la facture n'augmentent jamais le stock. Seule une réception exécutée, appuyée par les pièces et signatures requises, produit l'entrée.

**Points à trancher**

- pièce principale de réception;
- réception provisoire ou définitive;
- réception partielle;
- tolérance de quantité;
- traitement des non-conformités;
- date comptable retenue;
- autorité d'exécution.

**Statut :** À instruire  
**Décision approuvée :** —  
**Référence :** —  
**Autorité :** —  
**Date d'effet :** —

### VAL-03 — Transfert de détention C12

**Question**  
À quel instant la responsabilité passe-t-elle du magasin à l'unité, ou de l'unité au magasin ?

**Proposition de conception**  
Le changement prend effet lors de la remise et de la réception constatées, après approbation. La date, le remettant et le réceptionnaire sont obligatoires.

**Points à trancher**

- signatures nécessaires;
- possibilité de remise différée;
- gestion du refus de réception;
- responsabilité pendant le transport;
- délégation de signature;
- effet des réintégrations partielles.

**Statut :** À instruire  
**Décision approuvée :** —  
**Référence :** —  
**Autorité :** —  
**Date d'effet :** —

### VAL-04 — Mouvement vers l'atelier

**Question**  
C7 suffit-il pour porter le mouvement physique vers l'atelier ou faut-il C12, EC10 ou un bon séparé ?

**Proposition de conception**  
Une seule opération métier `EnvoiReparation` produit le changement de localisation. Les documents associés y sont liés sans produire d'effet supplémentaire.

**Points à trancher**

- atelier interne ou externe;
- détention pendant la réparation;
- document de transport;
- accusé de réception de l'atelier;
- retour partiel d'un lot;
- perte ou dommage pendant le transport.

**Statut :** À instruire  
**Décision approuvée :** —  
**Référence :** —  
**Autorité :** —  
**Date d'effet :** —

### VAL-05 — Portée du C8

**Question**  
C8 constitue-t-il un simple constat, une réception technique ou une autorisation de remise en service ?

**Proposition de conception**  
C8 enregistre le résultat vérifié. La remise en service exige un résultat compatible et les contrôles prévus. C8 ne réforme jamais automatiquement l'actif.

**Points à trancher**

- contrôles et essais obligatoires;
- signataire technique;
- traitement « non réparable »;
- réserves et restrictions d'usage;
- garantie après intervention;
- document qui constate le retour physique.

**Statut :** À instruire  
**Décision approuvée :** —  
**Référence :** —  
**Autorité :** —  
**Date d'effet :** —

### VAL-06 — Périmètre comptable et transferts externes

**Question**  
Quels mouvements changent seulement le lieu ou la détention, et lesquels font sortir l'actif du périmètre comptable ?

**Proposition de conception**  
Tout transfert est présumé interne ou temporaire, donc sans sortie patrimoniale, sauf règle explicite approuvée identifiant le nouveau propriétaire comptable et l'autorité de sortie.

**Points à trancher**

- définition du périmètre;
- unités rattachées;
- organismes tiers;
- prêt, mise à disposition, mutation, cession et réforme;
- preuve de réception externe;
- date de sortie patrimoniale.

**Statut :** À instruire  
**Décision approuvée :** —  
**Référence :** —  
**Autorité :** —  
**Date d'effet :** —

### VAL-07 — Régularisations C5

**Question**  
Quelles décisions autorisent une correction, une sortie, une réforme ou une autre régularisation après incident ?

**Proposition de conception**  
La déclaration et l'instruction ne modifient pas le patrimoine. Seule une décision finale référencée et exécutée par un rôle habilité produit la régularisation.

**Points à trancher**

- catégories de décision;
- seuils de compétence;
- pièces justificatives;
- délais et recours;
- responsabilité financière éventuelle;
- traitement d'un matériel retrouvé après régularisation.

**Statut :** À instruire  
**Décision approuvée :** —  
**Référence :** —  
**Autorité :** —  
**Date d'effet :** —

### VAL-08 — Politique d'inventaire C1

**Question**  
Comment figer la situation de référence et traiter les mouvements pendant une campagne ?

**Proposition de conception**  
Créer un instantané à la date de coupure et autoriser les mouvements postérieurs uniquement s'ils sont datés et rapprochés. Le comptage ne corrige jamais directement l'inventaire.

**Points à trancher**

- blocage ou poursuite des opérations;
- date de référence;
- équipes de comptage;
- double comptage;
- seuils de tolérance;
- validation et clôture;
- procédure de régularisation des écarts.

**Statut :** À instruire  
**Décision approuvée :** —  
**Référence :** —  
**Autorité :** —  
**Date d'effet :** —

### VAL-09 — Règles C2

**Question**  
Quelles règles gouvernent les consommables, retours, unités et valorisations ?

**Proposition de conception**  
Tenir un stock quantitatif par article et magasin; séparer réservation, disponible et théorique; interdire le négatif; isoler la valorisation financière.

**Points à trancher**

- unités de mesure et conversions;
- articles réintégrables;
- lots, péremption et qualité;
- stock initial;
- inventaire des consommables;
- FIFO, CUMP ou absence de valorisation;
- arrondis et précision.

**Statut :** À instruire  
**Décision approuvée :** —  
**Référence :** —  
**Autorité :** —  
**Date d'effet :** —

### VAL-10 — Responsabilité U1

**Question**  
La responsabilité porte-t-elle sur l'unité, sur une personne, ou sur les deux ?

**Proposition de conception**  
Conserver deux dimensions : unité détentrice obligatoire et responsable détenteur selon les catégories et procédures configurées.

**Points à trancher**

- détenteur obligatoire ou facultatif;
- suppléance;
- mutation d'un responsable;
- responsabilité collective;
- inventaire de passation;
- signatures de prise en charge.

**Statut :** À instruire  
**Décision approuvée :** —  
**Référence :** —  
**Autorité :** —  
**Date d'effet :** —

### VAL-11 — Périmètre du C13

**Question**  
Quels événements doivent être inscrits au journal central des mouvements ?

**Proposition de conception**  
C13 contient les opérations exécutées modifiant le stock, l'inventaire, la détention, la localisation significative ou un état réglementé. Les simples actions de workflow restent dans le journal d'audit.

**Points à trancher**

- événements obligatoires;
- numérotation;
- niveau de détail;
- conservation et archivage;
- export et impression;
- scellement ou signature;
- personnes autorisées à consulter.

**Statut :** À instruire  
**Décision approuvée :** —  
**Référence :** —  
**Autorité :** —  
**Date d'effet :** —

### VAL-12 — Annulation et rectification

**Question**  
Quel chemin s'applique avant et après l'exécution de chaque document ?

**Proposition de conception**

- avant exécution : rejet ou annulation du workflow sans effet de stock;
- après exécution : aucune suppression; mouvement inverse ou rectificatif approuvé;
- le correctif indique toujours le document et le mouvement originaux;
- la période clôturée ne peut être modifiée sans procédure exceptionnelle.

**Points à trancher**

- rôles habilités;
- délais;
- périodes ouvertes/clôturées;
- correction de quantité, de destination, de numéro d'inventaire et de date;
- documents d'appui;
- niveaux d'approbation.

**Statut :** À instruire  
**Décision approuvée :** —  
**Référence :** —  
**Autorité :** —  
**Date d'effet :** —

## 5. Tableau de suivi

| ID | Responsable d'instruction | Échéance | Statut | Version approuvée | Référence |
|---|---|---|---|---|---|
| VAL-01 | À désigner | — | À instruire | — | — |
| VAL-02 | À désigner | — | À instruire | — | — |
| VAL-03 | À désigner | — | À instruire | — | — |
| VAL-04 | À désigner | — | À instruire | — | — |
| VAL-05 | À désigner | — | À instruire | — | — |
| VAL-06 | À désigner | — | À instruire | — | — |
| VAL-07 | À désigner | — | À instruire | — | — |
| VAL-08 | À désigner | — | À instruire | — | — |
| VAL-09 | À désigner | — | À instruire | — | — |
| VAL-10 | À désigner | — | À instruire | — | — |
| VAL-11 | À désigner | — | À instruire | — | — |
| VAL-12 | À désigner | — | À instruire | — | — |

