# GEMI — Authentification locale

**Version :** 0.1  
**Date :** 2026-10-26

## Comportement implémenté

- aucun compte ni mot de passe par défaut;
- création obligatoire du premier administrateur lors du premier démarrage;
- un seul profil d'organisme initial;
- noms d'utilisateur normalisés et uniques sans tenir compte de la casse;
- mot de passe de 12 à 128 caractères;
- exigence d'une majuscule, d'une minuscule, d'un chiffre et d'un caractère spécial;
- dérivation PBKDF2-HMAC-SHA256 avec sel aléatoire de 32 octets;
- 600 000 itérations et empreinte de 32 octets;
- comparaison de l'empreinte en temps constant;
- aucune conservation du mot de passe en clair;
- message d'échec de connexion générique;
- enregistrement de la dernière connexion réussie;
- fonctionnement entièrement local et hors ligne.

## Transaction d'initialisation

Le profil de l'organisme et le compte administrateur sont créés dans une transaction unique. Si la validation, le hachage ou l'enregistrement échoue, aucune configuration partielle ne subsiste.

Deux contraintes de base de données complètent les contrôles applicatifs :

- unicité du profil d'organisme;
- unicité du nom d'utilisateur normalisé.

## Travaux de sécurité restant à réaliser

- journaliser les tentatives de connexion sans enregistrer le mot de passe;
- définir la politique de verrouillage temporaire après échecs;
- ajouter changement et réinitialisation contrôlée du mot de passe;
- appliquer la séparation des rôles et autorisations par cas d'utilisation;
- verrouiller la session après inactivité;
- protéger et tester les sauvegardes;
- établir la politique institutionnelle de complexité, durée et rotation;
- effectuer une revue de sécurité avant mise en production.

