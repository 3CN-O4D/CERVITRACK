# CerviTrack — HPV Self-Screening & Risk Assessment Platform

**CerviTrack** is a full-stack mobile + admin platform for AI-powered HPV self-screening, risk assessment, patient follow-up, and facility linkage. Designed for low-resource settings (with Kenya as the primary target), it works offline-first and syncs when connectivity is available.

## Quick Start

```bash
# Start the Next.js API and web application
cd vercel
npm ci
# Copy .env.example to .env.local and configure the Supabase values first.
npm run dev                # http://localhost:3000

# Start the Flask admin portal (separate terminal, Windows PowerShell)
cd admin
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
# Set SUPABASE_URL, SUPABASE_ANON_KEY, and API_BASE_URL in .env.
python app.py              # http://127.0.0.1:5001

# Start the Expo app if needed (another terminal)
npm install
npx expo start
```

- **Mobile APK**: `npx eas build --platform android --profile preview`
- **Next.js validation**: run `npm run lint` and `npm run build` from `vercel/`.
- Admin login uses a Supabase-authenticated account with an authorized admin role; no demo credentials are provided.
- `backend/` is the legacy Flask/SQLite API. The admin portal uses the authenticated Next.js API backed by Supabase.

### Admin portal production configuration

The Flask admin portal requires `SECRET_KEY` (at least 32 characters), `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `API_BASE_URL`, and `REDIS_URL` when `APP_ENV=production`. The Supabase URL and API base URL must use HTTPS. Keep the Supabase service-role key exclusively on the Next.js server. Do not deploy the legacy Flask API publicly unless its authentication and data migration are addressed separately.

For production, run the Flask application with a WSGI server such as `waitress-serve --host=127.0.0.1 --port=5001 app:app` from the `admin` directory and place it behind an HTTPS reverse proxy. The development `python app.py` server is not intended for production traffic.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Mobile | Expo SDK 57, React Native 0.86, TypeScript 6 |
| Navigation | @react-navigation/native (bottom tabs + stacks) |
| State | React Context (Auth, Theme, Language, Notifications) |
| i18n | i18next + react-i18next (English / Swahili) |
| API / data | Next.js API routes + Supabase |
| Legacy API | Python 3, Flask, SQLite (WAL mode) |
| Admin Web | Flask + Jinja2 + Bootstrap 5 |
| Build | EAS Build (Android APK) |
| Network | ZeroTier VPN (192.168.193.168) |

## Project Structure

```
cervitrack/
├── App.tsx                    # Root: wraps 4 providers + I18nextProvider
├── index.ts                   # Expo entry point
├── app.json                   # Expo config + Android permissions
├── eas.json                   # EAS Build profiles
├── package.json               # Dependencies
├── tsconfig.json              # TypeScript config
│
├── navigation/
│   └── AppNavigator.tsx       # 5-tab bottom nav + stack navigators
│
├── screens/
│   ├── AuthScreen.tsx         # Phone OTP + email/password login/register
│   ├── HomeScreen.tsx         # Risk card, quick actions grid, analytics bar
│   ├── MyHealthScreen.tsx     # Health score, HPV-free counter, timeline
│   ├── ScanScreen.tsx         # QR scanner placeholder + manual code entry
│   ├── MessagesScreen.tsx     # Chat list + ChatDetail (WhatsApp-style)
│   ├── ScreeningScreen.tsx    # 11-question morphing form, risk calc
│   ├── VaccineScreen.tsx      # Calendar view + vaccine list + alarms
│   ├── FacilityScreen.tsx     # Nearby facilities list
│   ├── TelehealthScreen.tsx   # Telehealth contact list
│   ├── LibraryScreen.tsx      # Health education articles
│   ├── SelfSamplingScreen.tsx # Self-sampling step-by-step guide
│   ├── AIAssistantScreen.tsx  # Chatbot with HPV Q&A
│   ├── SettingsScreen.tsx     # Dark mode, language, logout
│   └── ProfileScreen.tsx      # Edit name, DOB, photo, last healed date
│
├── context/
│   ├── AuthContext.tsx        # Local user CRUD + session (AsyncStorage)
│   ├── ThemeContext.tsx       # Light/dark theme with colors
│   ├── LanguageContext.tsx    # i18next language switching
│   ├── NotificationContext.tsx# In-app notification management
│   └── index.ts              # Barrel exports
│
├── services/
│   ├── api.ts                # HTTP client with mock fallback
│   └── storage.ts            # AsyncStorage wrapper
│
├── i18n/
│   ├── index.ts              # i18next init
│   ├── en.json               # English translations
│   └── sw.json               # Swahili translations
│
├── backend/
│   ├── app.py                # Flask API (1392 lines, 20+ endpoints)
│   ├── start.sh              # Launcher script
│   ├── cervitrack.db         # SQLite (screenings, users, etc.)
│   └── chats.db              # SQLite (conversations, messages)
│
├── admin/
│   ├── app.py                # Flask portal using Supabase auth and Next.js API
│   ├── requirements.txt      # Admin portal Python dependencies
│   ├── .env.example          # Local admin configuration template
│   └── templates/
│       ├── base.html         # Layout: sidebar, topbar, dark mode support
│       ├── login.html
│       ├── dashboard.html
│       ├── users.html / user_detail.html
│       ├── settings.html
│       ├── notifications.html
│       ├── vaccines.html
│       ├── appointments.html / lab_results.html / followups.html
│       ├── reports.html / report.html
│
├── assets/                   # App icons and splash screen
└── components/               # (reserved for shared components)
```

## Color Palette

| Role | Hex |
|------|-----|
| Navy | `#1E1A4B` |
| Purple (Primary) | `#6C5CE7` |
| Red (Error) | `#FF4D4D` |
| Green (Success) | `#00C853` |
| Background | `#FCFBFE` |
| Card | `#FFFFFF` |

## Live Demo Setup

Configure the Next.js and admin environment variables as described above before exposing the services. The legacy ZeroTier demo instructions and hard-coded demo login have been removed because they do not represent the authenticated production setup.

## License

MIT — see LICENSE
