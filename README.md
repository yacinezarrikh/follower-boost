# Follower Boost AI

Analyse de compte et plan de croissance pour Instagram, YouTube, TikTok, Facebook et X.
**Le moteur n'agit jamais sur un compte.** Aucune publication, aucune suite, aucun commentaire, aucun message : uniquement de l'analyse de données publiques et des recommandations.

## Ce que fait l'application

- **Analyse du compte** : abonnés, publications, rythme de publication, vues moyennes, taux d'engagement, conversion abonnés/vues.
- **Niche** : détection à partir de la bio et des titres, avec un indice de confiance.
- **Concurrence** : chaînes réelles du même secteur avec leurs chiffres publics et l'écart à combler.
- **Tendances** : vidéos les plus vues sur les requêtes du secteur, et jeux de hashtags par langue.
- **Heures de publication** : performance réelle par créneau horaire, calculée sur les publications du compte.
- **Idées de contenu** : accroche, légende prête à copier en arabe et en français, créneau conseillé, et la raison (chiffrée) de chaque idée.
- **Tableau de bord** : indicateurs, historique de croissance, progression vers l'objectif, alertes.
- **Comptes utilisateurs** : inscription et connexion par e-mail, données isolées par compte.

## Ce que l'application ne fait pas

- Pas d'auto-follow, d'auto-unfollow, d'auto-commentaire, de message direct ou d'envoi automatisé.
- Pas de contournement des protections des plateformes.
- Pas de chiffres inventés : chaque donnée affichée vient d'une page publique datée, ou d'une saisie de l'utilisateur clairement identifiée.

## Données

L'instantané `data/snapshot.json` est collecté depuis les pages publiques (chaîne YouTube, flux RSS public, profil Instagram public) et horodaté. Instagram masque les vues, mentions J'aime et portée aux visiteurs non connectés : ces valeurs ne sont donc pas affichées tant que le compte n'est pas relié.

## Architecture

- Front-end statique (HTML/CSS/JS, sans build), publié sur GitHub Pages.
- Authentification et stockage par utilisateur via Supabase (clé publique, aucune clé privée dans le code).
- Le collecteur de données est réexécuté hors de l'application et republie `snapshot.json`.

## Lancer en local

```
python3 -m http.server 8000
```
puis ouvrir http://localhost:8000

## Mode démo

`?demo=1` ouvre le tableau de bord sans compte. `?lang=ar` force l'arabe.

## Feuille de route

- Collecte automatique planifiée pour YouTube (API officielle gratuite) et Instagram (connexion du compte par OAuth).
- Alertes de baisse d'engagement par e-mail.
- Abonnement : hooks présents dans le code, désactivés (aucun paiement).
