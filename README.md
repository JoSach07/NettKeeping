<p align="center">
  <img src="assets/images/nettkeeping-icon.png" width="120" alt="NettKeeping logo">
</p>

<h1 align="center">NettKeeping</h1>

<p align="center">A personal finance tracker for Android, built for privacy: all your data stays on your device.</p>

<p align="center">
  <img src="docs/screenshots/home.jpg" width="200" alt="Home: monthly spending breakdown">
  <img src="docs/screenshots/accounts.jpg" width="200" alt="Accounts: balance history">
  <img src="docs/screenshots/investments.jpg" width="200" alt="Investments: value per unit and total value">
  <img src="docs/screenshots/create-transaction.jpg" width="200" alt="Create Transaction">
</p>

## Features
- Works fully offline, with no account or server needed
- Track income, spending and transfers across multiple accounts
- Visualisation of account balances and investments
- Category breakdowns
- Excel export, plus bulk entry via a spreadsheet template
- Encrypted backup and restore
- PIN / biometric app lock

## Status
Early and personal. This is a project that I use daily, but is prone to changes.

## Running it
```
git clone https://github.com/JoSach07/NettKeeping.git
cd NettKeeping
npm ci
npm run android
```
Builds and installs a development build (needs the Android SDK). Expo Go also
works (`npm run start`) if its version supports SDK 56, but it has no native
crypto module: encryption falls back to pure JS with fewer PBKDF2 iterations
(210,000 for backups, 2,500 for the PIN).

## How it's built
- React Native + Expo SDK 56, TypeScript
- Local SQLite via expo-sqlite
- **Backups** are encrypted with AES-256-GCM. The key is derived from your backup
  password with PBKDF2-SHA256 (random 16-byte salt, 600,000 iterations).
- **App lock PIN** is never stored. Only a salted PBKDF2 hash is kept in secure storage.
  The lock protects against casual access; it does not encrypt the database.

## Testing
- **Unit tests** (Jest) cover spreadsheet bulk-insert parsing and Excel export: `npx jest`
- **UI tests** (Maestro): 13 end-to-end flows covering the whole app, run against a
  preview build on a real device. See [`maestro/README.md`](maestro/README.md).
  Each flow wipes the app's data first, so don't run them on a phone with real data.

## License
GPL-3.0. See [LICENSE](LICENSE).
