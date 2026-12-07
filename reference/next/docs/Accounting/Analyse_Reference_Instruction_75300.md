# GEMI — Analyse de la référence « Instruction 75300 »

**Source examinée :** [تسيير و محاسبة العتاد في قطع الجند](https://www.scribd.com/document/894228489/%D8%AA%D8%B3%D9%8A%D9%8A%D8%B1-%D9%88-%D9%85%D8%AD%D8%A7%D8%B3%D8%A8%D8%A9-%D8%A7%D9%84%D8%B9%D8%AA%D8%A7%D8%AF-%D9%81%D9%8A-%D9%82%D8%B7%D8%B9-%D8%A7%D9%84%D8%AC%D9%86%D8%AF)  
**Consultation :** 2026-10-26  
**Nature :** document public de dix pages présenté comme un résumé de l'instruction 75300  
**Niveau de preuve :** source secondaire; à confronter au texte officiel et aux modèles en vigueur

## 1. Limites d'utilisation

Le document permet de corriger plusieurs interprétations fonctionnelles, mais il ne suffit pas à lui seul pour déclarer toutes les règles officiellement approuvées :

- il s'agit d'un résumé mis en ligne par un tiers;
- certaines pages sont des schémas dont le texte accessible est incomplet;
- le détail du C8 et du circuit EC10 n'est pas expliqué en prose;
- l'applicabilité actuelle de l'instruction, ses amendements et les variantes institutionnelles restent à confirmer;
- les modèles officiels, signatures et procédures locales doivent être obtenus avant production.

## 2. Constats exploitables

| Référence | Constat du document | Conséquence pour GEMI | Confiance |
|---|---|---|---|
| Principes généraux | Distinction entre matériel non consommable et consommable | Conserver deux modèles comptables distincts | Élevée |
| Matériel consommable | Il sort définitivement des comptes de l'organisme ravitailleur lorsqu'il est distribué | La sortie de consommable doit être portée par le document réglementaire approprié, qui n'est pas nécessairement C12 | Élevée |
| Documents | Un document est établi une seule fois; en cas d'erreur, son numéro est annulé et n'est pas réutilisé | Numérotation immuable, statut annulé, absence de réemploi | Élevée |
| Numérotation | Plages indiquées : C7 070001–079999, C8 080001–089999, EC10/EC10U 100001–109999, C11 110001–119999, C12 120001–129999, avec préfixes alphabétiques | Schéma de numérotation paramétrable compatible avec les plages historiques | Élevée |
| C11 | « Demande de factures » pour le matériel non consommable et justification des mouvements externes entre organismes ravitailleurs et unités, ou entre unités | C11 ne doit pas être réduit à une demande d'achat; il porte un mouvement externe de non-consommable | Élevée |
| Validité C11 | Signature obligatoire du comptable remettant et du comptable receveur | L'exécution exige les deux validations ou leur équivalent autorisé | Élevée |
| Registres C11 | Mouvement inscrit sur C1 et au journal C13 | L'exécution externe met à jour l'inventaire et crée une écriture C13 | Élevée |
| C13 | Référence des pièces justificatives des entrées et sorties de la comptabilité de l'unité | Limiter C13 aux mouvements qui modifient l'existant comptable de l'unité, sauf extension validée | Élevée |
| C12 | Bon de distribution/réintégration pour les mouvements internes de matériel non consommable entre l'unité, ses sous-unités et services | C12 ne doit pas être utilisé par défaut pour les consommables | Élevée |
| Registres C12 | Mise à jour des fiches C1 et U1; absence d'inscription C13, car l'existant de l'unité ne change pas | Les mouvements C12 modifient la répartition interne sans écriture C13 | Élevée |
| U1 | Fiches tenues par le commandant de sous-unité pour suivre le matériel non consommable attribué, en service ou en réserve | U1 est une projection de dotation interne du non-consommable | Élevée |
| C7 | Demande de réparation ou de refabrication; permet de vérifier le dépôt, justifier l'absence temporaire et vérifier le retour | C7 porte le cycle de sortie temporaire vers réparation et de retour, sans sortie d'inventaire | Élevée |
| C8 | Désigné comme « ordre de travail » | Ne pas le modéliser comme procès-verbal de résultat sans autre preuve; rôle détaillé à valider | Moyenne |
| EC10/EC10U | Désigné comme « bon de mouvement »; le document contient un schéma de circuit | Fonction exacte, périmètre et écritures à confirmer à partir du modèle officiel | Moyenne |
| C2 | Une fiche de comptabilité est ouverte pour chaque article ou type de matériel consommable | Projection quantitative par article/type, avec ventilation magasin ajoutée par GEMI | Élevée |
| C5 | Rapports concernant pertes, destructions, excédents ou déficits | Le dossier doit couvrir ces quatre familles et instruire la responsabilité | Élevée |
| U5 | Rapport d'information pour perte, détérioration, excédent ou déficit transmis au commandant via le comptable | Prévoir le lien C5/U5 sans confondre déclaration et régularisation | Élevée |

## 3. Corrections apportées à la conception initiale

1. **C11** devient d'abord une pièce de mouvement externe du matériel non consommable, et non un simple workflow d'achat.
2. **C12** est limité par défaut aux mouvements internes du matériel non consommable.
3. **C12 n'alimente pas C13** dans le modèle conforme au document; il alimente C1 et U1.
4. **C7** couvre le dépôt, la justification de l'absence temporaire et la vérification du retour.
5. **C8** est renommé « ordre de travail » dans le noyau; son éventuel résultat technique reste une donnée à valider.
6. **C13** est recentré sur les entrées/sorties externes de la comptabilité de l'unité.
7. Les sorties de consommables restent nécessaires dans GEMI mais leur pièce justificative officielle doit être configurée et validée; elles ne sont plus attribuées automatiquement à C12.

## 4. Points encore ouverts

| ID | Question |
|---|---|
| REF-01 | Le texte officiel complet de l'instruction 75300 et ses amendements sont-ils encore applicables ? |
| REF-02 | Quel événement précis rend le C11 exécutable : expédition, réception, double signature ou enregistrement ? |
| REF-03 | Quel document réglementaire justifie les entrées et sorties des consommables informatiques ordinaires ? |
| REF-04 | Quel est le contenu exact et le circuit du C8 « ordre de travail » ? |
| REF-05 | Quels mouvements sont portés par EC10 et EC10U et lesquels affectent C13 ? |
| REF-06 | Quel lien exact existe entre C5 et U5, et quelle décision autorise la régularisation ? |
| REF-07 | Les plages historiques sont-elles réinitialisées, préfixées ou poursuivies par année/exercice ? |

## 5. Décision d'architecture

Le noyau logiciel distingue désormais :

- le **type de document officiel**;
- le **type d'opération réelle**;
- les **registres affectés**;
- le **périmètre comptable** interne ou externe;
- la **version de règle** appliquée.

Cette séparation permet de modifier le rattachement d'une opération à un formulaire après validation métier sans réécrire le calcul des effets ni l'historique.

