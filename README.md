# 📚 BookWise — Application Flask de suggestions intelligentes

Une application web interactive qui suggère des livres/articles à l'utilisateur via l'API Claude (Anthropic).

---

## 🚀 Installation & Lancement

### 1. Prérequis
- Python 3.9+
- Une clé API Anthropic (https://console.anthropic.com)

### 2. Installer les dépendances
```bash
cd bookwise
pip install -r requirements.txt
```

### 3. Configurer la clé API
```bash
# Linux / macOS
export ANTHROPIC_API_KEY="sk-ant-..."

# Windows (PowerShell)
$env:ANTHROPIC_API_KEY = "sk-ant-..."
```

### 4. Lancer l'application
```bash
python app.py
```

Ouvrez votre navigateur sur : **http://localhost:5000**

---

## 🎯 Fonctionnalités

| Fonctionnalité | Description |
|---|---|
| 🔍 Recherche libre | Tapez ce que vous cherchez en langage naturel |
| 🏷️ Filtres par genre/thème | Sélectionnez vos genres et thèmes favoris |
| 👍👎 Like / Dislike | Évaluez des livres pour affiner les suggestions |
| ✨ Suggestions IA | Claude analyse votre profil et recommande les meilleurs livres |
| 💬 Chat littéraire | Discutez avec l'assistant pour explorer la littérature |

---

## 🗂️ Structure du projet

```
bookwise/
├── app.py              # Serveur Flask + routes API
├── requirements.txt    # Dépendances Python
├── README.md
└── templates/
    └── index.html      # Interface web complète (HTML + CSS + JS)
```

---

## 🔧 Extension possible

- Ajouter une base de données (SQLite / PostgreSQL) pour stocker les utilisateurs
- Intégrer l'API Google Books ou Open Library pour un vrai catalogue
- Ajouter un système d'authentification
- Déployer sur Heroku, Railway, ou Render
